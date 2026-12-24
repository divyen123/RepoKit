import { mentionsColumn, unquoteIdent } from './sqlText.js';

const NAME = '(?:"(?:[^"]|"")+"|[a-zA-Z_][\\w$]*)';
const VALUE = '(?:§\\d+§|-?\\d+(?:\\.\\d+)?)';
const CAST = /::\s*(?:"[^"]+"|[\w$]+)(?:\.(?:"[^"]+"|[\w$]+))?(?:\s+(?:varying|precision|with(?:out)?\s+time\s+zone))?(?:\s*\(\d+(?:\s*,\s*\d+)?\))?(?:\[\])*/gi;
const LENGTH = '(?:char_length|character_length|length)';
const MEASURED = `${LENGTH}\\s*\\(+\\s*(?:b?trim\\s*\\(+\\s*(?:both\\s+from\\s+)?)?${NAME}\\s*\\)+`;
const FLIP = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '=': '=' };

function splitTop(text, word) {
  const parts = [], pattern = new RegExp(`\\b${word}\\b`, 'gi');
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    const before = text.slice(0, match.index);
    if (before.split('(').length !== before.split(')').length) continue;
    parts.push(text.slice(from, match.index));
    from = match.index + word.length;
  }
  return [...parts, text.slice(from)].map((part) => part.trim());
}

function unwrap(text) {
  let clause = text.trim();
  while (clause.startsWith('(') && clause.endsWith(')')) {
    let depth = 0, end = -1;
    for (let i = 0; i < clause.length && end < 0; i++) {
      if (clause[i] === '(') depth++;
      else if (clause[i] === ')' && --depth === 0) end = i;
    }
    if (end !== clause.length - 1) break;
    clause = clause.slice(1, -1).trim();
  }
  return clause;
}

/**
 * Reads a CHECK rule into limits per column: allowed values, a number range, or a text length.
 * A part it cannot read comes back as `{ unread: text }`, so nothing is silently ignored.
 */
