import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openLedger } from '../editions/ledger.js';
import { createStation } from '../server.js';
import { build } from './bundles.js';
import { browser, observe } from './observe.js';

const KIB = 1024;

const seedActions = [
  { type: 'place', place: {
    id: 'brook', x: 3, y: 1, angle: 0, lamp: 'conservation', quality: 'sample',
    labels: { zh: '回水纹', en: 'Brook bends' } } },
  { type: 'place', place: {
    id: 'lantern', x: 6, y: 1, angle: 0, lamp: 'gallery', quality: 'detail',
    labels: { zh: '双灯格', en: 'Lantern squares' } } },
  { type: 'access', access: {
    requirement: { turning: true }, entrance: { x: 0, y: 0 }, exit: { x: 0, y: 5 } } },
  { type: 'tactile-upsert', point: {
    id: 't-brook', fabric: 'brook', x: 2, y: 3, committed: true,
    note: { zh: '沿凸起回纹顺时针可摸出溪水转折', en: 'Trace the raised bends clockwise' } } },
  { type: 'tactile-upsert', point: {
    id: 't-lantern', fabric: 'lantern', x: 8, y: 2, committed: true,
    note: { zh: '双格金线在指尖下呈连续小方格', en: 'Gold squares form a continuous grid' } } },
  { type: 'tactile-upsert', point: {
    id: 't-promise', fabric: 'granary', x: 5, y: 2, committed: true, note: {} } },
];

const focusRecorder = () => {
  window.__focusLog = [];
  document.addEventListener('focusin', event => {
    const target = event.target;
    window.__focusLog.push({
      tag: target.tagName,
      id: target.id || '',
      stop: target.getAttribute ? target.getAttribute('data-stop-item') : '',
      name: target.getAttribute ? target.getAttribute('aria-label') || target.textContent?.slice(0, 20) : '',
    });
  }, true);
};

async function activeStop(page) {
  return page.evaluate(() => document.activeElement?.getAttribute('data-stop-item') ?? '');
}

function budget(stage) {
  const encoded = stage.script.bytes + stage.api.bytes;
  const transfer = stage.script.transfer + stage.api.transfer;
  return {
    encodedBytes: encoded,
    transferBytes: transfer,
    scriptBytes: stage.script.bytes,
    apiBytes: stage.api.bytes,
    scriptRequests: stage.script.requests,
    apiRequests: stage.api.requests,
    scriptPaths: stage.script.paths,
    apiPaths: stage.api.paths,
  };
}

async function visitorScenario(page, origin, stage, rec, entry) {
  page.on('request', request => {
    const url = request.url();
    if (rec && (url.includes('/api/') || url.includes('/chunks/'))) {
      rec.requests.push(url.replace(origin, ''));
    }
  });
  await page.addInitScript(focusRecorder);
  const url = new URL(entry, origin);
  url.searchParams.set('number', '1');
  url.searchParams.set('locale', 'zh');
  await page.goto(url.toString(), { waitUntil: 'load' });

  const first = page.locator('[data-stop-item="0"]');
  await first.waitFor();
  await page.locator('[data-ready="1"]').waitFor();
  assert.equal(await page.locator('[data-stop-item]').count(), 2, '只有两个有效停靠点进入按键序列');
  await page.locator('[data-rearrange-id="t-promise"]').waitFor();

  await stage('guide');

  // 键盘定位到第二站，回车打开说明
  await page.locator('[data-stop-item="0"]').focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await activeStop(page), '1', '方向键应把焦点移到第 2 站');
  assert.equal(await page.locator('[data-stop-item="1"]').getAttribute('aria-current'), 'step');
  await page.keyboard.press('Enter');
  await page.locator('[data-detail-note]').waitFor();
  assert.equal(await page.locator('[data-dialog]').evaluate(dialog => dialog.open), true);
  assert.ok((await page.locator('[data-detail-note]').textContent()).includes('双格金线'));

  // Esc 关闭说明，焦点回到当前停靠点（第 2 站）
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-dialog]').open);
  assert.equal(await activeStop(page), '1', '关闭说明后应接着当前停靠点（第 2 站）');
  assert.equal(await page.locator('[data-stop-item="1"]').getAttribute('aria-current'), 'step');

  // 回到第 1 站再打开，用显式返回按钮关闭
  await page.keyboard.press('ArrowUp');
  assert.equal(await activeStop(page), '0');
  await page.keyboard.press('Enter');
  await page.locator('[data-detail-note]').waitFor();
  assert.ok((await page.locator('[data-detail-note]').textContent()).includes('凸起回纹'));
  await page.getByRole('button', { name: '关闭说明并回到当前停靠点' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-dialog]').open);
  assert.equal(await activeStop(page), '0', '按钮关闭后焦点应回到第 1 站');

  const focusLog = await page.evaluate(() => window.__focusLog);
  const shifts = await page.evaluate(() => window.__shifts);
  return {
    entry,
    stopCount: await page.locator('[data-stop-item]').count(),
    requests: rec.requests,
    focusLog,
    shiftCount: shifts.length,
    maxShift: shifts.reduce((max, item) => Math.max(max, item.value), 0),
  };
}

