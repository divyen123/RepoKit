// The changed lines of a file with a little of what is around them. Files can be long, but changes are few,
// so this walks along both texts and only searches where they differ (the method of Myers).

function changedLines(a, b) {
  const most = a.length + b.length, reach = new Map([[1, 0]]), trail = [];
  for (let edits = 0; edits <= most; edits++) {
    trail.push(new Map(reach));
    for (let k = -edits; k <= edits; k += 2) {
      let x = k === -edits || (k !== edits && (reach.get(k - 1) ?? -1) < (reach.get(k + 1) ?? -1)) ? reach.get(k + 1) : reach.get(k - 1) + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      reach.set(k, x);
      if (x >= a.length && x - k >= b.length) return walkBack(trail, a.length, b.length);
    }
  }
  return [];
}

function walkBack(trail, x, y) {
  const steps = [];
  for (let edits = trail.length - 1; edits > 0; edits--) {
    const reach = trail[edits], k = x - y, from = k === -edits || (k !== edits && (reach.get(k - 1) ?? -1) < (reach.get(k + 1) ?? -1)) ? k + 1 : k - 1, px = reach.get(from), py = px - from;
    while (x > px && y > py && x - 1 >= 0 && y - 1 >= 0 && !(x === px + 1 && y === py) && !(x === px && y === py + 1)) { x--; y--; }
    steps.push(from === k + 1 ? { type: 'add', new: py } : { type: 'remove', old: px });
    x = px; y = py;
  }
  return steps.reverse();
}

/** Groups of lines: [{ line, rows: [{ type: 'same' | 'add' | 'remove', text }] }]. */
export function hunks(before, after, around = 2) {
  const a = before.split(/\r?\n/), b = after.split(/\r?\n/), steps = changedLines(a, b);
  const removed = new Set(steps.filter(({ type }) => type === 'remove').map((step) => step.old)), added = new Set(steps.filter(({ type }) => type === 'add').map((step) => step.new));
  const rows = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (removed.has(i)) rows.push({ type: 'remove', text: a[i], line: ++i });
    else if (added.has(j)) rows.push({ type: 'add', text: b[j++], line: i + 1 });
    else { rows.push({ type: 'same', text: a[i] ?? b[j], line: i + 1 }); i++; j++; }
  }
  const groups = [];
  rows.forEach((row, at) => {
    if (row.type === 'same') return;
    const from = Math.max(0, at - around), to = Math.min(rows.length, at + around + 1), last = groups.at(-1);
    if (last && from <= last.to) last.to = to; else groups.push({ from, to });
  });
  return groups.map(({ from, to }) => ({ line: rows[from].line, rows: rows.slice(from, to).map(({ type, text }) => ({ type, text })) }));
}

/** The changes of several files as text that can be pasted into a chat or a review. */
export function patchText(files, left = []) {
  const parts = files.map(({ path, before, after }) => `${path}\n${hunks(before, after).map((group) => `@@ line ${group.line}\n${group.rows.map(({ type, text }) => `${{ add: '+', remove: '-', same: ' ' }[type]}${text}`).join('\n')}`).join('\n')}`);
  if (left.length) parts.push(`To do by hand:\n${left.map(({ change, reason }) => `- ${change.label}: ${change.kind === 'text' ? `text “${change.value}”` : `${change.prop}: ${change.value}`} (was ${change.was}). ${reason}`).join('\n')}`);
  return parts.join('\n\n');
}