export function readCheck(expression) {
  const strings = [];
  let text = String(expression).replace(/^\s*CHECK\s*(?=\()/i, '').replace(/\s+(?:NOT\s+VALID|NO\s+INHERIT)\s*$/i, '')
    .replace(/E?'((?:[^']|'')*)'/g, (_, value) => `§${strings.push(value.replace(/''/g, "'")) - 1}§`)
    .replace(CAST, '');
  // PostgreSQL prints `(priority)` and `(5)` in brackets. A bracket after a word belongs to a function.
  const single = new RegExp(`(?<![\\w$"]\\s*)\\(\\s*(${NAME}|${VALUE})\\s*\\)`, 'g');
  for (let previous = ''; previous !== text;) { previous = text; text = text.replace(single, '$1'); }
  text = text.replace(new RegExp(`(${MEASURED}|${NAME})\\s+BETWEEN\\s+(${VALUE})\\s+AND\\s+(${VALUE})`, 'gi'), '$1 >= $2 AND $1 <= $3');

  const literal = (token) => (token.startsWith('§') ? strings[Number(token.slice(1, -1))] : Number(token));
  const list = (body) => (body.match(new RegExp(VALUE, 'g')) || []).map(literal);
  const unread = (clause) => [{ unread: clause.replace(/§(\d+)§/g, (_, i) => `'${strings[i].replace(/'/g, "''")}'`) }];
  const full = (clause, pattern) => clause.match(new RegExp(`^${pattern}$`, 'i'));

  function clauseRules(raw) {
    const clause = unwrap(raw);
    const all = splitTop(clause, 'AND');
    if (all.length > 1) return all.flatMap(clauseRules);
    const any = splitTop(clause, 'OR').filter((part) => !full(unwrap(part), `${NAME}\\s+IS\\s+NULL`));
    if (any.length > 1) {
      const options = any.flatMap(clauseRules);
      const same = options.length === any.length && options.every((o) => o.values && o.column === options[0].column);
      return same ? [{ column: options[0].column, values: options.flatMap((o) => o.values) }] : unread(clause);
    }
    if (any.length === 1 && any[0] !== clause) return clauseRules(any[0]);
    let match = full(clause, `(${NAME})\\s+IS\\s+NOT\\s+NULL`);
    if (match) return [{ column: unquoteIdent(match[1]), notNull: true }];
    match = full(clause, `(${NAME})\\s+IN\\s*\\(([^()]*)\\)`) || full(clause, `(${NAME})\\s*=\\s*ANY\\s*\\(+\\s*ARRAY\\s*\\[([^\\]]*)\\]\\s*\\)+`);
    if (match) return [{ column: unquoteIdent(match[1]), values: list(match[2]) }];
    match = full(clause, `(${NAME})\\s*=\\s*ANY\\s*\\(+\\s*(§\\d+§)\\s*\\)+`);
    if (match) return [{ column: unquoteIdent(match[1]), values: literal(match[2]).slice(1, -1).split(',').map((v) => v.trim().replace(/^"|"$/g, '')) }];
    match = full(clause, `(${NAME})\\s*<>\\s*(§\\d+§)`);
    if (match && literal(match[2]) === '') return [{ column: unquoteIdent(match[1]), minLength: 1 }];
    match = full(clause, `(${MEASURED}|${NAME})\\s*(<=|>=|<|>|=)\\s*(${VALUE})`);
    const flipped = !match && full(clause, `(${VALUE})\\s*(<=|>=|<|>|=)\\s*(${MEASURED}|${NAME})`);
    if (flipped) match = [clause, flipped[3], FLIP[flipped[2]], flipped[1]];
    if (!match) return unread(clause);
    const [, subject, operator, token] = match, value = literal(token);
    const measured = full(subject, `${LENGTH}\\s*\\(+\\s*(?:b?trim\\s*\\(+\\s*(?:both\\s+from\\s+)?)?(${NAME})\\s*\\)+`);
    if (!measured && operator === '=') return [{ column: unquoteIdent(subject), values: [value] }];
    if (value === '' || Number.isNaN(Number(value))) return unread(clause);
    const bound = { value: Number(value), exclusive: operator.length === 1 && operator !== '=' };
    if (!measured) return [{ column: unquoteIdent(subject), [operator[0] === '<' ? 'max' : 'min']: bound }];
    const column = unquoteIdent(measured[1]);
    const most = bound.value - (operator === '<' ? 1 : 0), least = bound.value + (operator === '>' ? 1 : 0);
    if (operator === '=') return [{ column, minLength: most, maxLength: most }];
    return [operator[0] === '<' ? { column, maxLength: most } : { column, minLength: least }];
  }
  return clauseRules(text);
}

export const tighter = (a, b, side) => {
  if (!a || !b) return a || b;
  if (a.value === b.value) return a.exclusive ? a : b;
  return (side === 'max' ? a.value < b.value : a.value > b.value) ? a : b;
};

/** Everything the database demands of one column, from its type, enum and CHECK rules. */
export function columnRules(column, table, enums = {}) {
  const rules = { values: null, min: null, max: null, minLength: 0, maxLength: Infinity, notNull: !column.nullable, unread: [] };
  const limitValues = (values) => { rules.values = rules.values ? rules.values.filter((v) => values.map(String).includes(String(v))) : values; };
  const type = column.type.replace(/^"|"$/g, '');
  if (enums[type]) limitValues(enums[type]);
  const sized = type.match(/^(?:varchar|character varying|char|character|bpchar)\s*(?:\((\d+)\))?$/i);
  if (sized?.[1]) rules.maxLength = Number(sized[1]);
  else if (/^char(?:acter)?$/i.test(type)) rules.maxLength = 1;
  for (const check of table.checks || []) {
    for (const rule of readCheck(check.expression)) {
      if (rule.unread && mentionsColumn(rule.unread, column.name)) rules.unread.push(rule.unread);
      if (rule.column !== column.name) continue;
      if (rule.values) limitValues(rule.values);
      if (rule.notNull) rules.notNull = true;
      if (rule.min) rules.min = tighter(rules.min, rule.min, 'min');
      if (rule.max) rules.max = tighter(rules.max, rule.max, 'max');
      if (rule.minLength !== undefined) rules.minLength = Math.max(rules.minLength, rule.minLength);
      if (rule.maxLength !== undefined) rules.maxLength = Math.min(rules.maxLength, rule.maxLength);
    }
  }
  return rules;
}
