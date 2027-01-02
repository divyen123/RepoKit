import { compareNeighbours, joinRepeats, nearColors } from './lineup.js';

// The two lists of UI Check: what is wrong and what is right, in plain words. There is no score on purpose:
// a number would say how good a page is, and only a person can.

const px = (value) => `${value}px`, many = (count, one, more = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : more}`;
const PROPS = { height: 'height', corner: 'border-radius', gap: null, edge: null };
const TITLES = {
  height: () => 'Almost the same height', corner: () => 'Almost the same corners', gap: () => 'One gap is a little different',
  edge: ({ side }) => (side === 'centre' ? 'Almost centred' : `Almost the same ${side} edge`), color: ({ values }) => `${values.length === 2 ? 'Two' : values.length} colours nobody can tell apart`,
};
const PARTS = { color: 'text', 'background-color': 'background', 'border-color': 'border' };

function describe(item) {
  const [a, b] = item.values, [first, second] = item.labels || [];
  if (item.kind === 'color') { const { values } = item, rest = values.length > 5 ? values.length - 4 : 0, shown = values.slice(0, rest ? 4 : -1).join(', '); return `${shown} and ${rest ? `${rest} more` : values.at(-1)} are ${values.length === 2 ? 'both' : 'all'} used as a ${PARTS[item.prop]} colour.`; }
  if (item.kind === 'gap') return `The gap before ${second} is ${px(a)}, the others are ${px(b)}.`;
  if (item.kind === 'edge') return `${first} and ${second} are ${px(item.off)} apart.`;
  return `${first} is ${px(a)}, ${second} is ${px(b)}.`;
}

/** The changes that would settle it, one per value that both could have. */
function fixes(item) {
  if (item.kind === 'color') { const value = item.values.at(-1); return [{ text: `Use ${value}`, edits: item.odd.map((targets) => ({ target: targets[0], targets, prop: item.prop, value })) }]; }
  const prop = PROPS[item.kind];
  if (!prop) return [];
  return [...item.values].sort((a, b) => b - a).map((value) => ({ text: `Both ${px(value)}`, edits: item.ids.filter((_, i) => item.values[i] !== value).map((target) => ({ target, prop, value: px(value) })) }));
}

/**
 * `measured` is { groups, colors, texts, breaks }. `limits` says how long the data behind a text can get: id -> { max, from }.
 * Returns { wrong, right }.
 */
export function judge({ groups, colors, texts, breaks }, limits = {}) {
  const { found, fine } = compareNeighbours(groups), wrong = [], right = [];
  for (const item of [...joinRepeats(found), ...nearColors(colors)].sort((a, b) => (b.off || 0) - (a.off || 0))) {
    wrong.push({ id: `${item.kind} ${item.ids.join(' ')}`, group: 'lineup', kind: item.kind, title: TITLES[item.kind](item), detail: describe(item), ids: item.ids, places: item.places, values: item.values, side: item.side, way: item.way, fixes: fixes(item) });
  }
  for (const item of breaks) {
    const text = texts.find((other) => other.id === item.id);
    if (item.kind === 'cut' && text?.isCut) continue; // told below, with the number of letters that fit
    wrong.push({ id: `${item.kind} ${item.id}`, group: 'fit', kind: item.kind, ids: [item.id, item.other].filter(Boolean), places: [[item.id]], fixes: [],
      title: item.title || { past: 'Sticks out of the page', cut: 'Cut off', overlap: 'Two parts lie on each other' }[item.kind],
      detail: item.detail || (item.kind === 'overlap' ? `They overlap by ${px(item.by)}.` : `${item.label ? `${item.label}: ` : ''}${px(item.by)} can’t be seen.`),
      isMild: item.kind === 'spacing' });
  }
  for (const text of texts) {
    const limit = limits[text.id], short = text.text.length > 28 ? `${text.text.slice(0, 27)}…` : text.text, room = { group: 'room', ids: [text.id], places: [[text.id]], fixes: [], limit: text.limit, max: limit?.max };
    if (text.canWrap) room.fixes = [{ text: 'Let it use a second line', edits: [{ target: text.id, prop: 'white-space', value: 'normal' }] }];
    if (limit && text.limit !== null && limit.max > text.limit && text.how !== 'wraps') wrong.push({ id: `data ${text.id}`, kind: 'data', title: 'Your data can be longer than this', detail: `“${short}” has room for ${many(text.limit, 'letter')}. ${limit.from} ${limit.max === Infinity ? 'has no limit' : `allows ${limit.max.toLocaleString('en-US')}`}.`, ...room });
    else if (text.isCut) wrong.push({ id: `text ${text.id}`, kind: 'text', title: 'Text is cut off', detail: `“${short}” has ${many(text.length, 'letter')}, and ${text.limit} fit.`, ...room });
    else if (text.limit !== null && text.how !== 'wraps' && text.limit < Math.ceil(text.length * 1.35)) wrong.push({ id: `text ${text.id}`, kind: 'tight', isMild: true, title: 'Little room for longer words', detail: `“${short}” breaks after ${many(text.limit, 'letter')}. German often needs a third more than English.`, ...room });
  }

  // The same line of code draws many names. That is one mistake, and the longest text shows it best.
  const byLine = new Map(), linkOf = new Map(texts.map((text) => [text.id, text.link]));
  for (const item of wrong.filter(({ group }) => group === 'room')) {
    const key = `${item.kind} ${linkOf.get(item.ids[0]) || item.id}`, first = byLine.get(key);
    if (!first) { byLine.set(key, item); continue; }
    first.places.push(item.ids);

    wrong.splice(wrong.indexOf(item), 1);
  }

  const say = (id, count, one, more) => { if (count) right.push({ id, text: `${many(count, one, more)}` }); };
  say('height', fine.height, 'pair of neighbours has exactly the same height', 'pairs of neighbours have exactly the same height');
  say('edge', fine.edge, 'pair lines up exactly', 'pairs line up exactly');
  say('corner', fine.corner, 'pair has the same corners', 'pairs have the same corners');
  say('gap', fine.gap, 'gap is the same as the one beside it', 'gaps are the same as the ones beside them');
  say('room', texts.filter((text) => !text.isCut && (text.limit === null || text.how === 'wraps' || text.limit >= Math.ceil(text.length * 1.35))).length, 'text has room to grow by a third', 'texts have room to grow by a third');
  say('data', texts.filter((text) => limits[text.id] && (text.limit === null || text.how === 'wraps' || text.limit >= limits[text.id].max)).length, 'text has room for all that your data allows', 'texts have room for all that your data allows');
  if (!breaks.some(({ kind }) => kind === 'past')) right.push({ id: 'past', text: 'Nothing sticks out of the page' });
  if (!breaks.some(({ kind }) => kind === 'overlap' || kind === 'blocked')) right.push({ id: 'overlap', text: 'No content overlaps detected' });
  return { wrong, right };
}
