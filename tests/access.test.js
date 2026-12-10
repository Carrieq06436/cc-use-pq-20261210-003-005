import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeRoute, normalizeAccess } from '../floor/access.js';
import { edit, initialDraft, inspect } from '../floor/plan.js';
import { openLedger } from '../editions/ledger.js';
import { guideFor, tactileDetail } from '../editions/guide.js';
import { createStation } from '../server.js';

const hall = { columns: 10, rows: 6, keepClear: [
  { x: 0, y: 0, w: 10, h: 1, name: '入口通道' },
  { x: 0, y: 1, w: 1, h: 5, name: '西侧过道' },
  { x: 5, y: 4, w: 1, h: 2, name: '配电位' },
] };

const brookBox = { id: 'brook', names: { zh: '回水纹' }, box: { x: 3, y: 1, w: 2, h: 5 } };
const lanternBox = { id: 'lantern', names: { zh: '双灯格' }, box: { x: 6, y: 1, w: 2, h: 4 } };

const access = {
  requirement: { turning: true },
  entrance: { x: 0, y: 0 },
  exit: { x: 0, y: 5 },
  tactile: [
    { id: 't-brook', fabric: 'brook', x: 2, y: 3, title: '', committed: true, note: {} },
    { id: 't-lantern', fabric: 'lantern', x: 8, y: 2, title: '', committed: true, note: {} },
    { id: 't-promise', fabric: 'granary', x: 5, y: 2, title: '', committed: true, note: {} },
  ],
};

test('夹点中的承诺点缺少回转空间时不进入有效路线，并被列入重新安排', () => {
  const route = computeRoute(access, [brookBox, lanternBox], hall);
  assert.equal(route.summary.registered, 3);
  assert.equal(route.summary.effective, 2);
  assert.equal(route.summary.rearrange, 1);
  assert.deepEqual(route.guide.stopOrder, ['t-brook', 't-lantern']);
  assert.equal(route.guide.ok, true);
  const wedged = route.stops.find(stop => stop.id === 't-promise');
  assert.equal(wedged.effective, false);
  assert.deepEqual(wedged.reasons.map(reason => reason.code), ['no-turning']);
  assert.deepEqual(route.rearrange.map(item => item.id), ['t-promise']);
  for (const segment of route.guide.legs) assert.equal(segment.ok, true);
  assert.ok(route.guide.cells.length > 10);
});

test('移动展件并把触觉点换到相邻空格后，原承诺点全部恢复有效', () => {
  const moved = { ...brookBox, box: { x: 1, y: 1, w: 2, h: 5 } };
  const movedAccess = { ...access, tactile: access.tactile.map(point =>
    point.id === 't-brook' ? { ...point, x: 3, y: 2 } : point) };
  const route = computeRoute(movedAccess, [moved, lanternBox], hall);
  assert.deepEqual(route.guide.stopOrder, ['t-brook', 't-lantern', 't-promise']);
  assert.equal(route.guide.ok, true);
  assert.equal(route.rearrange.length, 0);
  assert.equal(route.summary.committedOk, 3);
});

test('格位被占用或被整面隔墙切断时分别给出 occupied 与 route-disconnected', () => {
  const occupied = computeRoute({ ...access, tactile: [
    { id: 't1', fabric: null, x: 3, y: 1, title: '', committed: true, note: {} } ] },
  [brookBox], hall);
  assert.equal(occupied.stops[0].effective, false);
  assert.deepEqual(occupied.stops[0].reasons.map(r => r.code), ['occupied']);

  const wall = { id: 'wall', names: { zh: '隔断展件' }, box: { x: 4, y: 0, w: 1, h: 6 } };
  const cutAccess = { ...access, entrance: { x: 0, y: 0 }, exit: { x: 9, y: 0 }, tactile: [
    { id: 't1', fabric: null, x: 2, y: 3, title: '', committed: true, note: {} } ] };
  const cut = computeRoute(cutAccess, [wall], hall);
  assert.ok(cut.endpointIssues.some(issue => issue.code === 'route-disconnected'));
  assert.equal(cut.guide.ok, false);
  assert.equal(cut.stops[0].effective, false);
  assert.ok(cut.stops[0].reasons.some(r => r.code === 'no-exit'));
});

