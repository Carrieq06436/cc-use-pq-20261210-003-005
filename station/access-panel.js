import { button, node } from './ui.js';
import { newTactileId } from '../floor/access.js';

function gridArea(box) {
  return 'grid-area: ' + (box.y + 1) + ' / ' + (box.x + 1) + ' / span ' +
    box.h + ' / span ' + box.w + ';';
}

function zoneKind(zone) {
  return zone.kind ?? (/设备|配电/.test(zone.name) ? 'equipment' : 'corridor');
}

function planMap(draft, route, hall) {
  const map = node('div', { class: 'plan-map', role: 'img',
    'aria-label': '通行核对平面图：灰色为通道或设备，深蓝为展件展签占地，蓝色虚线为确认路线，圆点为触觉点' });
  const zones = hall?.keepClear ?? [];
  for (const zone of zones) {
    map.append(node('div', { class: 'g-zone g-zone-' + zoneKind(zone), style: gridArea(zone),
      'aria-hidden': 'true', title: zone.name }));
  }
  for (const piece of draft.pieces) {
    map.append(node('div', { class: 'g-piece', style: gridArea(piece.box), 'aria-hidden': 'true',
      title: piece.names.zh }));
  }
  const pathKeys = new Set((route.guide?.cells ?? []).map(cell => cell.x + ',' + cell.y));
  for (const key of pathKeys) {
    const [x, y] = key.split(',').map(Number);
    map.append(node('div', { class: 'g-path', style: gridArea({ x, y, w: 1, h: 1 }), 'aria-hidden': 'true' }));
  }
  map.append(node('div', { class: 'g-end g-entrance', style: gridArea({ ...route.entrance, w: 1, h: 1 }),
    'aria-hidden': 'true' }, '入'));
  map.append(node('div', { class: 'g-end g-exit', style: gridArea({ ...route.exit, w: 1, h: 1 }),
    'aria-hidden': 'true' }, '出'));
  const order = new Map((route.guide?.stopOrder ?? []).map((id, index) => [id, index + 1]));
  for (const stop of route.stops) {
    const marker = node('div', {
      class: 'g-stop ' + (stop.effective ? 'g-stop-ok' : 'g-stop-bad'),
      style: gridArea({ x: stop.x, y: stop.y, w: 1, h: 1 }),
      'data-marker-id': stop.id,
      title: stop.name + '：' + (stop.effective ? '有效' : stop.reasons.map(r => r.message).join('；')),
      'aria-hidden': 'true',
    }, stop.effective ? String(order.get(stop.id) ?? '') : '!');
    marker.style.cursor = 'pointer';
    marker.addEventListener('click', () => {
      const form = document.querySelector('[data-tactile-form]');
      if (!form) return;
      form.elements.x.value = stop.x + 1;
      form.elements.y.value = stop.y + 1;
      form.elements.fabric.value = stop.fabric ?? '';
      form.scrollIntoView({ block: 'nearest' });
      form.elements.title.focus({ preventScroll: true });
    });
    map.append(marker);
  }
  return map;
}

function summaryBanner(route) {
  const s = route.summary;
  if (route.guide.ok) {
    return node('p', { class: 'route-banner is-ok', role: 'status', 'data-route-summary': true },
      '路线可通行：从入口经 ' + s.effective + ' 个有效触觉点到出口；已承诺停靠点 ' +
      s.committedOk + '/' + s.committed + ' 有效。');
  }
  const extra = route.endpointIssues.map(issue => issue.message).join('；');
  return node('p', { class: 'route-banner is-bad', role: 'status', 'data-route-summary': true },
    '路线尚不能全程通行：有效触觉点 ' + s.effective + ' 个，' + s.rearrange +
    ' 个已承诺停靠点需要重新安排。' + (extra ? ' ' + extra : ''));
}

function segmentList(route) {
  const ineffective = new Map(route.stops.filter(stop => !stop.effective).map(stop => [stop.id, stop]));
  return node('ul', { class: 'segment-list', 'aria-label': '分段通行核对' },
    ...route.segments.map(segment => {
      const warnings = [];
      for (const endpoint of [segment.from, segment.to]) {
        const stop = ineffective.get(endpoint.id);
        if (stop) warnings.push(stop.name + '待重新安排');
      }
      const text = segment.ok ?
        '可通行 · ' + segment.cells.length + ' 格连续路径' : '中断 · 找不到连续路径';
      return node('li', { class: 'segment seg-' + (segment.ok ? 'ok' : 'bad'), 'data-segment': segment.kind },
        node('span', { class: 'seg-dot', 'aria-hidden': 'true' }),
        node('span', { class: 'seg-name' }, segment.from.name + ' → ' + segment.to.name),
        node('span', { class: 'seg-path' }, text),
        warnings.length ? node('span', { class: 'badge bad' }, [...new Set(warnings)].join('、')) : null);
    }));
}

