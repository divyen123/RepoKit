// Reads SQL into the plain description of a query that Growth Lab counts rows with: which tables, which
// filters, which order and which limit. It understands what changes the number of rows and skips the rest.

// Values a program inserts into its SQL arrive as numbered slots between these marks.
export const SLOT = '\u0001';
// oxlint-disable no-control-regex -- the mark around a slot is a control character on purpose
const TOKEN = new RegExp([
  /\s+|--[^\n]*|\/\*[\s\S]*?\*\//, // spaces and comments
  /(?<text>\$(?<tag>[A-Za-z_]*)\$[\s\S]*?\$\k<tag>\$|[eE]'(?:[^'\\]|\\.|'')*'|'(?:[^']|'')*')/,
  /(?<name>"(?:[^"]|"")*"|`[^`]*`)/,
  /\u0001(?<slot>\d+)\u0001/,
  /(?<param>\$\d+(?::(?:raw|alias|name|json|csv|list|value)\b)?|\$(?:\w+|\([^()\s]+\)|\{[^{}\s]+\}|\[[^[\]\s]+\]|<[^<>\s]+>|\/[^/\s]+\/)|\?\d+|\?(?![|&])|(?<![:\w]):[A-Za-z_]\w*|@[A-Za-z_]\w*|%s|%\(\w+\)s)/,
  /(?<number>\d+(?:\.\d+)?)/,
  /(?<word>[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*)/,
  /(?<op><->|<=>|<#>|<\+>|->>|#>>|->|#>|\|\||::|<>|!=|<=|>=|@>|<@|\?\||\?&|!~\*|~\*|!~|@@|&&|[-+*/%=<>~!@#^&|(),.;[\]{}:?])/,
].map((part) => part.source).join('|'), 'gy');
// oxlint-enable no-control-regex

export function tokenize(sql) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  for (let at = 0; at < sql.length; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const match = TOKEN.exec(sql);
    if (!match) { TOKEN.lastIndex = at + 1; continue; }
    const { text, name, slot, param, number, word, op } = match.groups;
    if (word !== undefined) tokens.push({ type: 'word', value: word.toLowerCase(), raw: word, at });
    else if (name !== undefined) tokens.push({ type: 'name', value: name.slice(1, -1).replace(/""/g, '"'), at });
    else if (text !== undefined) tokens.push({ type: 'text', value: text.startsWith('$') ? text.replace(/^\$\w*\$|\$\w*\$$/g, '') : text.replace(/^[eE]?'|'$/g, '').replace(/''/g, "'"), at });
    else if (slot !== undefined) tokens.push({ type: 'slot', value: Number(slot), at });
    else if (param !== undefined) tokens.push({ type: 'param', value: param, at });
    else if (number !== undefined) tokens.push({ type: 'number', value: Number(number), at });
    else if (op !== undefined) tokens.push({ type: 'op', value: op, at });
  }
  return tokens;
}

/** One way of writing an expression, so `LOWER( email )` in a query matches an index on `lower(email)`. A value in it shows as `?`. */
export function writeTokens(tokens, columnAt = () => null) {
  const isDot = (token) => token?.type === 'op' && token.value === '.', isWordy = (token) => token && token.type !== 'op', kept = tokens.filter((token, i) => !(isDot(token) || isDot(tokens[i + 1])));
  const text = (token) => (token.type === 'slot' ? columnAt(token) || '?' : token.type === 'param' ? '?' : token.type === 'text' ? `'${token.value}'` : token.value);
  const joined = kept.map((token, i) => `${isWordy(token) && isWordy(kept[i - 1]) ? ' ' : ''}${text(token)}${token.type === 'op' && token.value === ',' ? ' ' : ''}`).join('');
  return joined.replace(/\((\w+)\)::(?:text|character varying)\b/g, '$1'); // pg_dump writes lower(email) as lower((email)::text)
}

export const newQuery = (action, more = {}) => ({ action, relations: [], filter: [], order: [], limit: null, offset: null,
  aggregate: null, group: null, distinct: false, subs: [], include: [], unsure: [], ...more });

const AGGREGATES = new Set(['count', 'sum', 'avg', 'min', 'max', 'array_agg', 'json_agg', 'jsonb_agg', 'string_agg', 'group_concat',
  'json_object_agg', 'jsonb_object_agg', 'json_group_array', 'bool_or', 'bool_and', 'every', 'total', 'stddev', 'variance']);
const NOT_A_NAME = new Set(['where', 'group', 'having', 'order', 'limit', 'offset', 'fetch', 'for', 'union', 'intersect', 'except', 'returning',
  'window', 'on', 'using', 'join', 'inner', 'left', 'right', 'full', 'cross', 'natural', 'set', 'values', 'when', 'then', 'else', 'end', 'and', 'or',
  'not', 'in', 'is', 'between', 'like', 'ilike', 'rlike', 'regexp', 'similar', 'asc', 'desc', 'nulls', 'select', 'from', 'with', 'do', 'collate',
  'outer', 'lateral', 'as', 'default', 'escape', 'tablesample', 'force', 'use', 'ignore', 'case', 'distinct', 'all', 'by', 'over', 'filter']);