test('关闭回转要求后单格连通即可成立，缺登记时返回默认通行配置', () => {
  const relaxed = computeRoute({ ...access, requirement: { turning: false } },
    [brookBox, lanternBox], hall);
  assert.equal(relaxed.guide.ok, true);
  assert.deepEqual(relaxed.guide.stopOrder, ['t-brook', 't-lantern', 't-promise']);
  assert.deepEqual(normalizeAccess(null).tactile, []);
  assert.equal(normalizeAccess(undefined).entrance.x, 0);
});

test('草案动作登记通行要求与触觉点，非法坐标和编号被拒绝且修订号递增', () => {
  let draft = initialDraft();
  draft = edit(draft, { type: 'access', access: {
    requirement: { turning: true }, entrance: { x: 0, y: 0 }, exit: { x: 9, y: 0 } } });
  assert.equal(draft.access.exit.y, 0);
  draft = edit(draft, { type: 'tactile-upsert', point: {
    id: 't1', fabric: 'brook', x: 2, y: 2, committed: true, title: '入口点',
    note: { zh: '凸起纹理', en: 'Raised weave' } } });
  assert.equal(draft.access.tactile[0].note.zh, '凸起纹理');
  const inspected = inspect(draft);
  assert.equal(inspected.route.stops.length, 1);
  assert.equal(inspected.revision, 0); // 动作本身不改修订号，账册保存时才递增
  assert.throws(() => edit(initialDraft(), { type: 'tactile-upsert', point: {
    id: 'bad id', x: 1, y: 1 } }), { code: 'tactile' });
  assert.throws(() => edit(initialDraft(), { type: 'tactile-upsert', point: {
    id: 't1', x: 99, y: 1 } }), { code: 'access' });
  assert.throws(() => edit(initialDraft(), { type: 'tactile-upsert', point: {
    id: 't1', fabric: 'ghost', x: 1, y: 1 } }), { code: 'fabric', status: 404 });
  assert.throws(() => edit(draft, { type: 'tactile-remove', id: 'missing' }), { code: 'tactile', status: 404 });
  const removed = edit(draft, { type: 'tactile-remove', id: 't1' });
  assert.equal(removed.access.tactile.length, 0);
});

const place = (id, more = {}) => ({ type: 'place', place: {
  id, x: 3, y: 1, angle: 0, lamp: 'conservation', quality: 'sample',
  labels: { zh: '回水纹', en: 'Brook bends' }, ...more } });

