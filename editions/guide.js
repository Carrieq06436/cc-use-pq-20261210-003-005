import { fabric } from '../weave/catalog.js';
import { requireValue } from '../floor/errors.js';

function localizedName(stop, point, piece, locale) {
  if (point?.title) return point.title;
  if (piece?.sign?.title) return piece.sign.title;
  const motif = stop.fabric ? fabric(stop.fabric) : null;
  return motif ? (motif.names[locale] ?? motif.names.zh) : stop.id;
}

function zoneKind(zone) {
  return zone.kind ?? (/设备|配电/.test(zone.name) ? 'equipment' : 'corridor');
}

export function guideFor(entry) {
  const route = entry.route;
  const access = entry.access ?? { tactile: [] };
  const points = new Map((access.tactile ?? []).map(point => [point.id, point]));
  const pieces = new Map(entry.pieces.map(piece => [piece.id, piece]));
  const allStops = route?.stops ?? [];
  const stops = allStops.filter(stop => stop.effective).map(stop => {
    const point = points.get(stop.id) ?? null;
    const piece = stop.fabric ? pieces.get(stop.fabric) ?? null : null;
    return {
      id: stop.id,
      name: localizedName(stop, point, piece, entry.locale),
      x: stop.x,
      y: stop.y,
      committed: Boolean(stop.committed),
    };
  });
  return {
    number: entry.number,
    title: entry.title,
    locale: entry.locale,
    columns: entry.hall.columns,
    rows: entry.hall.rows,
    entrance: route?.entrance ?? access.entrance ?? { x: 0, y: 0 },
    exit: route?.exit ?? access.exit ?? { x: 0, y: 5 },
    zones: entry.hall.keepClear.map(zone => ({
      x: zone.x, y: zone.y, w: zone.w, h: zone.h, kind: zoneKind(zone),
    })),
    blocks: entry.pieces.map(piece => [piece.box.x, piece.box.y, piece.box.w, piece.box.h]),
    route: {
      ok: Boolean(route?.guide?.ok),
      order: route?.guide?.stopOrder ?? [],
      cells: route?.guide?.cells ?? [],
    },
    stops,
    bad: (route?.rearrange ?? []).map(item => ({
      id: item.id,
      name: item.name,
      x: item.x,
      y: item.y,
      messages: item.reasons.map(reason => reason.message),
    })),
    issues: (route?.endpointIssues ?? []).map(issue => issue.message),
  };
}

export function tactileDetail(entry, id) {
  requireValue(typeof id === 'string' && id.length > 0 && id.length <= 64,
    'tactile', '触觉点编号无效');
  const point = (entry.access?.tactile ?? []).find(item => item.id === id);
  requireValue(point, 'tactile', '这一展本没有登记该触觉停靠点', 404);
  const piece = point.fabric ? entry.pieces.find(item => item.id === point.fabric) : null;
  const motif = point.fabric ? fabric(point.fabric) : null;
  return {
    id: point.id,
    number: entry.number,
    locale: entry.locale,
    name: point.title || piece?.sign?.title || motif?.names[entry.locale] || point.id,
    note: point.note?.[entry.locale] ?? null,
    labelTitle: piece?.sign?.title ?? null,
    lines: piece?.sign?.content ?? null,
  };
}
