import { fabric, languages } from '../weave/catalog.js';
import { hall as defaultHall } from './space.js';
import { Problem, requireValue, text } from './errors.js';

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function defaultAccess() {
  return {
    requirement: { turning: true },
    entrance: { x: 0, y: 0 },
    exit: { x: 0, y: 5 },
    tactile: [],
  };
}

const cellKey = (x, y) => x + ',' + y;

function parseKey(value) {
  const [x, y] = value.split(',').map(Number);
  return { x, y };
}

function coordinate(value, name, columns, rows) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value),
    'access', name + '坐标无效');
  requireValue(Number.isInteger(value.x) && Number.isInteger(value.y) &&
    value.x >= 0 && value.x < columns && value.y >= 0 && value.y < rows,
    'access', name + '坐标必须在展馆格位范围内');
  return { x: value.x, y: value.y };
}

export function validateRequirement(input) {
  requireValue(input && typeof input === 'object' && !Array.isArray(input),
    'requirement', '通行要求需要提交对象');
  const turning = input.turning === undefined ? true : input.turning;
  requireValue(typeof turning === 'boolean', 'requirement', '轮椅回转要求必须是开关值');
  return { turning };
}

export function validateTactilePoint(input) {
  requireValue(input && typeof input === 'object' && !Array.isArray(input),
    'tactile', '触觉点需要提交对象');
  requireValue(typeof input.id === 'string' && ID_PATTERN.test(input.id),
    'tactile', '触觉点编号无效');
  const position = coordinate(input, '触觉点', defaultHall.columns, defaultHall.rows);
  let linked = null;
  if (input.fabric !== null && input.fabric !== undefined && input.fabric !== '') {
    requireValue(typeof input.fabric === 'string', 'fabric', '触觉点关联织样无效');
    requireValue(Boolean(fabric(input.fabric)), 'fabric', '触觉点关联的织样未登记', 404);
    linked = input.fabric;
  }
  const rawTitle = typeof input.title === 'string' ? input.title.trim() : '';
  const title = rawTitle ? text(rawTitle, 80, '触觉点名称') : '';
  const committed = input.committed === undefined ? true : input.committed;
  requireValue(typeof committed === 'boolean', 'tactile', '承诺停靠标记必须是开关值');
  const note = {};
  if (input.note && typeof input.note === 'object' && !Array.isArray(input.note)) {
    for (const [locale, value] of Object.entries(input.note)) {
      requireValue(Object.hasOwn(languages, locale), 'locale', '触觉说明语种无效');
      if (value === '' || value === null || value === undefined) continue;
      note[locale] = text(value, 400, '触觉说明');
    }
  }
  return { id: input.id, fabric: linked, x: position.x, y: position.y,
    title, committed, note };
}

export function validateAccessConfig(input, tactile) {
  requireValue(input && typeof input === 'object' && !Array.isArray(input),
    'access', '通行登记需要提交对象');
  const fallback = defaultAccess();
  const requirement = validateRequirement(input.requirement ?? fallback.requirement);
  const entrance = coordinate(input.entrance ?? fallback.entrance, '入口',
    defaultHall.columns, defaultHall.rows);
  const exit = coordinate(input.exit ?? fallback.exit, '出口',
    defaultHall.columns, defaultHall.rows);
  return { requirement, entrance, exit, tactile: Array.isArray(tactile) ? tactile : [] };
}

export function normalizeAccess(input) {
  if (input === null || input === undefined) return defaultAccess();
  requireValue(typeof input === 'object' && !Array.isArray(input), 'access', '通行登记结构无法读取');
  const fallback = defaultAccess();
  const requirement = validateRequirement(input.requirement ?? fallback.requirement);
  const entrance = input.entrance ? coordinate(input.entrance, '入口',
    defaultHall.columns, defaultHall.rows) : { ...fallback.entrance };
  const exit = input.exit ? coordinate(input.exit, '出口',
    defaultHall.columns, defaultHall.rows) : { ...fallback.exit };
  const tactile = Array.isArray(input.tactile) ? input.tactile.map(validateTactilePoint) : [];
  const ids = new Set();
  for (const point of tactile) {
    requireValue(!ids.has(point.id), 'tactile', '触觉点编号重复：' + point.id);
    ids.add(point.id);
  }
  return { requirement, entrance, exit, tactile };
}

function equipmentCells(hall) {
  const blocked = new Set();
  for (const zone of hall.keepClear) {
    const kind = zone.kind ?? (/设备|配电/.test(zone.name) ? 'equipment' : 'corridor');
    if (kind !== 'equipment') continue;
    for (let y = zone.y; y < zone.y + zone.h; y++) {
      for (let x = zone.x; x < zone.x + zone.w; x++) blocked.add(cellKey(x, y));
    }
  }
  return blocked;
}