async function workbenchScenario(page, origin, stage, rec) {
  page.on('request', request => {
    const url = request.url();
    if (url.includes('/api/')) rec.requests.push(url.replace(origin, ''));
  });
  await page.goto(origin + '/?view=layout&fabric=brook', { waitUntil: 'load' });
  await page.locator('[data-access-panel]').waitFor();
  await stage('layout');

  await page.locator('[data-rearrange-id="t-promise"]').waitFor();
  const badMarker = page.locator('.g-stop-bad[data-marker-id="t-promise"]');
  await badMarker.waitFor();
  assert.equal(await page.locator('[data-tactile-id="t-promise"] .badge.bad').count(), 1);

  // 编排员换触觉点：把夹点中的 t-promise 移到右侧开阔格 (9,2)
  const row = page.locator('[data-tactile-id="t-promise"]');
  await row.getByRole('button', { name: '调整点位' }).click();
  const form = page.locator('[data-tactile-form]');
  await form.locator('input[name="x"]').fill('10');
  await form.getByRole('button', { name: '保存触觉点调整' }).click();

  await page.locator('[data-tactile-id="t-promise"] .badge.ok').waitFor();
  await page.locator('[data-rearrange-ok]').waitFor();
  assert.equal(await page.locator('.g-stop-ok[data-marker-id="t-promise"]').count(), 1);
  assert.equal(await page.locator('.g-stop-bad[data-marker-id="t-promise"]').count(), 0);
  return { requests: rec.requests };
}

async function startEnvironment() {
  const work = await mkdtemp(join(tmpdir(), 'weave-guide-'));
  const directory = join(work, 'split');
  await build('split', directory);
  const ledger = openLedger(':memory:', () => new Date('2026-12-10T10:00:00Z'));
  const server = createStation({ ledger, directory });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;

  let revision = (await (await fetch(origin + '/api/draft')).json()).revision;
  for (const action of seedActions) {
    const response = await fetch(origin + '/api/draft', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision, action }),
    });
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    revision = body.revision;
  }
  const published = await fetch(origin + '/api/publish', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision, request: 'guide-acceptance-1' }),
  });
  assert.equal(published.status, 201, await published.text());

  return {
    work, origin,
    async close() {
      await new Promise(resolve => server.close(resolve));
      ledger.close();
      await rm(work, { recursive: true, force: true });
    },
  };
}

export async function guideAcceptance() {
  const env = await startEnvironment();
  let engine;
  try {
    engine = await browser();

    const standaloneRec = { requests: [] };
    const standalone = await observe(engine, env.origin,
      (page, origin, stage) => visitorScenario(page, origin, stage, standaloneRec, '/guide.html'), true);
    const standaloneBudget = budget(standalone.stages[0]);

    const spaRec = { requests: [] };
    const spa = await observe(engine, env.origin,
      (page, origin, stage) => visitorScenario(page, origin, stage, spaRec, '/?view=guide'), true);
    const spaBudget = budget(spa.stages[0]);

    const benchRec = { requests: [] };
    const workbench = await observe(engine, env.origin,
      (page, origin, stage) => workbenchScenario(page, origin, stage, benchRec), true);

    // 核心阈值：独立窄屏导览在路线可操作前，脚本+业务接口传输不超过 11 KiB
    assert.ok(standaloneBudget.encodedBytes <= 11 * KIB,
      '路线可操作前脚本与接口编码字节 ' + standaloneBudget.encodedBytes + ' 超过 11 KiB');
    assert.ok(standaloneBudget.transferBytes <= 11 * KIB,
      '路线可操作前实际传输 ' + standaloneBudget.transferBytes + ' 超过 11 KiB');
    assert.deepEqual(standalone.errors, []);
    assert.deepEqual(spa.errors, []);
    assert.deepEqual(workbench.errors, []);
    assert.ok(standalone.fitsViewport);
    assert.ok(spa.fitsViewport);
    assert.ok(workbench.fitsViewport);
    assert.ok(standalone.layoutShift <= 0.05, '导览全程 CLS ' + standalone.layoutShift + ' 超过 0.05');
    assert.ok(spa.layoutShift <= 0.05, 'SPA 导览 CLS ' + spa.layoutShift + ' 超过 0.05');

    // 同一次记录里请求先后：先取路线，再按打开顺序取两份说明
    const seq = standalone.actual.requests;
    const guideIndex = seq.findIndex(path => path.startsWith('/api/guide?'));
    const tactile = seq.filter(path => path.startsWith('/api/tactile?')).map(path =>
      new URL(path, env.origin).searchParams.get('id'));
    assert.ok(guideIndex >= 0);
    assert.deepEqual(tactile, ['t-lantern', 't-brook']);
    assert.ok(seq.findIndex(path => path.startsWith('/api/guide?')) <
      seq.findIndex(path => path.startsWith('/api/tactile?')));
    assert.ok(seq.some(path => path.startsWith('/chunks/guide-entry-')));

    // 键盘焦点确实落在停靠点按钮上，并在关闭说明后恢复
    const focusStops = standalone.actual.focusLog.filter(entry => entry.stop !== '');
    assert.ok(focusStops.length >= 4, '应记录到停靠点焦点移动，实际 ' + focusStops.length);
    assert.ok(focusStops.some(entry => entry.stop === '1'));
    assert.ok(focusStops.some(entry => entry.stop === '0'));

    return {
      chromium: standalone.chromium,
      thresholdKiB: 11,
      standalone: { budget: standaloneBudget, layoutShift: standalone.layoutShift,
        maxRawShift: standalone.actual.maxShift, interactions: standalone.actual },
      spa: { budget: spaBudget, layoutShift: spa.layoutShift, interactions: {
        stopCount: spa.actual.stopCount, requests: spa.actual.requests } },
      workbench: { layoutShift: workbench.layoutShift, requests: benchRec.requests },
    };
  } finally {
    await engine?.close();
    await env.close();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  guideAcceptance()
    .then(report => console.log(JSON.stringify(report, null, 2)))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
