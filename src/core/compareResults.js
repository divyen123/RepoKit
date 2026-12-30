// Query results are JSON values. Object key order is immaterial, array order and types matter.
function signature(value) {
  if (Array.isArray(value)) return `[${value.map(signature).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + signature(value[k])).join(',')}}`;
  }
  return JSON.stringify(value);
}

function unique(rows, key) {
  const seen = new Set();
  for (const row of rows) {
    if (!Object.hasOwn(row, key) || row[key] == null) return false;
    const id = signature(row[key]);
    if (seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

/** Only offer identifiers present and unique on both sides. Never guess from a row number. */
export function resultKeys(before, after) {
  return Object.keys(before[0] ?? after[0] ?? {}).filter((key) => key && unique(before, key) && unique(after, key));
}

export function compareResults(before, after, key = '') {
  const changes = [];
  let same = 0;
  if (key && (!unique(before, key) || !unique(after, key))) key = '';
  const identity = (row) => signature(key ? row[key] : row);
  // A queue per signature also handles repeated rows in a join or projection.
  const remaining = new Map();
  for (const row of before) {
    const id = identity(row);
    if (!remaining.has(id)) remaining.set(id, []);
    remaining.get(id).push(row);
  }
  for (const row of after) {
    const previous = remaining.get(identity(row))?.pop();
    if (!previous) {
      changes.push({ kind: 'added', after: row });
    } else if (key && signature(previous) !== signature(row)) {
      const fields = [...new Set([...Object.keys(previous), ...Object.keys(row)])].filter((field) =>
        !Object.hasOwn(previous, field) || !Object.hasOwn(row, field) || signature(previous[field]) !== signature(row[field]));
      changes.push({ kind: 'changed', before: previous, after: row, fields });
    } else same++;
  }
  for (const rows of remaining.values()) for (const row of rows) changes.push({ kind: 'removed', before: row });
  return { key, changes, same };
}