const CONSTANTS = new Set(['null', 'true', 'false', 'current_date', 'current_time', 'current_timestamp', 'localtime', 'localtimestamp', 'interval', 'both', 'leading', 'trailing', 'array', 'excluded']);
/** Words of SQL that are names of columns just as often, such as `date`. */
const UNITS = new Set(['date', 'timestamp', 'timestamptz', 'time', 'year', 'month', 'day', 'hour', 'minute', 'second', 'epoch']);
const COMPARISONS = new Set(['=', '<>', '!=', '<', '>', '<=', '>=', '~', '~*', '!~', '!~*', '@>', '<@', '?', '?|', '?&', '@@', '&&']);
const FLIPPED = { '<': '>', '>': '<', '<=': '>=', '>=': '<=' };
/** How far apart two vectors or two places are. In MySQL, `<=>` is an `=` for values that can be missing. */
const DISTANCES = new Set(['<->', '<=>', '<#>', '<+>']);
/** What can follow a condition or a sort order, and what starts the next part of a query. */
const CLAUSES = ['where', 'group', 'having', 'window', 'union', 'intersect', 'except', 'order', 'limit', 'offset', 'fetch', 'returning'];
const FOLLOWERS = [...CLAUSES, 'and', 'or', 'for', 'on', 'join', 'inner', 'left', 'right', 'full', 'cross', 'natural', 'when', 'then', 'else', 'end', 'set', 'asc', 'desc', 'nulls'];
const JOINERS = new Set(['+', '-', '*', '/', '%', '||', '->', '->>', '#>', '#>>', '^', '&', '|', '#']);

const PIECES = { yearweek: 'week', year: 'year', quarter: 'quarter', month: 'month of the year', monthname: 'month of the year', week: 'week of the year', weekofyear: 'week of the year', weekday: 'weekday', dayofweek: 'weekday',
  dayname: 'weekday', dow: 'weekday', day: 'day of the month', dayofmonth: 'day of the month', dayofyear: 'day', hour: 'hour of the day' };
const PATTERNS = [['hour', /hh|%[hkl]/], ['day', /dd|%[dej]/], ['week', /iw|ww|%[uvw]/], ['month', /mm|mon|%[mb]/], ['year', /y/], ['weekday', /^(?:fm)?(?:day|dy|i?d)$/]];
/**
 * What an expression cuts a date into: `date_trunc('day', created_at)` makes one group per day, and `extract(hour from
 * created_at)` one per hour of the day. A CASE makes as few groups as it has branches.
 */
