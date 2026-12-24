// Search across everything, for the Ctrl+K box. Items are `{ id, kind, label, detail }`.
export const SEARCH_KINDS = [
  { id: 'action', label: 'Actions' },
  { id: 'file', label: 'Files' },
  { id: 'column', label: 'Columns' },
  { id: 'env', label: 'Env keys' },
  { id: 'prompt', label: 'Prompts' },
];

const boundary = (text, at) => at === 0 || /[^a-z\d]/.test(text[at - 1]);

/** How well one item matches, or 0. Every word has to appear, and the name counts more than the details. */
export function matchScore(item, words) {
  const label = item.label.toLowerCase(), detail = (item.detail || '').toLowerCase();
  const name = item.kind === 'file' ? label.slice(label.lastIndexOf('/') + 1) : label;
  let score = 0;
  for (const word of words) {
    const inName = name.indexOf(word), inLabel = label.indexOf(word), inDetail = detail.indexOf(word);
    if (name === word) score += 100;
    else if (inName === 0) score += 80;
    else if (inName > 0) score += [...name.matchAll(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))].some((m) => boundary(name, m.index)) ? 60 : 40;
    else if (inLabel >= 0) score += boundary(label, inLabel) ? 30 : 20;
    else if (inDetail >= 0) score += 10;
    else return 0;
  }
  // Between equal matches the shorter name is the closer one.
  return score / words.length + 5 / (1 + name.length);
}

/** Matches grouped by kind, with the group that holds the best match first. */
export function searchItems(query, items, perKind = 7) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const scored = words.length
    ? items.map((item) => ({ item, score: matchScore(item, words) })).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label))
    : items.filter((item) => item.kind === 'action').map((item) => ({ item, score: 0 }));
  return SEARCH_KINDS.map(({ id, label }) => {
    const found = scored.filter((entry) => entry.item.kind === id);
    return { id, label, best: found[0]?.score || 0, items: found.slice(0, words.length ? perKind : found.length).map((entry) => entry.item), more: words.length ? Math.max(0, found.length - perKind) : 0 };
  }).filter((group) => group.items.length).sort((a, b) => b.best - a.best);
}
