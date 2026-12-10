const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ga = (x, y, w, h) => 'grid-area:' + (y + 1) + '/' + (x + 1) + '/span ' + h + '/span ' + w;
const cell = p => ga(p.x, p.y, 1, 1);
const ARROW = { ArrowDown: 1, ArrowRight: 1, ArrowUp: 1, ArrowLeft: 1, Home: 1, End: 1 };

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || '数据读取失败');
  return data;
}

function localeHref(d, loc, spa) {
  return (spa ? '/?view=guide&' : '/guide.html?') + 'number=' + d.number + '&locale=' + loc;
}

function mapHtml(d) {
  let html = '<div class="guide-map" role="img" aria-label="路线平面：入口第 ' + (d.entrance.y + 1) +
    ' 行第 ' + (d.entrance.x + 1) + ' 列，经 ' + d.stops.length + ' 个有效触觉点到出口；红色感叹号为需重新安排的承诺点。">';
  for (const z of d.zones)
    html += '<div class="g-zone g-zone-' + z.kind + '" style="' + ga(z.x, z.y, z.w, z.h) +
      '" aria-hidden="true" title="' + (z.kind === 'equipment' ? '设备空间' : '通道') + '"></div>';
  for (const b of d.blocks)
    html += '<div class="g-piece" style="' + ga(b[0], b[1], b[2], b[3]) + '" aria-hidden="true"></div>';
  const seen = new Set();
  for (const c of d.route.cells) {
    const k = c.x + ',' + c.y;
    if (seen.has(k)) continue;
    seen.add(k);
    html += '<div class="g-path" style="' + cell(c) + '" aria-hidden="true"></div>';
  }
  html += '<div class="g-end g-entrance" style="' + cell(d.entrance) + '" aria-hidden="true">入</div>';
  html += '<div class="g-end g-exit" style="' + cell(d.exit) + '" aria-hidden="true">出</div>';
  d.stops.forEach((s, i) => {
    html += '<div class="g-stop g-stop-ok" style="' + cell(s) + '" data-marker-id="' + esc(s.id) +
      '" aria-hidden="true">' + (i + 1) + '</div>';
  });
  for (const b of d.bad)
    html += '<div class="g-stop g-stop-bad" style="' + cell(b) + '" data-marker-id="' + esc(b.id) +
      '" title="' + esc(b.messages.join('；')) + '" aria-hidden="true">!</div>';
  return html + '</div>';
}

function viewHtml(d, spa) {
  const banner = d.route.ok
    ? '无障碍路线已贯通：入口 → ' + d.stops.length + ' 个有效触觉停靠点 → 出口。'
    : '本展本触觉路线尚未全程贯通，请按馆方现场指引通行。';
  const items = d.stops.map((s, i) =>
    '<li><button type="button" class="stop-item" data-stop-item="' + i + '" data-stop-id="' + esc(s.id) +
    '" aria-current="' + (i === 0 ? 'step' : 'false') + '">' +
    '<span class="stop-no" aria-hidden="true">' + (i + 1) + '</span>' +
    '<span class="stop-text"><span class="stop-name">' + esc(s.name) + '</span>' +
    '<span class="stop-meta">第 ' + (i + 1) + ' 站 · 格位 ' + (s.x + 1) + ',' + (s.y + 1) +
    (s.committed ? ' · 已承诺' : '') + '</span></span>' +
    '<span class="stop-open" aria-hidden="true">说明</span></button></li>').join('');
  const alert = d.bad.length ?
    '<section class="guide-alert" data-rearrange-section aria-label="需重新安排的承诺停靠点">' +
    '<h2>已承诺的停靠点需要重新安排</h2>' +
    '<p class="alert-note">以下承诺点在本版摆法中无法连续通过或缺少轮椅回转空间，因此没有标为可访问；重新安排并发行后才会进入路线。</p>' +
    '<ul class="rearrange-list">' + d.bad.map(b =>
      '<li class="rearrange-item" data-rearrange-id="' + esc(b.id) + '"><strong>' + esc(b.name) +
      '</strong><span class="rearrange-pos">（格位 ' + (b.x + 1) + ',' + (b.y + 1) + '）</span><span>：' +
      esc(b.messages.join('；')) + '</span></li>').join('') + '</ul></section>' : '';
  const list = d.stops.length
    ? '<nav class="guide-stops" aria-label="触觉停靠点：方向键定位，回车打开说明"><ol class="stop-list">' + items + '</ol></nav>'
    : '<nav class="guide-stops" aria-label="触觉停靠点"><p class="stop-empty">本版没有可操作的有效停靠点。</p></nav>';
  return '<header class="guide-head"><p class="guide-kicker">触觉导览 · 展本 ' + d.number + '</p>' +
    '<h1>' + esc(d.title) + '</h1><nav class="guide-langs" aria-label="导览语言">' +
    '<a href="' + localeHref(d, 'zh', spa) + '" lang="zh" aria-current="' + (d.locale === 'zh' ? 'page' : 'false') + '">简体中文</a>' +
    '<a href="' + localeHref(d, 'en', spa) + '" lang="en" aria-current="' + (d.locale === 'en' ? 'page' : 'false') + '">English</a></nav></header>' +
    '<section class="guide-card guide-route" aria-label="可操作路线">' +
    '<p class="guide-banner ' + (d.route.ok ? 'is-ok' : 'is-bad') + '" data-route-banner role="status">' + banner + '</p>' +
    mapHtml(d) + list + '</section>' + alert +
    '<p class="guide-foot">路线按展本 ' + d.number + ' 发布时确认的摆法记录；旧刊仍保留当时路线。</p>' +
    '<dialog class="guide-dialog" data-dialog aria-labelledby="guide-detail-title"><div class="dialog-shell">' +
    '<button type="button" class="dialog-close" data-dialog-close aria-label="关闭说明并回到当前停靠点">×</button>' +
    '<p class="dialog-kicker">触觉说明 · 展本 ' + d.number + '</p>' +
    '<h2 id="guide-detail-title" class="dialog-title" data-detail-title>触觉说明</h2>' +
    '<div class="dialog-body" data-detail-body><p class="dialog-loading" role="status">正在读取触觉说明…</p></div>' +
    '<button type="button" class="dialog-back" data-dialog-close>返回路线，继续当前停靠点</button>' +
    '</div></dialog>';
}