function rearrangeBlock(route) {
  if (!route.rearrange.length) {
    return node('p', { class: 'muted', 'data-rearrange-ok': true }, '所有已承诺的停靠点都能沿连续路线到达并满足回转空间。');
  }
  return node('ul', { class: 'rearrange-list', 'data-rearrange-list': true },
    ...route.rearrange.map(item => node('li', { class: 'rearrange-item', 'data-rearrange-id': item.id },
      node('strong', {}, item.name),
      node('span', { class: 'rearrange-pos' }, '（格位 ' + (item.x + 1) + ',' + (item.y + 1) + '）'),
      node('span', {}, '：' + item.reasons.map(reason => reason.message).join('；')))));
}

function requirementForm(draft, change) {
  const access = draft.access;
  const turning = node('input', { type: 'checkbox', name: 'turning' });
  turning.checked = Boolean(access.requirement.turning);
  const col = node('input', { type: 'number', name: 'entranceX', min: 1, max: 10, required: true,
    value: access.entrance.x + 1 });
  const row = node('input', { type: 'number', name: 'entranceY', min: 1, max: 6, required: true,
    value: access.entrance.y + 1 });
  const exitCol = node('input', { type: 'number', name: 'exitX', min: 1, max: 10, required: true,
    value: access.exit.x + 1 });
  const exitRow = node('input', { type: 'number', name: 'exitY', min: 1, max: 6, required: true,
    value: access.exit.y + 1 });
  const form = node('form', { 'data-access-form': '', onsubmit: async event => {
    event.preventDefault();
    const data = new FormData(form);
    await change({
      type: 'access',
      access: {
        requirement: { turning: data.get('turning') === 'on' || turning.checked },
        entrance: { x: Number(data.get('entranceX')) - 1, y: Number(data.get('entranceY')) - 1 },
        exit: { x: Number(data.get('exitX')) - 1, y: Number(data.get('exitY')) - 1 },
      },
    });
  } },
    node('h3', {}, '本次通行要求'),
    node('label', { class: 'check-line' }, turning, node('span', {}, '停靠点需要轮椅回转连续空间（2×2 格）')),
    node('div', { class: 'pair' },
      node('label', {}, node('span', {}, '入口列'), col),
      node('label', {}, node('span', {}, '入口行'), row)),
    node('div', { class: 'pair' },
      node('label', {}, node('span', {}, '出口列'), exitCol),
      node('label', {}, node('span', {}, '出口行'), exitRow)),
    node('button', { type: 'submit' }, '登记通行要求与出入口'));
  return form;
}

function tactileForm(catalog, draft, change) {
  let editingId = null;
  const fabricSelect = node('select', { name: 'fabric' },
    node('option', { value: '' }, '不关联织样（独立触觉点）'),
    ...catalog.fabrics.map(item => node('option', { value: item.id }, item.names.zh + ' · ' + item.names.en)));
  const x = node('input', { type: 'number', name: 'x', min: 1, max: 10, required: true, value: 1 });
  const y = node('input', { type: 'number', name: 'y', min: 1, max: 6, required: true, value: 1 });
  const title = node('input', { type: 'text', name: 'title', maxlength: 80, placeholder: '留空则用关联织样名称' });
  const committed = node('input', { type: 'checkbox', name: 'committed' });
  committed.checked = true;
  const noteZh = node('input', { type: 'text', name: 'noteZh', maxlength: 400, placeholder: '例如：凸起回纹沿顺时针方向可摸出转折' });
  const noteEn = node('input', { type: 'text', name: 'noteEn', maxlength: 400, placeholder: 'Optional English tactile description' });
  const submit = node('button', { type: 'submit' }, '登记触觉点');
  const cancel = button('取消调整', () => {
    editingId = null;
    submit.textContent = '登记触觉点';
    form.reset();
    committed.checked = true;
  }, 'secondary');
  cancel.hidden = true;
  const form = node('form', { 'data-tactile-form': '', onsubmit: async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const point = {
      id: editingId ?? newTactileId(),
      fabric: data.get('fabric') || null,
      x: Number(data.get('x')) - 1,
      y: Number(data.get('y')) - 1,
      title: String(data.get('title') || '').trim(),
      committed: data.get('committed') === 'on' || committed.checked,
      note: { zh: String(data.get('noteZh') || '').trim(), en: String(data.get('noteEn') || '').trim() },
    };
    await change({ type: 'tactile-upsert', point });
  } },
    node('h3', {}, '登记可用触觉点'),
    node('label', {}, node('span', {}, '关联织样'), fabricSelect),
    node('div', { class: 'pair' },
      node('label', {}, node('span', {}, '格位列'), x),
      node('label', {}, node('span', {}, '格位行'), y)),
    node('label', {}, node('span', {}, '停靠点名称'), title),
    node('label', { class: 'check-line' }, committed, node('span', {}, '登记为本趟已承诺停靠点')),
    node('label', {}, node('span', {}, '中文触觉说明（发行后供访客打开）'), noteZh),
    node('label', {}, node('span', {}, 'English tactile note'), noteEn),
    node('div', { class: 'line' }, submit, cancel));

  const startEdit = stop => {
    editingId = stop.id;
    submit.textContent = '保存触觉点调整';
    cancel.hidden = false;
    fabricSelect.value = stop.fabric ?? '';
    x.value = stop.x + 1;
    y.value = stop.y + 1;
    title.value = stop.title ?? '';
    committed.checked = stop.committed;
    noteZh.value = stop.note?.zh ?? '';
    noteEn.value = stop.note?.en ?? '';
    form.scrollIntoView({ block: 'nearest' });
    title.focus({ preventScroll: true });
  };
  form._startEdit = startEdit;
  return { form, startEdit };
}