export function buildBlocked(hall, pieces) {
  const blocked = equipmentCells(hall);
  for (const piece of pieces) {
    const box = piece.box;
    if (!box) continue;
    for (let y = box.y; y < box.y + box.h; y++) {
      for (let x = box.x; x < box.x + box.w; x++) {
        if (x >= 0 && y >= 0 && x < hall.columns && y < hall.rows) blocked.add(cellKey(x, y));
      }
    }
  }
  return blocked;
}

function bfs(start, goal, blocked, columns, rows) {
  const startKey = cellKey(start.x, start.y);
  const goalKey = cellKey(goal.x, goal.y);
  if (blocked.has(startKey) || blocked.has(goalKey)) return null;
  const previous = new Map([[startKey, null]]);
  const queue = [startKey];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    if (current === goalKey) break;
    const { x, y } = parseKey(current);
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) continue;
      const nextKey = cellKey(nx, ny);
      if (blocked.has(nextKey) || previous.has(nextKey)) continue;
      previous.set(nextKey, current);
      queue.push(nextKey);
    }
  }
  if (!previous.has(goalKey)) return null;
  const cells = [];
  let cursor = goalKey;
  while (cursor !== null) {
    cells.push(parseKey(cursor));
    cursor = previous.get(cursor);
  }
  return cells.reverse();
}

function connectedComponent(start, blocked, columns, rows) {
  const startKey = cellKey(start.x, start.y);
  const seen = new Set([startKey]);
  const queue = [startKey];
  for (let head = 0; head < queue.length; head++) {
    const { x, y } = parseKey(queue[head]);
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) continue;
      const nextKey = cellKey(nx, ny);
      if (blocked.has(nextKey) || seen.has(nextKey)) continue;
      seen.add(nextKey);
      queue.push(nextKey);
    }
  }
  return seen;
}

export function hasTurningSpace(x, y, blocked, columns, rows, size = 2) {
  for (let originX = x - size + 1; originX <= x; originX++) {
    for (let originY = y - size + 1; originY <= y; originY++) {
      if (originX < 0 || originY < 0 || originX + size > columns || originY + size > rows) continue;
      let clear = true;
      for (let dy = 0; dy < size && clear; dy++) {
        for (let dx = 0; dx < size; dx++) {
          if (blocked.has(cellKey(originX + dx, originY + dy))) {
            clear = false;
            break;
          }
        }
      }
      if (clear) return true;
    }
  }
  return false;
}

function stopDisplayName(point, piece) {
  if (point.title) return point.title;
  if (piece?.names?.zh) return piece.names.zh;
  const motif = point.fabric ? fabric(point.fabric) : null;
  return motif ? motif.names.zh : point.id;
}

function orderStops(access, pieces) {
  const pieceById = new Map(pieces.map(piece => [piece.id, piece]));
  return access.tactile.map((point, index) => ({ point, piece: point.fabric ? pieceById.get(point.fabric) : null, index }))
    .sort((left, right) => {
      const lb = left.piece?.box;
      const rb = right.piece?.box;
      const ly = lb ? lb.y : left.point.y;
      const lx = lb ? lb.x : left.point.x;
      const ry = rb ? rb.y : right.point.y;
      const rx = rb ? rb.x : right.point.x;
      return ly - ry || lx - rx || left.point.y - right.point.y ||
        left.point.x - right.point.x || left.index - right.index;
    });
}

function anchor(ref, id, name, position) {
  return { ref, id, name, x: position.x, y: position.y };
}

function flattenLegs(legs) {
  const cells = [];
  for (const leg of legs) {
    if (!leg.cells) continue;
    for (const cell of leg.cells) {
      const last = cells[cells.length - 1];
      if (last && last.x === cell.x && last.y === cell.y) continue;
      cells.push(cell);
    }
  }
  return cells;
}