function wire(root, d) {
  const list = root.querySelector('.stop-list');
  const map = root.querySelector('.guide-map');
  const dialog = root.querySelector('[data-dialog]');
  let trigger = null;

  const mark = i => {
    if (!list) return;
    const buttons = [...list.querySelectorAll('[data-stop-item]')];
    buttons.forEach((b, idx) => b.setAttribute('aria-current', idx === i ? 'step' : 'false'));
    const id = buttons[i]?.dataset.stopId;
    map.querySelectorAll('[data-marker-id]').forEach(mk =>
      mk.classList.toggle('is-current', mk.dataset.markerId === id));
  };

  list?.addEventListener('focusin', e => {
    const b = e.target.closest?.('[data-stop-item]');
    if (b && list.contains(b)) mark(Number(b.dataset.stopItem));
  });
  list?.addEventListener('keydown', e => {
    if (!ARROW[e.key]) return;
    const buttons = [...list.querySelectorAll('[data-stop-item]')];
    const focused = buttons.indexOf(document.activeElement);
    let next = focused;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (focused + 1 + buttons.length) % buttons.length;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (focused - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else next = buttons.length - 1;
    if (next === focused || next < 0) return;
    e.preventDefault();
    buttons[next].focus();
  });

  root.addEventListener('click', async e => {
    const stopButton = e.target.closest?.('[data-stop-item]');
    if (stopButton && list?.contains(stopButton)) {
      const i = Number(stopButton.dataset.stopItem);
      const stop = d.stops[i];
      trigger = stopButton;
      mark(i);
      const title = dialog.querySelector('[data-detail-title]');
      const body = dialog.querySelector('[data-detail-body]');
      title.textContent = stop.name;
      body.innerHTML = '<p class="dialog-loading" role="status">正在读取触觉说明…</p>';
      if (!dialog.open) dialog.showModal();
      try {
        const detail = await getJson('/api/tactile?number=' + d.number + '&id=' +
          encodeURIComponent(stop.id) + '&locale=' + encodeURIComponent(d.locale));
        if (!dialog.open) return;
        let html = '';
        if (detail.note) html += '<p class="detail-note" data-detail-note>' + esc(detail.note) + '</p>';
        if (detail.lines?.length) {
          html += '<h3 class="detail-label-heading">' + (detail.labelTitle ? '展签：' + esc(detail.labelTitle) : '展签原文') + '</h3>' +
            '<ul class="detail-lines">' + detail.lines.map(line => '<li>' + esc(line) + '</li>').join('') + '</ul>';
        }
        if (!html) html = '<p class="detail-empty">该停靠点暂未登记额外说明，请沿路线标识前往。</p>';
        body.innerHTML = html;
      } catch (err) {
        if (dialog.open) body.innerHTML = '<p class="dialog-error">' + esc(err.message || '说明读取失败') + '</p>';
      }
      return;
    }
    if (e.target.closest?.('[data-dialog-close]')) dialog.close();
  });
  dialog.addEventListener('close', () => trigger?.focus({ preventScroll: true }));
  mark(0);
}

export async function mountGuide(root, opt = {}) {
  const q = new URL(location.href).searchParams;
  const locale = opt.locale ?? q.get('locale') ?? 'zh';
  let number = opt.number ?? q.get('number') ?? '';
  const spa = !!opt.spa;
  root.dataset.guide = '';
  root.setAttribute('aria-busy', 'true');
  root.innerHTML = '<p class="guide-loading" role="status">正在准备可操作的路线…</p>';
  try {
    if (!number) {
      const editions = await getJson('/api/editions');
      number = editions[0] ? String(editions[0].number) : '';
    }
    if (!number) {
      root.innerHTML = '<section class="guide-card guide-empty"><h1>还没有触觉路线</h1>' +
        '<p>场馆登记通行要求与触觉点、发行展本后，这里会先给出可操作路线。</p>' +
        '<a class="button-like" href="' + (spa ? '/?view=editions' : '/') + '" data-guide-link>回到编排台</a></section>';
      return;
    }
    const d = await getJson('/api/guide?number=' + encodeURIComponent(number) + '&locale=' + encodeURIComponent(locale));
    if (!root.isConnected) return;
    root.innerHTML = viewHtml(d, spa);
    wire(root, d);
    root.dataset.ready = '1';
    root.dispatchEvent(new CustomEvent('guide:ready', { bubbles: true }));
  } catch (e) {
    if (root.isConnected)
      root.innerHTML = '<section class="guide-card guide-error"><h1>路线暂时打不开</h1><p>' +
        esc(e.message) + '</p><a class="button-like" href="/">返回首页</a></section>';
  } finally {
    root.setAttribute('aria-busy', 'false');
  }
}