function tactileList(draft, change, startEdit) {
  if (!draft.route.stops.length) {
    return node('p', { class: 'muted' }, '还没有触觉点。在右侧登记馆方可用的触觉点，或点击平面图上的位置快速填格。');
  }
  return node('ul', { class: 'tactile-list', 'data-tactile-list': true },
    ...draft.route.stops.map(stop => node('li', { class: 'tactile-row', 'data-tactile-id': stop.id },
      node('div', { class: 'tactile-title' },
        node('span', {}, stop.name),
        stop.committed ? node('span', { class: 'badge promise' }, '已承诺') : null,
        node('span', { class: 'badge ' + (stop.effective ? 'ok' : 'bad') },
          stop.effective ? '有效可通行' : '需重新安排')),
      node('p', { class: 'muted', style: 'margin:0' },
        '格位 ' + (stop.x + 1) + ',' + (stop.y + 1) +
        (stop.fabric ? ' · 关联 ' + (draft.pieces.find(piece => piece.id === stop.fabric)?.names.zh ?? stop.fabric) : ' · 独立点')),
      stop.reasons.length ? node('p', { class: 'issues', style: 'margin:0' },
        stop.reasons.map(reason => reason.message).join('；')) : null,
      node('div', { class: 'tactile-actions' },
        button('调整点位', () => startEdit(stop), 'secondary'),
        button('移除', () => change({ type: 'tactile-remove', id: stop.id }), 'secondary')))));
}

export function renderAccessPanel({ draft, catalog, change }) {
  const tactile = tactileForm(catalog, draft, change);
  return node('section', { class: 'frame access-panel', 'data-access-panel': '',
    'aria-label': '无障碍通行核对' },
    node('h2', {}, '通行核对与触觉说明'),
    node('p', { class: 'muted' },
      '登记本次通行要求和馆方可用触觉点。移动展件、改变展签占地或更换触觉点后，这里立即重算入口经有效触觉点到出口的分段路线；' +
      '绕不过去或缺少回转空间的已承诺停靠点会被标出，不会进入访客路线。'),
    node('div', { class: 'access-columns' },
      node('div', { class: 'access-stack' },
        summaryBanner(draft.route),
        segmentList(draft.route),
        planMap(draft, draft.route, catalog.hall),
        node('p', { class: 'map-legend' },
          node('span', {}, node('i', { style: 'background:#c9c2b1' }), '通道'),
          node('span', {}, node('i', { style: 'background:#8f8878' }), '设备'),
          node('span', {}, node('i', { style: 'background:#315e71' }), '展件/展签占地'),
          node('span', {}, node('i', { style: 'background:rgba(36,79,101,.32);border:1px dashed #244f65' }), '确认路线'),
          node('span', {}, node('i', { style: 'background:#983f2d;border-radius:50%' }), '待安排点')),
        node('h3', {}, '需要重新安排的承诺停靠点'),
        rearrangeBlock(draft.route)),
      node('div', { class: 'access-stack' },
        requirementForm(draft, change),
        tactile.form,
        node('h3', {}, '已登记触觉点'),
        tactileList(draft, change, tactile.startEdit))));
}
