// On which screens a page breaks. A scan is [{ width, breaks: [{ kind, id, by }] }], from narrow to wide.

/** One entry per broken part and stretch of widths: { kind, id, from, to, by }. The widest stretches come first. */
export function breakRanges(scan) {
  const open = new Map(), done = [];
  scan.forEach(({ width, breaks }, at) => {
    const now = new Set();
    for (const item of breaks) {
      const key = `${item.kind} ${item.id}`, range = open.get(key);
      now.add(key);
      if (range) { range.to = width; range.by = Math.max(range.by, item.by); } else open.set(key, { ...item, from: width, to: width, isFirst: at === 0 });
    }
    for (const [key, range] of open) if (!now.has(key)) { done.push(range); open.delete(key); }
  });
  return [...done, ...open.values()].sort((a, b) => (b.to - b.from) - (a.to - a.from) || b.by - a.by);
}

/** The stretches of the ruler where at least one part is broken: [{ from, to, count }]. */
export function brokenStretches(scan) {
  const list = [];
  scan.forEach(({ width, breaks }, at) => {
    if (!breaks.length) return;
    const last = list.at(-1);
    if (last && scan[at - 1]?.width === last.to) { last.to = width; last.count = Math.max(last.count, breaks.length); } else list.push({ from: width, to: width, count: breaks.length });
  });
  return list;
}

export const NARROWEST = 280, WIDEST = 2000;
export const clampWidth = (width) => Math.min(WIDEST, Math.max(NARROWEST, Math.round(width)));

/** Widths to look at: close together where phones are, wider apart where it matters less. */
export function scanWidths(low = 320, high = 1600) {
  const list = [];
  for (let width = low; width <= high; width += width < 480 ? 10 : width < 1024 ? 24 : 48) list.push(width);
  return list;
}

export const DEVICES = [{ id: 'phone', label: 'Phone', width: 390, height: 844 }, { id: 'foldable', label: 'Foldable', width: 673, height: 841 }, { id: 'tablet', label: 'Tablet', width: 820, height: 1180 }, { id: 'desktop', label: 'Desktop', width: 1440, height: 900 }];
/** Phones and tablets lay their scrollbars over the page, so there it is as wide as the screen. On a computer they take some room. */
export const BARS_CSS = '@media (max-width:1023px){*{scrollbar-width:none!important}}';
export const deviceName = (width) => (width < 600 ? 'phones' : width < 1024 ? 'tablets' : 'computers');
