// Finds things that are almost the same. A difference of 1 to 4 pixels is rarely meant, and nobody sees why it looks off.

const LEAST = 0.6, MOST = 4;
const round = (value) => Math.round(value * 10) / 10;
const isNear = (a, b) => Math.abs(a - b) > LEAST && Math.abs(a - b) <= MOST;
const isSame = (a, b) => Math.abs(a - b) <= LEAST;

/** 'row' when b stands to the right of a, 'column' when it stands below. */
export function direction(a, b) {
  if (b.left >= a.right - 1 && b.top < a.bottom && a.top < b.bottom) return 'row';
  if (b.top >= a.bottom - 1 && b.left < a.right && a.left < b.right) return 'column';
  return null;
}

/**
 * Compares neighbours. `groups` holds the visible boxes of each parent in order: { id, src, label, box, corner }.
 * Returns { found: [{ kind, ids, srcs, labels, values, off }], fine: { height, edge, corner, gap } }, where `fine` counts what matches.
 */
export function compareNeighbours(groups) {
  const found = [], fine = { height: 0, edge: 0, corner: 0, gap: 0 };
  const add = (kind, a, b, values, extra) => found.push({ kind, ids: [a.id, b.id], srcs: [a.src, b.src], labels: [a.label, b.label], values: values.map(round), off: round(Math.abs(values[0] - values[1])), ...extra });
  for (const group of groups) {
    const gaps = [];
    for (let i = 1; i < group.length; i++) {
      const a = group[i - 1], b = group[i], way = direction(a.box, b.box);
      if (!way) continue;
      const heights = [a.box.bottom - a.box.top, b.box.bottom - b.box.top];
      if (way === 'row') {
        gaps.push({ a, b, way, size: b.box.left - a.box.right });
        if (Math.max(...heights) < 120) { if (isNear(...heights)) add('height', a, b, heights); else if (isSame(...heights)) fine.height += 1; }
      } else {
        gaps.push({ a, b, way, size: b.box.top - a.box.bottom });
        const sides = [['left', a.box.left, b.box.left], ['right', a.box.right, b.box.right], ['centre', (a.box.left + a.box.right) / 2, (b.box.left + b.box.right) / 2]];
        if (sides.some(([, x, y]) => isSame(x, y))) fine.edge += 1;
        else { const [side, x, y] = sides.sort((p, q) => Math.abs(p[1] - p[2]) - Math.abs(q[1] - q[2]))[0]; if (isNear(x, y)) add('edge', a, b, [x, y], { side }); }
      }
      if (a.corner && b.corner && Math.max(a.corner, b.corner) < 40 && Math.abs(heights[0] - heights[1]) < Math.max(12, heights[0] * 0.2)) { if (isNear(a.corner, b.corner)) add('corner', a, b, [a.corner, b.corner]); else if (isSame(a.corner, b.corner)) fine.corner += 1; }
    }
    // One gap that differs from two or more equal ones.
    for (const way of ['row', 'column']) {
      const list = gaps.filter((gap) => gap.way === way && gap.size > -1);
      if (list.length < 3) continue;
      const usual = list.map((gap) => list.filter((other) => isSame(gap.size, other.size))).sort((x, y) => y.length - x.length)[0];
      if (usual.length < 2) continue;
      fine.gap += usual.length - 1;
      for (const gap of list) if (isNear(gap.size, usual[0].size)) add('gap', gap.a, gap.b, [gap.size, usual[0].size], { way });
    }
  }
  return { found, fine };
}

/** The same mistake drawn several times by one line of code is one mistake. */
export function joinRepeats(found) {
  const byCode = new Map();
  for (const pair of found) {
    // Which of the two comes first says nothing about a height or a corner.
    const isTurned = /height|corner/.test(pair.kind) && pair.values[0] < pair.values[1], item = isTurned ? { ...pair, ...Object.fromEntries(['ids', 'srcs', 'labels', 'values'].map((name) => [name, [...pair[name]].reverse()])) } : pair;
    const key = [item.kind, item.side || item.way || '', ...item.srcs.map((src, i) => src || item.ids[i]), ...item.values.map((value) => (item.kind === 'edge' ? item.off : value))].join('|');
    if (byCode.has(key)) byCode.get(key).places.push(item.ids); else byCode.set(key, { ...item, places: [item.ids] });
  }
  return [...byCode.values()];
}

function toOklab([r, g, b]) {
  const linear = [r, g, b].map((value) => { const part = value / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; });
  const [l, m, s] = [[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]].map((row) => Math.cbrt(row.reduce((sum, weight, i) => sum + weight * linear[i], 0)));
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export const readColor = (text) => { const parts = String(text).match(/^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/ ]+([\d.]+))?\)$/); return parts && (parts[4] === undefined || Number(parts[4]) === 1) ? parts.slice(1, 4).map(Number) : null; };
export const toHex = (text) => { const rgb = readColor(text); return rgb ? `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}` : text; };

/** Two colours that nobody can tell apart. `uses` is [{ color, prop, ids }]. The rarer one is the odd one. */
export function nearColors(uses) {
  const known = uses.map((use) => ({ ...use, rgb: readColor(use.color) })).filter(({ rgb }) => rgb).map((use) => ({ ...use, lab: toOklab(use.rgb) })), left = new Set(known), found = [];
  const isNear = (a, b) => { const apart = Math.hypot(...a.lab.map((value, n) => value - b.lab[n])); return a.prop === b.prop && apart > 0 && apart <= 0.012; };
  for (const first of known) {
    if (!left.delete(first)) continue;
    // Everything that looks like it, and what looks like that.
    const family = [first];
    for (const one of family) for (const other of [...left]) if (isNear(one, other)) { left.delete(other); family.push(other); }
    if (family.length < 2) continue;
    const usual = family.reduce((best, one) => (one.ids.length > best.ids.length ? one : best)), odd = family.filter((one) => one !== usual);
    found.push({ kind: 'color', prop: usual.prop, ids: [...odd, usual].map(({ ids }) => ids[0]), values: [...odd, usual].map(({ color }) => toHex(color)), count: odd.reduce((sum, { ids }) => sum + ids.length, 0), places: odd.flatMap(({ ids }) => ids.map((id) => [id])), odd: odd.map(({ ids }) => ids) });
  }
  return found;
}
