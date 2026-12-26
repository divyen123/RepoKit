// Why one style rule wins over another, in the order the browser asks: !important, the tag's own style, layers, how exact the selector is, and what comes last.

/** Splits at commas that are not inside brackets. */
export function splitList(text) {
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    if (/[([]/.test(text[i])) depth++;
    else if (/[)\]]/.test(text[i])) depth--;
    else if (text[i] === ',' && !depth) { parts.push(text.slice(start, i).trim()); start = i + 1; }
  }
  return [...parts, text.slice(start).trim()].filter(Boolean);
}
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const add = (a, b) => a.map((value, i) => value + b[i]);
const highest = (list) => splitList(list).map(specificity).sort(compare).at(-1) || [0, 0, 0];

/** How exact one selector is: [ids, classes, tags]. */
export function specificity(selector) {
  let sum = [0, 0, 0], i = 0;
  while (i < selector.length) {
    const rest = selector.slice(i), name = rest.match(/^(?:::?|[.#])?(?:\\.|[\w-]|[^!-~\s])+/)?.[0];
    if (rest[0] === '[') { sum[1]++; i += rest.indexOf(']') + 1; continue; }
    if (!name) { i++; continue; }
    i += name.length;
    let inside = null;
    if (name[0] === ':' && selector[i] === '(') { let depth = 1, end = i + 1; while (end < selector.length && depth) { if (selector[end] === '(') depth++; else if (selector[end] === ')') depth--; end++; } inside = selector.slice(i + 1, end - 1); i = end; }
    if (name[0] === '#') sum[0]++;
    else if (name[0] === '.') sum[1]++;
    else if (/^:(?:is|not|has)$/.test(name)) sum = add(sum, highest(inside));
    else if (name === ':where') continue;
    else if (name.startsWith('::') || /^:(?:before|after|first-line|first-letter)$/.test(name)) sum[2]++;
    else if (name[0] === ':') { sum[1]++; const of = inside?.match(/\sof\s+(.*)$/); if (of) sum = add(sum, highest(of[1])); } else sum[2]++;
  }
  return sum;
}

/** The layers in order, the ones that win last. Styles outside of a layer come after all of them. */
const layerPlace = (layer, order) => { if (!layer) return Infinity; const at = order.indexOf(layer); return at < 0 ? order.indexOf(layer.split('.')[0]) : at; };

/** Sorts rules { type, important, layer, exact, index } so that the winner comes last. */
export const byStrength = (order) => (a, b) => {
  if (Boolean(a.important) !== Boolean(b.important)) return a.important ? 1 : -1;
  if (a.type !== b.type) return a.type === 'inline' ? 1 : -1;
  const layers = layerPlace(a.layer, order) - layerPlace(b.layer, order);
  if (layers && !Number.isNaN(layers)) return a.important ? -layers : layers;
  return compare(a.exact || [0, 0, 0], b.exact || [0, 0, 0]) || a.index - b.index;
};

const counted = ([ids, classes, tags]) => [[ids, 'id', 'ids'], [classes, 'class', 'classes'], [tags, 'tag', 'tags']].filter(([n]) => n).map(([n, one, more]) => `${n} ${n === 1 ? one : more}`).join(' and ') || 'nothing';
/** One sentence on why `loser` lost: { kind, text }. */
export function reasonFor(winner, loser) {
  if (winner.important && !loser.important) return { kind: 'important', text: `${winner.own || 'The tag’s own style'} is marked !important.` };
  if (winner.type === 'inline') return { kind: 'inline', text: 'A style on the tag itself wins over style rules.' };
  if (winner.layer !== loser.layer) {
    if (winner.important) return { kind: 'layer', text: `With !important, earlier layers win. ${winner.layer || 'No layer'} comes before ${loser.layer || 'styles without a layer'}.` };
    return { kind: 'layer', text: winner.layer ? `Layer “${winner.layer}” comes after “${loser.layer}”.` : `It is in the layer “${loser.layer}”. Styles outside of a layer always win.` };
  }
  if (compare(winner.exact, loser.exact)) return { kind: 'exact', text: `${winner.own} is more exact: ${counted(winner.exact)} against ${counted(loser.exact)}.` };
  return { kind: 'order', text: `Both are equally exact, and ${winner.own} comes later${winner.sheet && winner.sheet === loser.sheet ? ' in the same file' : ''}.` };
}