export function cutOf(expr) {
  const text = (expr || '').toLowerCase(), first = (pattern) => text.match(pattern)?.[1];
  const start = text === 'case' ? text : first(/(?:_trunc\(|time_bucket\()'[\d\s]*(year|quarter|month|week|day|hour)/);
  const piece = PIECES[first(/^(?:extract\(|date_part\('|datepart\()(?:iso)?([a-z]+?)(?: from|'|,)/) || first(/^([a-z]+)\(/)];
  const pattern = first(/^(?:to_char|date_format|strftime)\(.*'([^']*)'/), length = first(/^(?:substr|substring|left)\((?:\w+_at|\w+edat|\w*date\w*|\w*time\w*), (?:1, )?(\d+)\)$/);
  return start || piece || (pattern && PATTERNS.find(([, test]) => test.test(pattern))?.[0]) || (/::date$|^date\(|as date\)$/.test(text) ? 'day' : { 4: 'year', 7: 'month', 10: 'day', 13: 'hour' }[length]) || null;
}
const SEARCHES = { words: ['@@', 'match', 'text', 'search'], entries: ['@>', '<@', '&&', '?', '?|', '?&', 'has', 'hassome', 'hasevery', 'overlap', 'arraycontains', 'arraycontainedby', 'arrayoverlap', 'containedby', 'any'],
  places: ['near', 'nearsphere', 'geowithin', 'geointersects'] };
/** What a search looks for: text anywhere in a value, words, entries of a list, or places. Each kind takes an index of its own. */
export const searchKind = (how) => Object.keys(SEARCHES).find((kind) => SEARCHES[kind].includes(how)) || 'text';

/**
 * What a value written in the code says about a filter: `true` splits rows in two, 'open' is shared by many rows and
 * 'admin' by few. The value itself is not kept, because results never hold what a file says.
 */
export const isAdminWord = (text) => /^(?:(?:super|site|system|app)[ _-]?)?(?:admin|administrator|root|super_?user)$/i.test(text);
export const constantFilter = (text) => ({ marks: [markOf(text)], ...(text === 'true' ? { bool: true, yes: true } : text === 'false' ? { bool: true } : { fixed: true, ...(isAdminWord(text) ? { admin: true } : {}) }) });
/** A small number that stands for a value, to tell whether two places in the code name the same one. */
const markOf = (text) => [...(text === 'true' ? '1' : text === 'false' ? '0' : text)].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 65_521, 7);
/** One part of what a query groups by. */
export const groupPart = ({ key = null, column = null, expr }) => { const cut = cutOf(expr); return { key, column, ...(cut ? { cut } : {}) }; };

/** Functions that always give the same answer for the same row. An index can hold what they return, but not what depends on the time zone or on a value from outside. */
const STEADY = new Set(['lower', 'upper', 'trim', 'btrim', 'ltrim', 'rtrim', 'coalesce', 'ifnull', 'nullif', 'md5', 'substr', 'substring', 'left', 'right', 'reverse', 'replace', 'split_part', 'length', 'char_length', 'abs', 'round', 'floor', 'ceil', 'cast', 'to_tsvector', 'json_extract', 'json_unquote', 'jsonb_extract_path_text']);
export const canIndex = (expr) => !expr || (expr !== 'case' && !expr.includes('?') && !/\bat time zone\b/.test(expr) && [...expr.matchAll(/(\w+)\(/g)].every(([, name]) => STEADY.has(name.toLowerCase())));
/** `date(created_at) = '2025-05-01'` can also be written as a range of dates, which needs no function around the column. */
export const isDateRange = (expr) => /_trunc\(|::date$|^date\(|asdate\)$|^cast\(\w+ as date\)$|^(?:extract\(year |year\(|yearweek\()/.test(expr || '') || /^(?:to_char|date_format|strftime)\(.*'[^']*y[^']*'/i.test(expr || '');
/** Sorting by such a value means working it out for every row first. */
export const isWorkedOut = ({ expr, column }) => expr === 'case' || !column || Boolean(expr && (expr.includes('?') || /\b(?:random|rand)\(/.test(expr)));

/** `'%term%'` can match anywhere, so an ordinary index cannot help. `'term%'` can use one. */
export const likeKind = (pattern) => (!pattern || /^[%_]/.test(pattern) ? 'search' : /[%_]/.test(pattern) ? 'prefix' : 'eq');

/** `public.users` and `users` are the same table. */
export const tableId = (parts) => (parts.length > 1 && !['public', 'dbo', 'main'].includes(parts.at(-2)) ? `${parts.at(-2)}.${parts.at(-1)}` : parts.at(-1));

function createReader(sql, { slots = [], values = {}, tagged = false } = {}) {
  const tokens = tokenize(sql), marks = tokens.filter((token) => token.type === 'param' && /^(?:\?|%s)$/.test(token.value));
  let at = 0;
  const peek = (ahead = 0) => tokens[at + ahead];
  const isWord = (token, ...words) => token?.type === 'word' && words.includes(token.value);
  const isOp = (token, ...ops) => token?.type === 'op' && ops.includes(token.value);
  const takeWord = (...words) => (isWord(peek(), ...words) ? tokens[at++] : null);
  const takeOp = (...ops) => (isOp(peek(), ...ops) ? tokens[at++] : null);
  const nameIn = (token) => token.raw ?? token.value; // a name keeps its capitals

  /** Whether a condition or a sort order is complete before this token. */
  const ends = (token) => !token || isOpen(token) || isOp(token, ')', ',', ';', '&&') || isWord(token, ...FOLLOWERS);
  /** Steps over what this reader does not know, so that a limit further on still counts. */
  function skipUntil(isEnd) { while (at < tokens.length && !isEnd(peek())) { if (takeOp('(')) insideBrackets(); else at++; } }
  const toClause = () => skipUntil((token) => isOpen(token) || isOp(token, ')', ';') || isWord(token, ...CLAUSES) || (isWord(token, 'on') && isWord(peek(1), 'conflict', 'duplicate')));

  /** An inserted piece that the code around it does not explain, such as `${buildWhere(filters)}`. */
  const isOpen = (token) => token?.type === 'slot' && Boolean(slots[token.value]?.open);
  const openAt = tokens.filter(isOpen).map((token) => token.at);

  /** What the program put in the place of `$1`, `?`, `:name` or an inserted value. */
  function known(token) {
    if (token.type === 'slot') return slots[token.value] || {};
    const { numbered = [], before = [], after = [], names } = values, nth = marks.indexOf(token), left = marks.length - nth;
    if (nth < 0) { const name = token.value.match(/[\w.]+/)[0]; return (/^\d+$/.test(name) ? numbered[name - 1] : names?.get(name)) || {}; }
    // Such a piece may hold more of these marks, so only the values on this side of it can be counted.
    if (nth < before.length && !openAt.some((place) => place < token.at)) return before[nth] || {};
    return (left <= after.length && !openAt.some((place) => place > token.at) && after.at(-left)) || {};
  }

  /** Steps over such pieces. They could hold any part of the query, so the query is marked as not fully read. */
  function skipOpen(query) {
    if (!isOpen(peek())) return false;
    while (isOpen(peek())) at++;
    query.open = true;
    return true;
  }

  /** The tokens up to the bracket that closes the one just taken. */
  function insideBrackets() {
    const start = at;
    for (let depth = 1; at < tokens.length; at++) {
      if (isOp(peek(), '(')) depth++;
      else if (isOp(peek(), ')') && --depth === 0) return tokens.slice(start, at++);
    }
    return tokens.slice(start);
  }

  /** The first column named between some tokens, for `lower(email)` or `date(created_at)`. A name such as `day` only counts when there is no other. */
  const columnIn = (list) => firstColumn(list, false) || firstColumn(list, true);
  function firstColumn(list, withUnits) {
    for (let i = 0; i < list.length; i++) {
      const token = list[i], before = list[i - 1], after = list[i + 1];
      if (token.type === 'slot' && slots[token.value]?.column) return { key: slots[token.value].key ?? null, column: slots[token.value].column };
      if (token.type !== 'name' && token.type !== 'word') continue;
      if (isOp(before, '::') || isWord(before, 'as') || isOp(after, '(')) continue;
      if (token.type === 'word' && (NOT_A_NAME.has(token.value) || CONSTANTS.has(token.value) || (UNITS.has(token.value) && !isOp(after, '.') && (!withUnits || after?.type === 'text')))) continue;
      const names = [nameIn(token)];
      while (isOp(list[i + 1], '.') && list[i + 2]) { names.push(nameIn(list[i + 2])); i += 2; }
      return { key: names.length > 1 ? names.at(-2) : null, column: names.at(-1) };
    }
    return null;
  }

  const written = (list) => writeTokens(list, (token) => (slots[token.value]?.near ? null : slots[token.value]?.column));

  function operandTerm() {
    const token = peek();
    if (!token) return { value: true };
    if (takeOp('-', '+')) return operandTerm();
    if (takeOp('(')) {
      if (isWord(peek(), 'select', 'with', 'values')) { const select = statement(); takeOp(')'); return { select }; }
      const items = [];
      do { items.push(operand()); } while (takeOp(','));
      takeOp(')');
      return items.length > 1 ? { row: items } : items[0];
    }
    at++;
    if (token.type === 'text') return { value: true, text: token.value };
    if (token.type === 'number') return { value: true, number: token.value };
    if (token.type === 'param' || token.type === 'slot') {
      const found = known(token);
      if (token.type === 'slot' && isOp(peek(), '.') && peek(1)) { at += 2; return { key: found.key || found.table || null, column: nameIn(tokens[at - 1]) }; } // ${users}.id
      if (found.column) return { key: found.key ?? null, column: found.column, ...(found.near ? { near: found.near, expr: '?' } : {}) };
      return { value: true, ...found };
    }
    if (isWord(token, 'case')) {
      const start = at;
      for (let depth = 1; at < tokens.length && depth; at++) depth += isWord(peek(), 'case') ? 1 : isWord(peek(), 'end') ? -1 : 0;
      const column = columnIn(tokens.slice(start, at));
      return column ? { ...column, expr: 'case' } : { value: true };
    }
    if (isWord(token, 'array') && takeOp('[')) { while (at < tokens.length && !takeOp(']')) at++; return { value: true, size: null }; }
    if (token.type === 'op') return { value: true };
    if (isWord(token, 'interval') || (token.type === 'word' && UNITS.has(token.value) && peek()?.type === 'text')) { if (peek()?.type === 'text') at++; return { value: true }; }
    const names = [token];
    while (isOp(peek(), '.') && peek(1)) { names.push(peek(1)); at += 2; }
    if (takeOp('(')) {
      const inner = insideBrackets(), name = names.at(-1).value;
      const nested = inner.findIndex((t) => isWord(t, 'select'));
      if (nested >= 0 && (nested === 0 || isOp(inner[nested - 1], '('))) return { select: readTokens(inner.slice(nested)), call: name };
      if (isWord(peek(), 'filter') && isOp(peek(1), '(')) { at += 2; insideBrackets(); }
      if (takeWord('over')) { if (takeOp('(')) insideBrackets(); else at++; }
      if (name === 'match' && takeWord('against')) { // MySQL's full-text search
        if (takeOp('(')) insideBrackets();
        const searched = columnIn(inner);
        return { value: true, filter: searched && { ...searched, op: 'search', how: 'match' } };
      }
      const from = name === 'extract' ? inner.findIndex((t) => isWord(t, 'from')) + 1 : 0; // EXTRACT(dow FROM created_at)
      const column = columnIn(inner.slice(from)), size = inner.map((t) => (t.type === 'slot' || t.type === 'param' ? known(t).size : null)).find(Boolean);
      return column ? { ...column, expr: `${name}(${written(inner)})`, call: name } : { value: true, call: name, size };
    }
    if (names.length === 1 && token.type === 'word' && CONSTANTS.has(token.value)) return { value: true, constant: token.value };
    return { key: names.length > 1 ? nameIn(names.at(-2)) : null, column: nameIn(names.at(-1)) };
  }

  function operand() {
    const start = at;
    let left = operandTerm(), changed = false, near = left.near || null;
    for (;;) {
      if (takeOp('::')) {
        at++;
        while (isWord(peek(), 'with', 'without', 'time', 'zone', 'varying', 'precision')) at++;
        if (takeOp('(')) insideBrackets();
        while (isOp(peek(), '[') && isOp(peek(1), ']')) at += 2;
        if (left.column) changed = true;
      } else if (isOp(peek(), '[')) { while (at < tokens.length && !takeOp(']')) at++; changed = Boolean(left.column); }
      else if (isWord(peek(), 'collate')) at += 2;
      else if (isWord(peek(), 'at') && isWord(peek(1), 'time')) { at += 3; operandTerm(); changed = Boolean(left.column); }
      else if (peek()?.type === 'op' && DISTANCES.has(peek().value)) { // embedding <=> $1
        const op = tokens[at++].value, right = operandTerm();
        left = left.column ? left : right;
        changed = Boolean(left.column);
        near = op;
      } else if (peek()?.type === 'op' && JOINERS.has(peek().value)) {
        near = null;
        at++;
        const right = operandTerm();
        // '%' || $1 || '%' starts with a wildcard, whatever $1 is.
        const text = left.text !== undefined ? left.text + (right.text ?? '') : undefined;
        if (left.column || right.column) { left = left.column ? left : right; changed = true; }
        else left = { value: true, ...(text === undefined ? {} : { text }) };
      } else break;
    }
    return changed && left.column ? { key: left.key, column: left.column, expr: written(tokens.slice(start, at)), ...(near ? { near } : {}) } : left;
  }

  const leaf = ({ key, column, expr }, op, more = {}) => ({ key, column, op, ...(expr ? { expr } : {}), ...more });

  function compare(left, op, right) {
    if (left.near) return leaf({ key: left.key, column: left.column }, 'other'); // embedding <=> $1 < 0.5
    if (!left.column && right.column) return compare(right, FLIPPED[op] || op, left);
    if (left.row?.[0]?.column) {
      return op === '=' ? { all: left.row.map((item, i) => compare(item, '=', right.row?.[i] || { value: true })) } : leaf(left.row[0], 'range', { whole: true });
    }
    if (left.select || right.select) {
      const query = right.select || left.select, side = left.select ? right : left;
      if (!side.column) return { sub: query };
      return op === '=' ? leaf(side, right.call === 'any' ? 'in' : 'eq', { query }) : leaf(side, 'range', { query });
    }
    if (!left.column) return null;
    if (op === '=' && ['any', 'some'].includes(left.call) && !right.column) return leaf({ key: left.key, column: left.column }, 'search', { how: 'any' }); // $1 = ANY(tags)
    if (op === '=' && right.column) return right.expr || left.expr ? leaf(left, 'expr') : leaf(left, 'eq', { to: { key: right.key, column: right.column } });
    if (op === '=' && ['any', 'some'].includes(right.call)) return leaf(left, 'in', { size: right.size || null });
    const said = ['true', 'false'].includes(right.constant) ? right.constant : right.text ?? right.number;
    if (op === '=') return leaf(left, 'eq', said === undefined ? {} : constantFilter(String(said)));
    if (op === '<>' || op === '!=') return leaf(left, 'other', said === undefined || right.column ? {} : { marks: constantFilter(String(said)).marks, differs: true });
    if (['<', '>', '<=', '>='].includes(op)) return right.column ? leaf(left, 'other') : leaf(left, 'range', { side: op[0] });
    if (['~', '~*', '@@', '@>', '<@', '?', '?|', '?&', '&&'].includes(op)) return leaf(left, 'search', { how: op });
    return leaf(left, 'other');
  }

  function predicate() {
    const start = at, wasOpen = isOpen(peek()), node = comparison(), isAlone = at === start + 1;
    skipUntil(ends);
    // `WHERE ${filter}` is a filter that cannot be read. In sql`${id} = 1` the piece is a value, elsewhere a column.
    return node || (wasOpen && (!tagged || isAlone) ? { op: 'unsure' } : null);
  }
  function comparison() {
    if (takeWord('exists')) {
      takeOp('(');
      const query = statement();
      takeOp(')');
      return { exists: query };
    }
    const left = operand();
    const not = Boolean(isWord(peek(), 'not') && isWord(peek(1), 'in', 'like', 'ilike', 'between', 'similar', 'regexp', 'rlike', 'glob', 'match') && takeWord('not'));
    const finish = (node) => (not ? { not: node } : node);
    if (takeWord('in')) {
      if (peek()?.type === 'param' || peek()?.type === 'slot') return finish(leaf(left, 'in', { size: known(tokens[at++]).size || null }));
      takeOp('(');
      if (isWord(peek(), 'select', 'with')) {
        const query = statement();
        takeOp(')');
        return finish(left.column ? leaf(left, 'in', { query }) : { sub: query });
      }
      const inner = insideBrackets(), values = inner.filter((t) => ['param', 'slot', 'text', 'number'].includes(t.type));
      const size = values.length === 1 && values[0].type !== 'text' && values[0].type !== 'number' ? known(values[0]).size || null : { fixed: Math.max(1, values.length) };
      const isFixed = values.length > 0 && values.every((t) => t.type === 'text'), isKnown = values.length > 0 && values.every((t) => t.type === 'text' || t.type === 'number');
      return left.column || left.row?.[0]?.column ? finish(leaf(left.column ? left : left.row[0], 'in', { size, ...(isFixed ? { fixed: true } : {}), ...(isKnown ? { marks: values.flatMap((t) => constantFilter(String(t.value)).marks) } : {}) })) : null;
    }
    if (takeWord('between')) { takeWord('symmetric'); operand(); takeWord('and'); operand(); return left.column ? finish(leaf(left, 'range', { both: true })) : null; }
    const like = takeWord('like', 'ilike', 'rlike', 'regexp', 'glob') || (isWord(peek(), 'similar') && ((at += 1), takeWord('to')));
    if (like) {
      const pattern = operand();
      if (takeWord('escape')) operand();
      // ILIKE ignores capitals, so even a pattern that starts with plain text skips an ordinary index.
      const op = like.value === 'like' ? likeKind(pattern.text) : 'search';
      return left.column ? finish(leaf(left, op, op === 'search' ? { how: like.value } : {})) : null;
    }
    if (takeWord('match')) { operand(); return left.column ? finish(leaf(left, 'search', { how: 'match' })) : null; } // SQLite: posts_fts MATCH ?
    if (takeWord('isnull')) return left.column ? leaf(left, 'null') : null;
    if (takeWord('notnull') || (isWord(peek(), 'not') && isWord(peek(1), 'null') && (at += 2))) return left.column ? leaf(left, 'notnull') : null;
    if (takeWord('is')) {
      const negated = Boolean(takeWord('not'));
      if (takeWord('distinct')) { takeWord('from'); operand(); return left.column ? leaf(left, negated ? 'eq' : 'other') : null; }
      const what = tokens[at++]?.value;
      if (!left.column) return null;
      return what === 'null' ? leaf(left, negated ? 'notnull' : 'null') : leaf(left, 'eq', constantFilter(String(what === 'true' && !negated)));
    }
    if (peek()?.type === 'op' && COMPARISONS.has(peek().value)) return compare(left, tokens[at++].value, operand());
    if (peek()?.type === 'param' && peek().value === '?' && left.column) { at++; operand(); return leaf(left, 'search', { how: '?' }); }
    if (left.filter) return left.filter;
    if (left.column && /^st_(?:dwithin|within|contains|covers|coveredby|intersects)$/.test(left.call)) return leaf({ key: left.key, column: left.column }, 'search', { how: 'near' }); // PostGIS
    const plainColumn = left.column ? { key: left.key, column: left.column } : left.row?.[0]?.column ? left.row[0] : null;
    if (!plainColumn) return null;
    if (left.near === '<=>' && ends(peek())) return leaf(plainColumn, 'eq');
    if (/^\w+%\?$/.test(left.expr)) return leaf(plainColumn, 'search', { how: '%' }); // title % $1 finds similar text
    return left.column && ends(peek()) ? leaf(left, 'eq', constantFilter('true')) : leaf(plainColumn, 'other');
  }

  function negation() {
    if (takeWord('not')) { const node = negation(); return node && { not: node }; }
    if (isOp(peek(), '(') && !isWord(peek(1), 'select', 'with', 'values')) {
      const start = at;
      at++;
      const node = condition(), closed = takeOp(')'), next = peek();
      const more = next?.type === 'op' && (COMPARISONS.has(next.value) || JOINERS.has(next.value) || DISTANCES.has(next.value) || next.value === '::') || isWord(next, 'in', 'is', 'not', 'between', 'like', 'ilike', 'overlaps', 'at');
      if (closed && !more) return node;
      at = start; // It was a value in brackets, such as (a + b) > 3.
    }
    return predicate();
  }
  function both() {
    const nodes = [negation()];
    while (takeWord('and') || (isOp(peek(), '&&') && ++at)) nodes.push(negation());
    return group('all', nodes);
  }
  function condition() {
    const nodes = [both()];
    while (takeWord('or')) nodes.push(both());
    // A branch that says nothing about a column lets every row through.
    return nodes.length > 1 && nodes.some((node) => !node) ? null : group('any', nodes);
  }
  function group(kind, nodes) {
    const found = nodes.filter(Boolean).flatMap((node) => node[kind] || [node]);
    return found.length > 1 ? { [kind]: found } : found[0] || null;
  }

  function relation(query, more = {}, isCall = true) {
    takeWord('lateral');
    takeWord('only');
    const entry = { key: null, table: null, ...more };
    if (takeOp('(')) {
      if (isWord(peek(), 'select', 'with', 'values')) { entry.query = statement(); takeOp(')'); }
      else { fromList(query); takeOp(')'); return; }
    } else {
      const token = tokens[at++];
      if (!token) return;
      const found = token.type === 'slot' ? slots[token.value] : null, names = [token.type === 'slot' ? found?.table || found?.text || null : token.value];
      while (isOp(peek(), '.') && peek(1)) { names.push(peek(1).value); at += 2; }
      if (isCall && takeOp('(')) { insideBrackets(); entry.call = names.at(-1); } // generate_series(…), unnest(…)
      else if (names.at(-1)) entry.table = tableId(names.filter(Boolean));
      entry.key = names.at(-1);
      if (takeOp('*')) { /* Older PostgreSQL writes `table *`. */ }
    }
    takeWord('as');
    if ((peek()?.type === 'word' && !NOT_A_NAME.has(peek().value)) || peek()?.type === 'name') {
      entry.key = tokens[at++].value;
      if (takeOp('(')) insideBrackets();
    }
    if (isWord(peek(), 'with') && isOp(peek(1), '(')) { at += 2; insideBrackets(); } // SQL Server: WITH (NOLOCK)
    if (isWord(peek(), 'tablesample', 'force', 'use', 'ignore')) { while (at < tokens.length && !takeOp('(')) at++; insideBrackets(); }
    entry.key ??= `t${query.relations.length}`;
    if (entry.table || entry.query) query.relations.push(entry);
  }

  function fromList(query) {
    relation(query);
    for (;;) {
      if (takeOp(',')) { relation(query); continue; }
      if (skipOpen(query)) { query.filter.push({ op: 'unsure' }); continue; }
      const start = at;
      takeWord('natural');
      const side = takeWord('left', 'right', 'full', 'inner', 'cross');
      takeWord('outer');
      if (!takeWord('join')) { at = start; return; }
      const known = query.relations.length;
      relation(query, ['left', 'full'].includes(side?.value) ? { left: true } : {});
      if (side?.value === 'right') for (const other of query.relations.slice(0, known)) other.left = true;
      if (takeWord('on')) { const node = condition(); if (node) query.filter.push(node); }
      else if (takeWord('using') && takeOp('(')) {
        const joined = query.relations.at(-1), first = query.relations[0];
        for (const token of insideBrackets()) {
          if (token.type === 'word' || token.type === 'name') query.filter.push({ key: joined.key, column: token.value, op: 'eq', to: { key: first.key, column: token.value } });
        }
      }
    }
  }

  function amount() {
    const token = tokens[at++], isLeast = isWord(token, 'least', 'min');
    if (token?.type === 'number') return { n: token.value };
    if (token?.type === 'param' || token?.type === 'slot') { const found = known(token); return { n: found.number ?? (/^\d+$/.test(found.text) ? Number(found.text) : null), asked: Boolean(found.asked) }; }
    if (isOp(token, '(') || (token?.type === 'word' && takeOp('('))) { // LIMIT LEAST($1, 100), LIMIT coalesce($1, 20), OFFSET ($1 - 1) * 20
      const inner = insideBrackets(), numbers = inner.filter((item) => item.type === 'number').map((item) => item.value);
      if (isLeast && numbers.length) return { n: Math.min(...numbers) };
      return { n: null, asked: inner.some((item) => ['param', 'slot'].includes(item.type) && known(item).asked) };
    }
    return null; // LIMIT ALL, LIMIT NULL
  }

  /** Reads the column list and returns where each of its items starts and ends. */
  function selectList(query) {
    const start = at, items = [[at]];
    for (let depth = 0; at < tokens.length; at++) {
      const token = peek();
      if (isOp(token, '(')) {
        if (isWord(peek(1), 'select')) { at++; query.subs.push({ query: statement(), per: 'row' }); continue; }
        depth++;
      } else if (isOp(token, ')')) { if (!depth) break; depth--; }
      else if (!depth && isWord(token, 'from', 'where', 'order', 'limit', 'union', 'intersect', 'except', 'group', 'into')) break;
      else if (!depth && isOp(token, ';')) break;
      else if (!depth && isOp(token, ',')) { items.at(-1).push(at); items.push([at + 1]); }
      else if (!depth && token.type === 'word' && AGGREGATES.has(token.value) && isOp(peek(1), '(')) {
        const name = token.value, from = at + 2;
        at += 2;
        const inner = insideBrackets();
        if (isWord(peek(), 'filter')) { at += 2; insideBrackets(); }
        if (!isWord(peek(), 'over')) query.aggregate ||= { fn: name, column: columnIn(inner)?.column || null, one: tokens.slice(start, from - 2).length === 0 };
        at--;
      }
    }
    if (query.aggregate) query.aggregate.one &&= isWord(peek(), 'from');
    items.at(-1).push(at);
    return items;
  }

  /** Reads one item of the column list again. `isWhole` is false for `deadline IS NULL AS open_end`. */
  function itemAt([from, to]) {
    const back = at;
    at = from;
    const found = operand(), isWhole = at >= to - 1 || isWord(peek(), 'as');
    at = back;
    return { ...found, isWhole };
  }
  /** `GROUP BY 1`, `GROUP BY day` and `ORDER BY total` can point at an item of the column list. */
  function pointedAt(by, items) {
    const name = by.key || by.expr ? null : by.column, isNamed = ([from, to]) => to - from > 1 && nameIn(tokens[to - 1]) === name && !isOp(tokens[to - 2], '.');
    const item = by.number ? items[by.number - 1] : name && items.find(isNamed);
    return item && itemAt(item);
  }
  function groupedBy(items) {
    const by = operand(), found = pointedAt(by, items);
    return found?.column ? found : by;
  }
  /** One thing to sort by. No index keeps the order of a value that is worked out from something else, such as `deadline IS NULL`. */
  function sortedBy(items) {
    const isChosen = isOpen(peek()), own = operand(), { isWhole = true, ...by } = pointedAt(own, items) || own, isPlain = isWhole && ends(peek());
    skipUntil(ends);
    if (isChosen && !by.column) return { key: null, column: null, chosen: true };
    if (/^(?:random|rand|newid|gen_random_uuid|uuid)$/.test(by.call) && !by.column) return { key: null, column: null, random: true };
    if (by.value && isPlain && !by.call) return null; // ORDER BY NULL
    if (!by.column || !isPlain) return { key: by.key ?? null, column: by.column ?? null, expr: 'case' };
    return { key: by.key, column: by.column, ...(by.near ? { near: by.near } : by.expr ? { expr: by.expr } : {}) };
  }

  function selectStatement(names) {
    const query = newQuery('read');
    let parts = null, top = null;
    if (takeWord('distinct')) { query.distinct = true; if (takeWord('on') && takeOp('(')) { parts = []; do parts.push(operand()); while (takeOp(',')); takeOp(')'); } }
    takeWord('all');
    if (isWord(peek(), 'top') && (isOp(peek(1), '(') || ['number', 'param', 'slot'].includes(peek(1)?.type))) { at++; const open = takeOp('('); top = amount(); if (open) takeOp(')'); } // SQL Server
    const items = selectList(query);
    query.limit = top;
    if (query.distinct) { parts ||= items.map(itemAt); if (parts.every((part) => part.column && part.column !== '*')) query.each = parts.map(groupPart); }
    if (takeWord('into')) at++;
    if (takeWord('from')) fromList(query);
    toClause();
    where(query);
    toClause();
    if (takeWord('group')) {
      takeWord('by');
      query.group = [];
      do query.group.push(groupPart(groupedBy(items))); while (takeOp(','));
      toClause();
    }
    if (takeWord('having')) { condition(); toClause(); }
    while (takeWord('window')) toClause();
    while (takeWord('union', 'intersect', 'except')) {
      takeWord('all', 'distinct');
      const open = takeOp('(');
      const other = statement();
      if (open) takeOp(')');
      if (other) { query.subs.push({ query: { ...other, order: [], limit: null, offset: null }, per: 'once' }); query.order = other.order; query.limit = other.limit; query.offset = other.offset; }
    }
    ending(query, items);
    for (const entry of query.relations) if (!entry.query && names.has(entry.table)) { entry.query = names.get(entry.table); entry.table = null; }
    return query;
  }

  function where(query) {
    if (skipOpen(query)) query.filter.push({ op: 'unsure' }); // UPDATE users SET … ${where}
    if (!takeWord('where')) return;
    const node = condition();
    if (node) query.filter.push(node);
    if (skipOpen(query)) query.filter.push({ op: 'unsure' });
  }

  function ending(query, items = []) {
    if (takeWord('order')) {
      takeWord('by');
      do {
        const by = sortedBy(items), way = takeWord('asc', 'desc');
        if (!way) skipOpen(query); // ORDER BY name ${direction}
        if (takeWord('nulls')) at++;
        if (by) query.order.push({ ...by, desc: way?.value === 'desc' });
      } while (takeOp(','));
    }
    for (;;) {
      toClause(); // FOR UPDATE can stand before LIMIT
      if (takeWord('limit')) {
        query.limit = amount();
        if (takeOp(',')) { query.offset = query.limit; query.limit = amount(); } // MySQL: LIMIT skip, take
      } else if (takeWord('offset')) { query.offset = amount(); takeWord('row', 'rows'); }
      else if (takeWord('fetch')) { at++; query.limit = peek()?.type === 'word' ? { n: 1 } : amount(); while (takeWord('row', 'rows', 'only', 'with', 'ties')); }
      else if (!skipOpen(query)) return;
    }
  }

  function statement(names = new Map()) {
    let open = 0;
    while (takeOp('(')) open++;
    if (takeWord('explain')) { while (takeWord('analyze', 'verbose')); if (takeOp('(')) insideBrackets(); }
    if (takeWord('with')) {
      takeWord('recursive');
      do {
        const name = tokens[at++]?.value;
        if (takeOp('(')) insideBrackets();
        takeWord('as'); takeWord('not'); takeWord('materialized');
        takeOp('(');
        const query = statement(names);
        takeOp(')');
        if (name && query) names.set(name, query);
      } while (takeOp(','));
    }
    let query = null;
    if (takeWord('select')) query = selectStatement(names);
    else if (takeWord('values')) { query = newQuery('read'); while (at < tokens.length && !isOp(peek(), ')')) { if (takeOp('(')) insideBrackets(); else at++; } }
    else if (takeWord('insert', 'replace')) {
      query = newQuery('insert');
      while (takeWord('or', 'ignore', 'into', 'replace', 'abort', 'rollback', 'fail', 'low_priority', 'delayed'));
      relation(query, {}, false);
      if (takeOp('(')) insideBrackets();
      if (isWord(peek(), 'select', 'with')) query.subs.push({ query: statement(names), per: 'once' });
      while (at < tokens.length && !isWord(peek(), 'on', 'returning') && !isOp(peek(), ')', ';')) { if (takeOp('(')) insideBrackets(); else at++; }
      if (isWord(peek(), 'on')) query.conflict = true;
    } else if (takeWord('update')) {
      query = newQuery('update');
      while (takeWord('or', 'ignore', 'only', 'rollback', 'abort', 'replace', 'fail'));
      relation(query);
      if (isWord(peek(), 'join', 'inner', 'left')) { at--; query.relations.pop(); fromList(query); }
      takeWord('set');
      for (; at < tokens.length && !isWord(peek(), 'from', 'where', 'returning', 'order', 'limit') && !isOp(peek(), ')', ';'); at++) {
        if (!takeOp('(')) continue;
        if (isWord(peek(), 'select')) { query.subs.push({ query: statement(names), per: 'row' }); takeOp(')'); } else insideBrackets();
        at--;
      }
      if (takeWord('from')) fromList(query);
      where(query);
      ending(query);
    } else if (takeWord('delete')) {
      query = newQuery('delete');
      takeWord('from');
      relation(query);
      if (takeWord('using')) fromList(query);
      where(query);
      ending(query);
    }
    if (query && names.size) for (const entry of query.relations) if (!entry.query && names.has(entry.table)) { entry.query = names.get(entry.table); entry.table = null; }
    while (open-- > 0) takeOp(')');
    return query;
  }

  /** Reads a bracketed part, such as the inside of ANY(…), with the same known values. */
  function readTokens(list) {
    const kept = [tokens.splice(0, tokens.length, ...list), at];
    at = 0;
    const query = statement();
    tokens.splice(0, tokens.length, ...kept[0]);
    at = kept[1];
    return query;
  }

  return { statement, condition, order: () => { const query = newQuery('read'); tokens.unshift({ type: 'word', value: 'order' }); ending(query); return query.order; },
    operand, more: () => { while (takeOp(';')); return at < tokens.length; }, skip: () => { while (at < tokens.length && !isOp(peek(), ';')) at++; } };
}

export const looksLikeSql = (text) => /^[\s(]*(?:--[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*(?:explain\s+(?:analyze\s+)?)?(?:select|insert\s+(?:or\s+\w+\s+)?into|replace\s+into|update|delete\s+from|with\s+(?:recursive\s+)?[\w"]+[\s\S]*?\bas\b)\b/i.test(text);

/** Every statement in some SQL. A statement that reads no table, such as BEGIN, is left out. */
export function readSql(sql, known) {
  const reader = createReader(sql, known), found = [];
  while (reader.more()) {
    const query = reader.statement();
    if (query?.relations.length) found.push(query);
    reader.skip();
  }
  return found;
}

/** One condition, such as the text inside whereRaw(…) or a tagged `sql` piece. */
export function readCondition(sql, known) {
  const reader = createReader(sql, known);
  return reader.condition();
}

/** `created_at desc, id`, or one column, from the text inside orderByRaw(…) or orderBy(…). */
export function readOrder(sql, known) {
  return createReader(`by ${sql}`, known).order();
}