export function computeRoute(accessInput, pieces, hall = defaultHall) {
  const access = normalizeAccess(accessInput);
  const columns = hall.columns;
  const rows = hall.rows;
  const blocked = buildBlocked(hall, pieces);
  const entrance = access.entrance;
  const exit = access.exit;
  const entranceKey = cellKey(entrance.x, entrance.y);
  const exitKey = cellKey(exit.x, exit.y);
  const entranceFree = !blocked.has(entranceKey);
  const exitFree = !blocked.has(exitKey);
  const component = entranceFree ? connectedComponent(entrance, blocked, columns, rows) : new Set();
  const exitReachable = exitFree && component.has(exitKey);

  const endpointIssues = [];
  if (!entranceFree) endpointIssues.push({ code: 'entrance-blocked', message: '入口格位被展件、展签或设备占用' });
  if (!exitFree) endpointIssues.push({ code: 'exit-blocked', message: '出口格位被展件、展签或设备占用' });
  if (entranceFree && exitFree && !exitReachable) {
    endpointIssues.push({ code: 'route-disconnected', message: '入口与出口之间没有连续可通行空间' });
  }

  const ordered = orderStops(access, pieces);
  const stops = ordered.map(({ point, piece }) => {
    const at = cellKey(point.x, point.y);
    const cellFree = !blocked.has(at);
    const turning = !access.requirement.turning ||
      hasTurningSpace(point.x, point.y, blocked, columns, rows, 2);
    const reachable = cellFree && component.has(at);
    const reasons = [];
    if (!cellFree) {
      reasons.push({ code: 'occupied', message: '触觉点格位被展件展签或设备占用，需要重新选点' });
    } else if (!turning) {
      reasons.push({ code: 'no-turning', message: '触觉点旁没有可供轮椅回转的连续空间' });
    }
    if (cellFree && turning && !reachable) {
      reasons.push({ code: 'cut-off', message: '该点与入口不在同一连通区域，绕不过去' });
    }
    if (cellFree && turning && reachable && !exitReachable) {
      reasons.push({ code: 'no-exit', message: '从该点无法沿连续通道到达出口' });
    }
    return {
      id: point.id,
      fabric: point.fabric,
      name: stopDisplayName(point, piece),
      x: point.x,
      y: point.y,
      title: point.title,
      note: point.note,
      committed: point.committed,
      cellFree,
      turning,
      reachable,
      effective: reasons.length === 0,
      reasons,
    };
  });

  const promisedAnchors = [
    anchor('entrance', 'entrance', '入口', entrance),
    ...stops.map(stop => anchor('stop', stop.id, stop.name, stop)),
    anchor('exit', 'exit', '出口', exit),
  ];
  const segments = [];
  for (let index = 1; index < promisedAnchors.length; index++) {
    const from = promisedAnchors[index - 1];
    const to = promisedAnchors[index];
    const cells = bfs(from, to, blocked, columns, rows);
    const kind = index === 1 ? (stops.length === 0 ? 'through' : 'entrance') :
      index === promisedAnchors.length - 1 ? 'exit' : 'between';
    segments.push({
      index: index - 1,
      kind,
      from: { id: from.id, name: from.name, x: from.x, y: from.y },
      to: { id: to.id, name: to.name, x: to.x, y: to.y },
      ok: cells !== null,
      cells,
    });
  }

  const effectiveStops = stops.filter(stop => stop.effective);
  const guideAnchors = [
    anchor('entrance', 'entrance', '入口', entrance),
    ...effectiveStops.map(stop => anchor('stop', stop.id, stop.name, stop)),
    anchor('exit', 'exit', '出口', exit),
  ];
  const legs = [];
  let chainOk = true;
  for (let index = 1; index < guideAnchors.length; index++) {
    const from = guideAnchors[index - 1];
    const to = guideAnchors[index];
    const cells = bfs(from, to, blocked, columns, rows);
    const ok = cells !== null;
    chainOk = chainOk && ok;
    const kind = index === 1 ? (effectiveStops.length === 0 ? 'through' : 'entrance') :
      index === guideAnchors.length - 1 ? 'exit' : 'between';
    legs.push({
      kind,
      fromId: from.id,
      toId: to.id,
      from: { id: from.id, name: from.name, x: from.x, y: from.y },
      to: { id: to.id, name: to.name, x: to.x, y: to.y },
      ok,
      cells,
    });
  }

  const guideOk = effectiveStops.length > 0 && chainOk && entranceFree && exitFree && exitReachable;
  const rearrange = stops
    .filter(stop => stop.committed && !stop.effective)
    .map(stop => ({
      id: stop.id,
      fabric: stop.fabric,
      name: stop.name,
      x: stop.x,
      y: stop.y,
      reasons: stop.reasons.map(reason => ({ code: reason.code, message: reason.message })),
    }));

  return {
    columns,
    rows,
    entrance: { ...entrance },
    exit: { ...exit },
    blocked: [...blocked].map(parseKey).sort((a, b) => a.y - b.y || a.x - b.x),
    endpointIssues,
    stops,
    segments,
    guide: {
      ok: guideOk,
      stopOrder: effectiveStops.map(stop => stop.id),
      cells: flattenLegs(legs),
      legs,
    },
    rearrange,
    summary: {
      registered: stops.length,
      effective: effectiveStops.length,
      committed: stops.filter(stop => stop.committed).length,
      committedOk: stops.filter(stop => stop.committed && stop.effective).length,
      rearrange: rearrange.length,
    },
  };
}

export function newTactileId() {
  return 't-' + (globalThis.crypto?.randomUUID?.() ??
    Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
}

export { Problem };
