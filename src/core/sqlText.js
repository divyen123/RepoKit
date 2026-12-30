/** Removes comments. A block comment leaves its line breaks, so line numbers stay the same. */
export function stripSqlComments(sql) {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") { out += next; i += 2; continue; }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }
    if (ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      out += ` ${sql.slice(i, end < 0 ? sql.length : end).replace(/[^\n]/g, '')}`;
      i = end < 0 ? sql.length : end + 2;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    out += ch;
    i += 1;
  }
  return out;
}

export function unquoteIdent(raw) {
  const trimmed = String(raw || '').trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/""/g, '"');
  }
  return trimmed.toLowerCase();
}

export function splitQualifiedName(raw) {
  const cleaned = String(raw || '').trim().replace(/;$/, '');
  const parts = cleaned.split('.').map(unquoteIdent).filter(Boolean);
  if (parts.length >= 2) return { schema: parts[0], name: parts[1] };
  return { schema: 'public', name: parts[0] || '' };
}

export function splitTopLevelCommas(body) {
  const items = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (inSingle) {
      if (ch === "'" && body[i + 1] === "'") { i += 1; continue; }
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      const piece = body.slice(start, i).trim();
      if (piece) items.push(piece);
      start = i + 1;
    }
  }
  const tail = body.slice(start).trim();
  if (tail) items.push(tail);
  return items;
}

export function findMatchingParen(text, openIndex) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (inSingle) {
      if (ch === "'" && text[i + 1] === "'") { i += 1; continue; }
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Statements between semicolons, with their position. Quoted semicolons do not split. */
export function splitStatements(sql) {
  const statements = [];
  let start = 0;
  let quote = '';
  for (let i = 0; i <= sql.length; i += 1) {
    const ch = sql[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === "'" || ch === '"') quote = ch;
    if (i === sql.length || (ch === ';' && !quote)) {
      const text = sql.slice(start, i);
      if (text.trim()) statements.push({ text: text.trim(), at: start + text.search(/\S/) });
      start = i + 1;
    }
  }
  return statements;
}

const ROLLBACK_START = /^\s*--\s*(?:\+(?:goose|migrate)\s+down|migrate:down)\b/i;
const ROLLBACK_END = /^\s*--\s*(?:\+(?:goose|migrate)\s+up|migrate:up)\b|^--\s+\S+\.(?:sql|ddl|txt)\s*$/i;

/** Blanks the "down" half of a migration, which would undo the tables. Line numbers stay the same. */
export function withoutRollbacks(sql) {
  let inRollback = false;
  return String(sql || '').split('\n').map((line) => {
    if (ROLLBACK_START.test(line)) inRollback = true;
    else if (ROLLBACK_END.test(line)) inRollback = false;
    return inRollback ? '' : line;
  }).join('\n');
}

/** The reverse half of a Goose, sql-migrate or dbmate migration. */
export function rollbackSection(sql) {
  let down = false;
  return String(sql || '').split(/\r?\n/).filter((line) => {
    if (ROLLBACK_START.test(line)) down = true;
    else if (ROLLBACK_END.test(line)) down = false;
    else return down;
    return false;
  }).join('\n').trim();
}

/** `1.down.sql`, `rollback.sql` and Flyway's `U1__name.sql` undo a migration. */
export const isRollbackFile = (path) => /(?:^|[/._-])(?:down|undo|rollback|revert)\.sql$|(?:^|\/)U\d[\d._]*__[^/]*\.sql$/i.test(path);

/** `public.status` and `"status"` are the same type. Quoted names keep their capitals. */
export function typeName(raw) {
  const [, name, list] = String(raw || '').trim().match(/^([\s\S]*?)((?:\s*\[\d*\])*)$/);
  const parts = name.match(/"(?:[^"]|"")+"|[^."]+/g) || [];
  const [schema, last] = parts.length > 1 ? parts.slice(-2).map(unquoteIdent) : ['public', unquoteIdent(parts[0])];
  return (['public', 'pg_catalog'].includes(schema) ? last : `${schema}.${last}`) + list.replace(/\s|\d/g, '');
}

/** Finds a column in a CHECK rule. Text in quotes and function names do not count. */
export function columnPattern(name, flags = 'i') {
  const safe = name.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&');
  return new RegExp(`(?<![\\w$"])(?:"${safe}"|${safe})(?![\\w$"(])`, flags);
}

export const mentionsColumn = (expression, name) => columnPattern(name).test(expression.replace(/'(?:[^']|'')*'/g, "''"));
