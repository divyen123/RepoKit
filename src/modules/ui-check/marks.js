import { breakRanges } from '../../core/page/widths.js';
import { waysToChange } from '../../page/changes.js';
import { byId, nameOf } from '../../page/frame.js';

/** What to draw on the page for one mistake. */
export function marksFor(item) {
  const all = item.places || [item.ids];
  if (item.kind === 'height' || item.kind === 'corner') return all.flatMap((ids) => ids.map((id, i) => ({ id, tone: 'wrong', kind: item.kind, value: item.values[i], size: item.values[i] })));
  if (item.kind === 'edge') return all.flatMap((ids) => ids.map((id) => ({ id, tone: 'wrong', kind: item.side })));
  if (item.kind === 'gap') return all.map((ids) => ({ id: ids[1], tone: 'wrong', kind: item.way === 'row' ? 'gap-x' : 'gap-y', value: item.values[0], size: item.values[0] }));
  return [...new Set([...item.ids, ...all.map(([id]) => id)])].map((id) => ({ id, tone: 'wrong' }));
}

/**
 * The changes that settle a mistake: { ones, all }. `ones` touches only the places that were found,
 * `all` the shared style behind them. `all` is empty when there is none.
 */
export function planFix(doc, item, fix) {
  const ones = [], all = [];
  let reached = 0;
  for (const { target, targets: own, prop, value } of fix.edits) {
    const at = item.ids.indexOf(target), targets = own || [...new Set((item.places || [item.ids]).map((ids) => ids[at] ?? target))], lines = new Set();
    for (const id of targets) {
      const { one } = waysToChange(doc, id, prop, value), line = one?.kind === 'rule' ? `${one.sheet} ${one.selector}` : one?.src || id;
      if (one && !lines.has(line)) { lines.add(line); ones.push(one); }
    }
    const shared = waysToChange(doc, targets[0], prop, value).all;
    if (shared && targets.every((id) => byId(doc, id)?.matches(shared.selector))) { all.push(shared); reached += shared.count; }
  }
  const covered = ones.reduce((sum, { count }) => sum + count, 0);
  return { ones, all: all.length === fix.edits.length ? all : [], covered, reached, isShared: all.length === fix.edits.length && reached > covered };
}

const RANGES = { past: 'Sticks out of the page', cut: 'Gets cut off', overlap: 'Lies on another part', blocked: 'Control covered by another layer', spacing: 'Review alignment and gaps' };

/** Mistakes that only show on other screens than the one that is open. */
export function onOtherScreens(scan, doc, width, now) {
  if (!scan || !doc) return [];
  return breakRanges(scan).filter((range) => (width < range.from || width > range.to) && !now.some((item) => item.kind === range.kind && item.ids[0] === range.id)).slice(0, 12).map((range) => {
    const el = byId(doc, range.id);
    return { id: `screens ${range.kind} ${range.id} ${range.from}`, group: 'screens', kind: range.kind, title: RANGES[range.kind], detail: `${el ? nameOf(el) : 'A part'}, ${range.isFirst ? `up to ${range.to}px` : range.from === range.to ? `at ${range.from}px` : `from ${range.from} to ${range.to}px`} wide.`, ids: [range.id], places: [[range.id]], fixes: [], width: Math.round((range.from + range.to) / 2) };
  });
}
