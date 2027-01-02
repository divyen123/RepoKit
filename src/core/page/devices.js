// Joins what was found on several screens, and says it in words. Used by the web page and by the command line.

const px = (value) => `${Math.round(value)}px`;
export const KINDS = [
  ['past', 'Sticks out of the page'], ['label', 'Words are cut off'], ['bars', 'Bars lie on each other'], ['tap', 'Too small for a finger'],
  ['clip', 'Clipped by a parent'], ['cropped', 'Control outside visible height'], ['blocked', 'Control covered by another layer'],
  ['collision', 'Content overlaps'], ['spacing', 'Review alignment and gaps'],
];

/** One sentence for one finding. */
export function sentence(item) {
  if (item.kind === 'past' && item.viewport) {
    const edge = item.side === 'left' ? 'left' : 'right';
    return `Extends ${px(item.by)} past the ${edge} edge of the ${item.viewport}px viewport.` + (item.hiddenBy ? ` Clipped by ${item.hiddenBy}.` : '');
  }
  if (item.kind === 'clip') return `${item.hiddenBy} hides ${item.full ? 'the entire element' : px(item.by)} ${item.side === 'y' ? 'vertically' : 'horizontally'}.`;
  if (item.kind === 'cropped') return `This ${item.fixed ? 'fixed ' : ''}control extends ${px(item.by)} beyond the visible height.`;
  if (item.kind === 'blocked') return `Another layer intercepts clicks at all five sampled points, including ${item.other} at the centre.`;
  if (item.kind === 'collision') return `Overlaps “${item.otherName}” by ${px(item.by)}. Check positioning and text wrapping.`;
  if (item.kind === 'spacing') return item.side === 'gap' ? `The gap before this item is ${px(item.by)} larger than usual for this group.` : `This edge is ${px(item.by)} out of line with similar items.`;
  if (item.kind === 'past') return item.hiddenBy ? `${px(item.by)} of it can’t be seen, because ${item.hiddenBy.split(' > ').at(-1)} hides it.` : `It is ${px(item.by)} too wide, so the page scrolls sideways.`;
  if (item.kind === 'label') return item.side === 'out' ? `The words are ${px(item.by)} longer than their box.` : `${px(item.by)} of the words ${item.side === 'y' ? 'below ' : ''}can’t be seen.`;
  if (item.kind === 'bars') return `It covers ${px(item.by)} of “${item.otherName}”.`;
  return `It is ${px(item.box.width)} by ${px(item.box.height)}. A finger needs at least 24px.`;
}

/**
 * `scans` are [{ id, label, width, found }]. The same part on several screens becomes one entry, the worst first, and so do
 * parts that repeat, such as a button in every row: { kind, name, selector, part, places, screens: [{ id, label, by, box, text, boxes }] }.
 */
export function joinScans(scans) {
  const list = new Map();
  for (const { id, label, found } of scans) {
    for (const item of found) {
      const key = `${item.kind} ${item.selector.replace(/:nth-child\(\d+\)/g, '')} ${item.other || ''}`, entry = list.get(key) || { key, kind: item.kind, selector: item.selector, part: item.id, other: item.otherId, name: item.name, places: [], screens: [] };
      if (!entry.places.some(({ selector }) => selector === item.selector)) entry.places.push({ selector: item.selector, part: item.id, name: item.name });
      const screen = entry.screens.find((other) => other.id === id), place = { selector: item.selector, part: item.id, box: item.box };
      if (screen) screen.boxes.push(place); else entry.screens.push({ id, label, by: item.by, box: item.box, text: sentence(item), boxes: [place] });
      list.set(key, entry);
    }
  }
  const order = KINDS.map(([kind]) => kind);
  return [...list.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.screens.length - a.screens.length || b.screens[0].by - a.screens[0].by);
}

/** Selectors and places as text, to paste into a ticket or a chat. */
export function reportText(items, address = '') {
  const lines = KINDS.flatMap(([kind, title]) => {
    const list = items.filter((item) => item.kind === kind);
    return list.length ? [`\n${title}`, ...list.flatMap((item) => [`- ${item.name}${item.places.length > 1 ? `, in ${item.places.length} places` : ''}. ${item.screens[0].text}`, ...item.places.flatMap(({ selector }) => [`    ${selector}`, ...item.screens.flatMap(({ label, boxes }) => boxes.filter((place) => place.selector === selector).map(({ box }) => `        ${label}: x ${box.x}, y ${box.y}, ${box.width} × ${box.height}`))])])] : [];
  });
  return `${address ? `${address}\n` : ''}${lines.length ? lines.join('\n').trimStart() : 'Everything fits on these screens.'}\n`;
}

/** The biggest scale at which all screens fit into a room, in one row or in two: { scale, rows }. Rounded down, so a row never breaks because of a hair. */
export function packScreens(screens, room, gap = 20, title = 30, smallest = 0.22) {
  const ways = [[screens], [screens.slice(0, -1), screens.slice(-1)]].filter((rows) => rows.every((row) => row.length));
  return ways.map((rows) => {
    const across = rows.map((row) => (room.width - gap * (row.length - 1)) / row.reduce((sum, { width }) => sum + width, 0));
    const down = (room.height - rows.length * title - gap * (rows.length - 1)) / rows.reduce((sum, row) => sum + Math.max(...row.map(({ height }) => height)), 0);
    return { rows, scale: Math.floor(Math.max(smallest, Math.min(1, down, ...across)) * 10000) / 10000 };
  }).sort((a, b) => b.scale - a.scale)[0];
}
