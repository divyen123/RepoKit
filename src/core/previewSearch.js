// Find literal, case-insensitive matches without changing offsets in the source text.
export function findPreviewMatches(lines, query, limit = 2000) {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(escaped, 'giu');
  const matches = [];
  for (let lineIndex = 0; lineIndex < lines.length && matches.length < limit; lineIndex++) {
    pattern.lastIndex = 0;
    let match;
    while (matches.length < limit && (match = pattern.exec(lines[lineIndex])) !== null) {
      matches.push({ lineIndex, start: match.index, end: match.index + match[0].length });
    }
  }
  return matches;
}