test('发行冻结路线记录；改布局再发行后旧刊仍保留原路线，新刊按新摆法引导', () => {
  const ledger = openLedger(':memory:', () => new Date('2026-12-10T10:00:00Z'));
  try {
    let revision = 0;
    const save = action => { const result = ledger.save(revision, action); revision = result.revision; return result; };
    save(place('brook'));
    save(place('lantern', { id: 'lantern', x: 6, labels: { zh: '双灯格', en: 'Lantern squares' } }));
    save({ type: 'access', access: { requirement: { turning: true }, entrance: { x: 0, y: 0 }, exit: { x: 0, y: 5 } } });
    for (const point of access.tactile) save({ type: 'tactile-upsert', point });
    const first = ledger.publish(revision, 'guide-edition-1');
    assert.equal(first.number, 1);
    const oldGuide = ledger.guide(1, 'zh');
    assert.deepEqual(oldGuide.route.order, ['t-brook', 't-lantern']);
    assert.equal(oldGuide.bad.length, 1);
    assert.equal(oldGuide.bad[0].id, 't-promise');
    const oldDetail = ledger.tactile(1, 't-promise', 'zh');
    assert.ok(oldDetail.name.includes('谷仓') || oldDetail.id === 't-promise');

    // 编排员把回水纹移到西侧，并把它的触觉点换到相邻的 (3,2)，打开夹点回转空间
    save(place('brook', { x: 1 }));
    save({ type: 'tactile-upsert', point: { id: 't-brook', fabric: 'brook', x: 3, y: 2,
      title: '', committed: true, note: {} } });
    const second = ledger.publish(revision, 'guide-edition-2');
    assert.equal(second.number, 2);
    const newGuide = ledger.guide(2, 'zh');
    assert.deepEqual(newGuide.route.order, ['t-brook', 't-lantern', 't-promise']);
    assert.equal(newGuide.bad.length, 0);
    // 旧刊记录不变
    const rereadOld = ledger.guide(1, 'zh');
    assert.deepEqual(rereadOld.route.order, oldGuide.route.order);
    assert.equal(rereadOld.bad[0].id, 't-promise');
    assert.deepEqual(ledger.visit(1, 'zh').route.guide.stopOrder, ['t-brook', 't-lantern']);
    assert.throws(() => ledger.tactile(2, 'not-there', 'zh'), { code: 'tactile', status: 404 });
  } finally {
    ledger.close();
  }
});

async function serveApi(t) {
  const root = await mkdtemp(join(tmpdir(), 'weave-access-http-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const ledger = openLedger(':memory:', () => new Date('2026-12-10T10:00:00Z'));
  t.after(() => ledger.close());
  const server = createStation({ ledger, directory: root });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = async (path, body) => {
    const res = await fetch(origin + path, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { origin, post };
}

test('HTTP 提供精简导览数据与停靠点说明，编号和语言受校验', async t => {
  const { origin, post } = await serveApi(t);
  let revision = 0;
  const draft = await (await fetch(origin + '/api/draft')).json();
  revision = draft.revision;
  const actions = [
    place('brook'),
    place('lantern', { id: 'lantern', x: 6, quality: 'detail',
      labels: { zh: '双灯格', en: 'Lantern squares' } }),
    { type: 'access', access: { requirement: { turning: true }, entrance: { x: 0, y: 0 }, exit: { x: 0, y: 5 } } },
    ...access.tactile.map(point => ({ type: 'tactile-upsert', point: { ...point, note: { zh: '触觉说明文本' } } })),
  ];
  for (const action of actions) {
    const res = await post('/api/draft', { revision, action });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    revision = res.body.revision;
  }
  const published = await post('/api/publish', { revision, request: 'access-http-publish' });
  assert.equal(published.status, 201);
  const guideRes = await fetch(origin + '/api/guide?number=1&locale=zh');
  assert.equal(guideRes.status, 200);
  const raw = await guideRes.text();
  assert.ok(Buffer.byteLength(raw) < 4096, '导览首包应保持精简：' + Buffer.byteLength(raw));
  const guide = JSON.parse(raw);
  assert.deepEqual(guide.route.order, ['t-brook', 't-lantern']);
  assert.equal(guide.bad[0].id, 't-promise');
  const detailRes = await fetch(origin + '/api/tactile?number=1&id=t-brook&locale=zh');
  assert.equal(detailRes.status, 200);
  const detail = await detailRes.json();
  assert.equal(detail.note, '触觉说明文本');
  assert.deepEqual(detail.lines, ['回水纹']);
  assert.equal((await fetch(origin + '/api/guide?number=9')).status, 404);
  assert.equal((await fetch(origin + '/api/guide?number=0')).status, 400);
  assert.equal((await fetch(origin + '/api/guide?number=1&locale=fr')).status, 404);
  assert.equal((await fetch(origin + '/api/tactile?number=1&id=missing&locale=zh')).status, 404);
  const page = await fetch(origin + '/guide');
  assert.equal(page.status, 404); // 空目录没有构建产物，API 测试不依赖页面
});
