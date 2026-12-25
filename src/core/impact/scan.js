import { shouldIgnorePath } from '../ignoreRules.js';
import { classifyFile, detectLanguage, isScriptLanguage } from '../repository/languages.js';
import { collectAliases, createResolver } from '../repository/resolution.js';
import { bindingNames, literal, nameOf, parseSource, readStaticConfig, readViteAliases, walk } from '../repository/sourceAnalysis.js';

// Reads each file once and splits it into units: top-level declarations, members of top-level
// objects, and single API routes. The trace can then follow one route or function instead of
// treating everything in a file as connected. Values from .env files are never kept.

export const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression',
  'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod']);
const TYPES = new Set(['TSTypeAliasDeclaration', 'TSInterfaceDeclaration']);
const VERBS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all']);
export const ROUTER = /^(?:app|router|server|fastify|instance|\w*router)$/i;
const NAVIGATION = /^(?:navigate|push|replace|redirect|permanentRedirect|goto|resolve|join|startsWith|endsWith|includes|test|match)$/;
/** Names of functions that send a request. An app's own ones often put a start such as `/api` before the path. */
const SENDS = /(?<!pre)fetch|request|axios|api|http|ajax|swr|query|json|client|^(?:get|post|put|patch|delete|call|send)/i;
const TABLE_CALLS = /^(?:from|table|into|join|leftJoin|innerJoin|rightJoin|fullJoin|update|insert|insertInto|selectFrom|updateTable|deleteFrom|knex|db|trx)$/;
export const SQL = /\b(?:select\s[\s\S]*\sfrom|insert\s+into|update\s+\S+\s+set|delete\s+from|(?:create|alter)\s+table)\s/i;
const QUERIES = /\b(?:select|insert|update|delete|create|alter|where)\b/i;
const KEEPS_TEXT = /^(?:join|map|filter|trim|concat|sql|raw|unsafe|ref|ident(?:ifier)?|escapeId)$/;
const BLOCKS = new Set(['BlockStatement', 'StaticBlock', 'SwitchStatement', 'ClassBody']);
const KEY_IN_TEXT = /\b[A-Z][A-Z\d]*(?:_[A-Z\d]+)+\b/g;
const TOKENS = /^[\w.$*]+(?:(?:\s*,\s*|\s+as\s+)[\w.$*]+)*$/i;
const PROMPT_NAME = /prompt(?:_?(?:text|template|message|body))?(?:_?v?\d+)?$/i;
const PROMPT_FIELD = /^(?:system|instructions?|systemInstructions?|(?:system|user)(?:Message|Template))$/;
const PROMPT_BUILDER = /^(?!(?:enhance|save|load|parse|validate|handle|send|run|use|open|close|show|set|delete|update|fetch|extract|normalize|clean|select|copy|store|log|score|is|has)(?:[A-Z_]|$))/;
const PROMPT_FILE = /(?:^|\/)prompts?\/.+\.(?:md|mdx|txt|hbs|j2|jinja)$|\.prompt(?:\.(?:md|txt))?$|\.prompty$/i;
const PROMPT_REFERENCE = /[\w.-]+\.(?:md|mdx|txt|hbs|j2|jinja|prompt|prompty)$/i;
const ENV_FILE = /(?:^|\/)\.env(?:\.[^/]+)?$/i;
const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=/;
const VITE_BUILTINS = new Set(['MODE', 'DEV', 'PROD', 'SSR', 'BASE_URL']);
const TEXT_LANGUAGES = new Set(['Python', 'Java', 'C++', 'Go', 'Rust', 'Ruby', 'PHP', 'SQL', 'Prisma', 'YAML', 'Shell', 'Markdown', 'HTML']);
const TEXT_FILES = /(?:^|\/)(?:Dockerfile[^/]*|Makefile|Procfile)$|\.(?:toml|tf|ini|conf|cfg|properties|env\.example|cs|kt|swift|ex|exs|scala)$/i;

export const normalizePrompt = (text) => text.replace(/\{\{[^}]*\}\}|\$\{[^}]*\}|<%[^%]*%>|\{\w*\}|:x/g, ' ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();

function createUnit(facts, name, line, extra = {}) {
  const unit = { path: facts.path, test: facts.test, name, line, parent: null, members: null, inner: null, kind: '', route: null, table: null,
    refs: new Map(), pairs: new Map(), props: new Map(), words: new Map(), env: new Map(), whole: new Map(), tables: new Map(), messages: new Map(),
    sql: [], pieces: null, calls: [], loads: [], provides: [], environment: false, ...extra };
  facts.units.push(unit);
  return unit;
}

function createFacts(path) {
  return { path, test: classifyFile(path) === 'Test', screen: false, units: [], names: new Map(), imports: new Map(),
    exports: new Map(), stars: [], tables: [], prompts: [], mounts: [] };
}

function note(map, name, line) {
  if (name && !(map.get(name) <= line)) map.set(name, line);
}

/** One key can be exposed under several names: `{ nodeEnv: env.NODE_ENV, secure: env.NODE_ENV === 'production' }`. */
export function noteEnv(unit, name, line, alias = '') {
  if (!name) return;
  const entry = unit.env.get(name) || { line, aliases: new Set() };
  if (alias) entry.aliases.add(alias);
  entry.line = Math.min(entry.line, line);
  unit.env.set(name, entry);
}

const lineOf = (node) => node.loc?.start.line || 1;
export const isMember = (node) => node?.type === 'MemberExpression' || node?.type === 'OptionalMemberExpression';
export const isCall = (node) => ['CallExpression', 'OptionalCallExpression', 'NewExpression'].includes(node?.type);

export function unwrap(node) {
  let value = node;
  while (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'AwaitExpression', 'ParenthesizedExpression'].includes(value?.type)) {
    value = value.expression || value.argument;
  }
  return value;
}

export function propertyName(node) {
  return node.computed ? literal(node.property) : nameOf(node.property);
}

/** The last name of `a.b.c`, so `this.config.port` and `config.port` read the same. */
export function lastName(node) {
  const value = unwrap(node);
  return value?.type === 'Identifier' ? value.name : isMember(value) ? propertyName(value) : null;
}

/** Text of a string, template or concatenation. Each inserted value becomes ":x". */
export function textOf(node) {
  if (node?.type === 'TemplateLiteral') return node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(':x');
  if (node?.type === 'BinaryExpression' && node.operator === '+') {
    const left = textOf(node.left), right = textOf(node.right);
    return left === null && right === null ? null : (left ?? ':x') + (right ?? ':x');
  }
  return literal(node);
}

/** What a value stands for. Of a function that only gives something back, that is what it gives back. */
function meaningOf(node) {
  const value = unwrap(node);
  if (!FUNCTIONS.has(value?.type)) return value;
  const [only, more] = value.body.type === 'BlockStatement' ? value.body.body : [{ type: 'ReturnStatement', argument: value.body }];
  return only?.type === 'ReturnStatement' && !more ? unwrap(only.argument) : null;
}

/** `columns`, `this.columns` or `COLUMNS.list`. */
function pathName(node) {
  if (node?.type === 'Identifier') return node.name;
  if (!isMember(node)) return null;
  const owner = node.object.type === 'ThisExpression' ? 'this' : nameOf(node.object), key = node.property.type === 'PrivateName' ? nameOf(node.property.id) : propertyName(node);
  return owner && key ? `${owner}.${key}` : null;
}

/**
 * The texts and lists that a file gives a name, such as the columns that several queries share. Each comes with
 * what it gets later: `where.push('status = $1')` or `sql += ' LIMIT 10'`.
 */
function namedTexts(program) {
  const blocks = [program], around = new Map(), named = new Map(), starts = new Map(), found = [], later = [];
  walk(program, (node) => {
    if (BLOCKS.has(node.type)) blocks.push(node);
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') {
      const { name } = node.id, value = unwrap(node.init);
      found.push([name, node, value]);
      if (value?.type === 'ObjectExpression') for (const p of value.properties) if (p.type === 'ObjectProperty' && nameOf(p.key)) found.push([`${name}.${nameOf(p.key)}`, node, p.value]);
    } else if (node.type === 'FunctionDeclaration' && node.id) found.push([node.id.name, node, node]);
    else if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
      for (const p of node.body.body) {
        const key = p.value && !FUNCTIONS.has(p.type) && nameOf(p.key.type === 'PrivateName' ? p.key.id : p.key);
        if (key) found.push([`this.${key}`, p, p.value], ...(p.static && node.id ? [[`${node.id.name}.${key}`, node, p.value]] : []));
      }
    } else if (node.type === 'AssignmentExpression' && (node.operator === '=' || node.operator === '+=')) later.push([pathName(node.left), node, [node.right], node.operator === '+=']);
    else if (node.type === 'CallExpression' && isMember(node.callee) && propertyName(node.callee) === 'push') later.push([pathName(node.callee.object), node, node.arguments, true]);
  });

  // Each block knows the one around it, so the block of any place in the file is found fast.
  const open = [];
  for (const block of blocks.sort((x, y) => x.start - y.start || y.end - x.end)) {
    while (open.length && open.at(-1).end <= block.start) open.pop();
    around.set(block, open.at(-1) || null);
    open.push(block);
  }
  function blockAt(node) {
    let low = 0, high = blocks.length;
    while (low < high) { const middle = (low + high) >> 1; if (blocks[middle].start <= node.start) low = middle + 1; else high = middle; }
    let block = blocks[low - 1];
    while (block && block.end < node.end) block = around.get(block);
    return block || program;
  }
  /** What a name stands for at a place in the file. */
  function find(name, node) {
    for (let block = blockAt(node); block; block = around.get(block)) if (named.get(block)?.has(name)) return named.get(block).get(name);
    return null;
  }
  for (const [name, node, value] of found) {
    const block = blockAt(node), names = named.get(block) || new Map(), entry = { values: value ? [value] : [], added: [], pieces: null };
    if (!names.has(name)) named.set(block, names.set(name, entry));
    if (value) starts.set(value, names.get(name));
  }
  for (const [name, node, values, isAdded] of later.sort((x, y) => x[1].start - y[1].start)) {
    const entry = name && find(name, node);
    if (!entry) continue;
    entry.values.push(...values);
    if (isAdded) entry.added.push(...values);
    else starts.set(unwrap(values[0]), entry);
  }
  return { find, addedTo: (node) => starts.get(node)?.added || [] };
}

/**
 * A text in pieces, each with the line it is written on. Names that the file gives a text are filled in. A piece
 * with a `name` is left open, because another file can hold that text. `room` limits the work for one text.
 */
function piecesOf(node, texts, room = { left: 1000 }) {
  const value = meaningOf(node), line = value ? lineOf(value) : 1, open = [{ text: ':x', line }];
  const all = (nodes, between) => nodes.flatMap((item, i) => [...(i && between ? [{ text: between, line: lineOf(item) }] : []), ...piecesOf(item, texts, room)]);
  if (!value || --room.left < 0) return open;
  if (literal(value) !== null) return [{ text: literal(value), line }];
  if (value.type === 'TemplateLiteral') return value.quasis.flatMap((part, i) => [{ text: part.value.cooked ?? part.value.raw, line: lineOf(part) }, ...(value.expressions[i] ? piecesOf(value.expressions[i], texts, room) : [])]);
  if (value.type === 'TaggedTemplateExpression') return piecesOf(value.quasi, texts, room);
  if (value.type === 'BinaryExpression' && value.operator === '+') return all([value.left, value.right], '');
  if (value.type === 'ConditionalExpression') return all([value.consequent, value.alternate], ' ');
  if (value.type === 'LogicalExpression') return all(value.operator === '&&' ? [value.right] : [value.left, value.right], ' ');
  if (value.type === 'ArrayExpression') return all(value.elements.filter(Boolean), ', ');
  if (value.type === 'SpreadElement') return piecesOf(value.argument, texts, room);
  const name = pathName(value);
  if (name) {
    const known = texts.find(name, value);
    if (!known) return [{ ...open[0], name }];
    if (!known.pieces) {
      const own = { left: 1000 };
      known.pieces = open; // For a text that is added to itself.
      known.pieces = known.values.flatMap((item, i) => [...(i ? [{ text: ' ', line: lineOf(item) }] : []), ...piecesOf(item, texts, own)]);
    }
    room.left -= known.pieces.length;
    return known.pieces;
  }
  if (!isCall(value)) return open;
  const callee = lastName(value.callee);
  // `COLUMNS.map((c) => `o.${c}`).join(', ')`, `sql(columns)` and `sql.raw(text)` put what they are given into the text.
  if (isMember(value.callee) && KEEPS_TEXT.test(callee)) return all([value.callee.object, ...value.arguments], ' ');
  if (value.callee.type !== 'Identifier') return open;
  return KEEPS_TEXT.test(callee) ? all(value.arguments, ' ') : piecesOf(value.callee, texts, room);
}

export function cleanPath(text) {
  if (typeof text !== 'string') return null;
  const path = text.replace(/^https?:\/\/[^/]+/i, '').replace(/^(?::x)+(?=\/)/, '').replace(/[?#].*$/s, '').replace(/(.)\/+$/, '$1');
  return /^\/[\w:@.~-]/.test(path) && !/\s/.test(path) && path.length < 300 ? path : null;
}

function handlerLike(node) {
  return FUNCTIONS.has(node?.type) || ['Identifier', 'MemberExpression', 'CallExpression', 'ArrayExpression'].includes(node?.type);
}

/** `app.get('/x', handler)`, `router.route('/x').get(handler)` and `app.route({ method, url, handler })`. */
export function routeOf(node) {
  if (!isCall(node) || !isMember(node.callee)) return null;
  const verb = propertyName(node.callee), args = node.arguments;
  if (verb === 'route' && ROUTER.test(lastName(node.callee.object) || '') && args[0]?.type === 'ObjectExpression') {
    const method = literal(objectValue(args[0], 'method')), path = literal(objectValue(args[0], 'url') || objectValue(args[0], 'path'));
    return method && path?.startsWith('/') ? { method: method.toUpperCase(), path } : null;
  }
  if (!VERBS.has(verb) || !args.length || !handlerLike(args.at(-1))) return null;
  let chain = node.callee.object;
  while (isCall(chain) && isMember(chain.callee) && propertyName(chain.callee) !== 'route') chain = chain.callee.object;
  if (isCall(chain) && isMember(chain.callee)) {
    const path = literal(chain.arguments[0]);
    return path?.startsWith('/') && ROUTER.test(lastName(chain.callee.object) || '') ? { method: verb.toUpperCase(), path } : null;
  }
  const path = literal(args[0]);
  return args.length > 1 && path?.startsWith('/') && ROUTER.test(lastName(node.callee.object) || '')
    ? { method: verb.toUpperCase(), path } : null;
}

export function objectValue(object, key) {
  return object.properties.find((p) => p.type === 'ObjectProperty' && !p.computed && nameOf(p.key) === key)?.value;
}

/** The method of a request such as `axios.post(path)` or `fetch(path, { method })`, or null if it is not written there. */
export function requestMethod(node) {
  const name = lastName(node.callee) || '', options = node.arguments.slice(1);
  const method = VERBS.has(name) && name !== 'all' ? name.toUpperCase() : 'GET';
  if (method !== 'GET' || name === 'get' || !options.length) return method;
  const objects = options.filter((o) => o.type === 'ObjectExpression');
  const declared = objects.map((o) => objectValue(o, 'method')).find(Boolean);
  const open = objects.length !== options.length || objects.some((o) => o.properties.some((p) => p.type === 'SpreadElement'));
  return declared ? literal(declared)?.toUpperCase() ?? null : open ? null : 'GET';
}

/** File-based API routes: Next.js `app` and `pages/api`, and SvelteKit `+server`. */
function fileRoute(path) {
  const match = path.match(/(?:^|\/)app\/(.*\/)?route\.[jt]sx?$/) || path.match(/(?:^|\/)routes\/(.*\/)?\+server\.[jt]s$/)
    || path.match(/(?:^|\/)pages\/(api\/.*?)(?:\/index)?\.[jt]sx?$/);
  if (!match) return null;
  const segments = (match[1] || '').split('/').filter((s) => s && !/^\(.*\)$/.test(s));
  return '/' + segments.map((s) => s.replace(/^\[+(?:\.\.\.)?([^\]]+)\]+$/, (_, name) => (s.includes('...') ? '*' : ':') + name)).join('/');
}

function localNames(fn) {
  const names = new Set(fn.params.flatMap((p) => bindingNames(p.type === 'TSParameterProperty' ? p.parameter : p)));
  const pending = [fn.body];
  while (pending.length) {
    const node = pending.pop();
    if (!node?.type) continue;
    if (node.id?.name && (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration')) names.add(node.id.name);
    if (FUNCTIONS.has(node.type)) continue;
    if (node.type === 'VariableDeclarator') for (const name of bindingNames(node.id)) names.add(name);
    if (node.type === 'CatchClause') for (const name of bindingNames(node.param)) names.add(name);
    for (const child of children(node)) pending.push(child);
  }
  return names;
}

function children(node) {
  const found = [];
  for (const [key, value] of Object.entries(node)) {
    if (['loc', 'extra', 'errors', 'tokens'].includes(key) || key.endsWith('omments')) continue;
    if (Array.isArray(value)) { for (const item of value) if (item?.type) found.push(item); }
    else if (value?.type) found.push(value);
  }
  return found;
}

function isEnv(node, names) {
  const value = unwrap(node);
  if (value?.type === 'Identifier') return names.has(value.name);
  return isMember(value) && propertyName(value) === 'env'
    && (value.object.type === 'MetaProperty' || ['process', 'Bun'].includes(nameOf(value.object)));
}

/** Names bound to the environment: `env = process.env`, `const parsed = schema.parse(env)`. */
function envNames(program) {
  const names = new Set(), candidates = [];
  walk(program, (node) => {
    if (node.type === 'AssignmentPattern' && node.left.type === 'Identifier') candidates.push([node.left.name, node.right]);
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init) candidates.push([node.id.name, unwrap(node.init)]);
  });
  const passesEnv = (arg) => isEnv(arg, names) || (arg?.type === 'ObjectExpression'
    && arg.properties.some((p) => p.type === 'ObjectProperty' && isEnv(p.value, names)));
  // One name can be built from another, in any order, so repeat until nothing is added.
  for (let size = -1; size !== names.size;) {
    size = names.size;
    for (const [name, value] of candidates) {
      if (isEnv(value, names) || (isCall(value) && value.arguments.some(passesEnv))) names.add(name);
    }
  }
  return names;
}

function drizzleColumn(node) {
  let value = node;
  while (isCall(value) && isMember(value.callee) && isCall(value.callee.object)) value = value.callee.object;
  return isCall(value) ? literal(value.arguments[0]) : null;
}

/** `pgTable('users', { … })`, `schema.table('users', { … })` and custom creators such as `createTable`. */
function drizzleTable(init) {
  if (!isCall(init) || !/table$/i.test(lastName(init.callee) || '')) return null;
  const table = literal(init.arguments[0]);
  let columns = init.arguments[1];
  if (columns?.type === 'ArrowFunctionExpression') columns = unwrap(columns.body);
  if (!table || columns?.type !== 'ObjectExpression') return null;
  return { table, object: columns, columns: columns.properties.filter((p) => p.type === 'ObjectProperty' && nameOf(p.key))
    .map((p) => ({ prop: nameOf(p.key), name: drizzleColumn(p.value) || nameOf(p.key), line: lineOf(p) })) };
}

function wordCount(text) {
  return (text.match(/\p{L}{2,}/gu) || []).length;
}

function longText(node) {
  const value = unwrap(node);
  if (isCall(value) && isMember(value.callee) && propertyName(value.callee) === 'join' && value.callee.object.type === 'ArrayExpression') {
    return value.callee.object.elements.map((item) => textOf(item) ?? ':x').join(literal(value.arguments[0]) ?? ',');
  }
  return textOf(value);
}

export function scanScript(content, path, resolve = () => null, parsePath = path) {
  const facts = createFacts(path);
  const { program } = parseSource(content, parsePath);
  const environment = envNames(program);
  const done = new Set();
  const root = createUnit(facts, '', 1), texts = namedTexts(program), hasQueries = QUERIES.test(content);
  const target = (source) => (source === null ? null : resolve(source.replace(/\?\w+$/, '')));

  function addPrompt(unit, name, node, minimum = 6) {
    const text = longText(node);
    if (facts.test || text === null || wordCount(text) < minimum || /placeholder|label|hint/i.test(unit.name + name)) return;
    facts.prompts.push({ name, line: lineOf(node), unit, text: normalizePrompt(text) });
  }

  /** Notes a query, also one that is put together from several texts, and says whether it is one. */
  function readSql(node, unit) {
    const text = literal(node), more = hasQueries ? texts.addedTo(node) : [];
    if (!hasQueries || (text !== null && !more.length && !QUERIES.test(text))) return false;
    const line = lineOf(node), pieces = [...piecesOf(node, texts), ...more.flatMap((item) => [{ text: ' ', line }, ...piecesOf(item, texts)])];
    const isQuery = SQL.test(`${pieces.map((piece) => piece.text).join('')} `);
    // The start of a query can come from another file: `${SELECT_ORDERS} WHERE id = $1`.
    if (isQuery || pieces.some((piece) => facts.imports.has(piece.name?.split('.')[0]))) unit.sql.push({ pieces, line });
    return isQuery;
  }

  function readTexts(node, unit) {
    const text = textOf(node), line = lineOf(node), isQuery = text !== null && readSql(node, unit);
    if (!text?.trim()) return;
    const route = cleanPath(text);
    if (route) unit.calls.push({ path: route, method: null, line });
    if (!isQuery && text.length < 200 && TOKENS.test(text)) {
      for (const word of text.split(/[\s,.]+/)) note(unit.words, word, line);
    } else if (!isQuery) for (const key of text.match(KEY_IN_TEXT) || []) note(unit.messages, key, line);
    if (PROMPT_REFERENCE.test(text)) note(unit.words, text.split('/').at(-1), line);
  }

  /** A request such as `fetch(path, { method })` or `axios.post(path)`. It is open when more can come before the path. */
  function readRequest(node, unit) {
    const first = node.arguments[0], text = textOf(first), route = cleanPath(text), name = lastName(node.callee) || '';
    if (!route) return;
    done.add(first);
    if (!NAVIGATION.test(name)) unit.calls.push({ path: route, method: requestMethod(node), line: lineOf(node), isOpen: text.startsWith(':x') || (name !== 'fetch' && SENDS.test(name)) });
  }

  function readCall(node, unit) {
    const callee = node.callee, args = node.arguments, line = lineOf(node), name = lastName(callee);
    if (name === 'URL' && args[1] && /^\.{1,2}\//.test(literal(args[0]) || '')) unit.loads.push({ from: target(literal(args[0])), line });
    if (name === 'get' && isMember(callee) && lastName(callee.object) === 'env') noteEnv(unit, literal(args[0]), line);
    if (name === 'use' && args.length > 1 && literal(args[0])?.startsWith('/')) facts.mounts.push(...mounts(args.slice(1), literal(args[0])));
    if (name === 'route' && args.length === 2 && literal(args[0])?.startsWith('/')) facts.mounts.push(...mounts([args[1]], literal(args[0])));
    if (name === 'register' && args[1]?.type === 'ObjectExpression') {
      const prefix = literal(objectValue(args[1], 'prefix'));
      if (prefix) facts.mounts.push(...mounts([args[0]], prefix));
    }
    const text = literal(args[0]);
    if (text && TABLE_CALLS.test(name || '') && nameOf(callee.object) !== 'Array') note(unit.tables, text.split(/\s/)[0].split('.').at(-1), line);
    if (isMember(callee)) readWholeRows(node, unit, name, line);
    if (isMember(callee) && name === 'join') readSql(node, unit);
    if (args.length && !/^(?:use|route|register)$/.test(name || '')) readRequest(node, unit);
    else if (cleanPath(literal(args[0]))) done.add(args[0]);
  }

  function mounts(nodes, prefix) {
    return nodes.map((n) => (isCall(n) && nameOf(n.callee) === 'require' ? { prefix, from: target(literal(n.arguments[0])) }
      : { prefix, name: lastName(isCall(n) && isMember(n.callee) ? n.callee.object : n) })).filter((m) => m.from || m.name);
  }

  /** `select().from(users)`, `returning()` and `db.query.users.findMany()` read every column. */
  function readWholeRows(node, unit, name, line) {
    const { object } = node.callee;
    if (name === 'from' && isCall(object) && /^select(?:Distinct)?$/.test(lastName(object.callee) || '') && !object.arguments.length) {
      note(unit.whole, lastName(node.arguments[0]), line);
    }
    if (name === 'returning' && !node.arguments.length) {
      let chain = object;
      while (isCall(chain) && isMember(chain.callee) && !/^(?:insert|update|delete)$/.test(propertyName(chain.callee))) chain = chain.callee.object;
      if (isCall(chain)) note(unit.whole, lastName(chain.arguments[0]), line);
    }
    if (/^find(?:Many|First)$/.test(name || '') && isMember(object) && lastName(object.object) === 'query') note(unit.whole, propertyName(object), line);
  }

  function declareInside(statements, owner, scope) {
    owner.inner = new Map();
    for (const statement of statements) readStatement(statement, owner, owner.inner, scope);
  }

  function visit(start, startUnit, startScope = null) {
    const pending = [{ node: start, unit: startUnit, scope: startScope, alias: '' }];
    while (pending.length) {
      const { node, unit, scope, alias } = pending.pop();
      if (!node?.type || done.has(node)) continue;
      const line = lineOf(node);
      const next = (child, more = {}) => { if (child?.type) pending.push({ node: child, unit, scope, alias, ...more }); };
      const refer = (name) => {
        for (let s = scope; s; s = s.up) if (s.names.has(name)) { if (s.inner?.has(name)) note(unit.refs, name, line); return; }
        note(unit.refs, name, line);
      };

      if (FUNCTIONS.has(node.type)) {
        const names = localNames(node), body = node.body?.body;
        const inner = { names, inner: null, up: scope };
        if (node.key) { if (node.computed) next(node.key); else note(unit.props, nameOf(node.key), line); }
        for (const param of node.params) next(param, { scope: inner, alias: '' });
        for (const item of [node.returnType, ...(node.decorators || [])]) next(item);
        const registers = Array.isArray(body) && body.some((s) => s.type === 'ExpressionStatement' && routeOf(unwrap(s.expression)));
        if (registers && !unit.inner) {
          inner.inner = new Set(names);
          declareInside(body, unit, inner);
        } else next(node.body, { scope: inner, alias: '' });
        continue;
      }
      if (node.type === 'Identifier' || node.type === 'JSXIdentifier') { refer(node.name); continue; }
      if (node.type === 'StringLiteral' || node.type === 'TemplateLiteral' || (node.type === 'BinaryExpression' && node.operator === '+')) {
        readTexts(node, unit);
        for (const child of node.expressions || (node.type === 'BinaryExpression' ? [node.left, node.right] : [])) {
          if (textOf(child) === null) next(child);
          else for (const part of child.expressions || []) next(part);
        }
        continue;
      }
      if (isMember(node)) {
        const name = propertyName(node), owner = lastName(node.object);
        if (isEnv(node.object, environment) && name) {
          if (!(VITE_BUILTINS.has(name) && lastName(node.object) === 'env')) noteEnv(unit, name, line, alias);
          if (nameOf(unwrap(node.object))) refer(nameOf(unwrap(node.object)));
          continue;
        }
        note(unit.props, name, line);
        if (owner && name) note(unit.pairs, `${owner}.${name}`, line);
        next(node.object);
        if (node.computed && name === null) next(node.property);
        continue;
      }
      if (node.type === 'VariableDeclarator' && node.id.type === 'ObjectPattern' && node.init) {
        const keys = node.id.properties.filter((p) => p.type === 'ObjectProperty' && nameOf(p.key));
        const owner = lastName(node.init);
        for (const p of keys) {
          if (isEnv(node.init, environment)) noteEnv(unit, nameOf(p.key), lineOf(p));
          else if (owner) note(unit.pairs, `${owner}.${nameOf(p.key)}`, lineOf(p));
        }
      }
      if (node.type === 'ObjectProperty' || node.type === 'ClassProperty' || node.type === 'TSPropertySignature') {
        const key = node.computed ? literal(node.key) : nameOf(node.key);
        if (key) note(unit.props, key, line); else next(node.key);
        if (node.value && key && (PROMPT_NAME.test(key) || PROMPT_FIELD.test(key))) addPrompt(unit, key, node.value);
        next(node.value, { alias: key || alias });
        for (const item of [node.typeAnnotation, ...(node.decorators || [])]) next(item);
        continue;
      }
      if (node.type === 'ObjectExpression') {
        const role = literal(objectValue(node, 'role')), message = objectValue(node, 'content');
        if (message && (role === 'system' || role === 'developer')) addPrompt(unit, `${role} message`, message);
        const url = ['url', 'path', 'endpoint'].map((key) => objectValue(node, key)).find((value) => cleanPath(textOf(value)));
        const method = objectValue(node, 'method');
        if (url && method) { unit.calls.push({ path: cleanPath(textOf(url)), method: literal(method)?.toUpperCase() ?? null, line, isOpen: true }); done.add(url); }
      }
      if (node.type === 'JSXElement' || node.type === 'JSXFragment') facts.screen = true;
      if (node.type === 'JSXOpeningElement') {
        const { name } = node;
        if (name.type === 'JSXMemberExpression') {
          refer(name.object.name);
          if (name.property.name === 'Provider') unit.provides.push(name.object.name);
        } else if (/^[A-Z]/.test(name.name || '')) {
          refer(name.name);
          if (/Context$/.test(name.name)) unit.provides.push(name.name);
        }
        for (const attribute of node.attributes) next(attribute);
        continue;
      }
      if (node.type === 'JSXClosingElement') continue;
      if (node.type === 'JSXAttribute') {
        note(unit.props, node.name.name, line);
        if (node.name.name !== 'to') next(node.value);
        continue;
      }
      if (node.type === 'ImportExpression' || node.callee?.type === 'Import') {
        unit.loads.push({ from: target(literal(node.source || node.arguments[0])), line });
        continue;
      }
      if (isCall(node)) {
        const route = routeOf(node);
        if (route) {
          const handler = createUnit(facts, `${route.method} ${route.path}`, line, { route, parent: unit, kind: 'route' });
          next(node.callee.object);
          for (const arg of node.arguments) if (literal(arg) !== route.path) next(arg, { unit: handler });
          continue;
        }
        readCall(node, unit);
      }
      for (const child of children(node)) next(child);
    }
  }

  function readObject(object, unit, names, scope) {
    unit.members = new Map();
    for (const property of object.properties) {
      const key = property.type !== 'SpreadElement' && !property.computed ? nameOf(property.key) : null;
      if (!key) { visit(property, unit, scope); continue; }
      const member = createUnit(facts, unit.name, lineOf(property), { member: key, parent: unit });
      unit.members.set(key, member);
      visit(property, member, scope);
      note(unit.props, key, lineOf(property));
    }
  }

  function readValue(init, unit, names, scope) {
    const value = unwrap(init);
    const table = facts.test ? null : drizzleTable(value);
    if (table) {
      unit.table = table.table;
      facts.tables.push({ table: table.table, symbol: unit.name, unit, line: unit.line, columns: table.columns });
    }
    const wrapped = isCall(value) && !routeOf(value) ? table?.object || value.arguments.find((a) => a.type === 'ObjectExpression' && a.properties.length) : null;
    const object = value?.type === 'ObjectExpression' ? value : wrapped;
    if (!object) { visit(init, unit, scope); return; }
    if (wrapped) { done.add(wrapped); visit(init, unit, scope); done.delete(wrapped); }
    readObject(object, unit, names, scope);
  }

  function declare(name, node, names, owner, kind = '') {
    const unit = createUnit(facts, name, lineOf(node), { kind, parent: owner });
    if (name) names.set(name, unit);
    return unit;
  }

  /** The text that other files get when they import a name, if it has any. */
  function sharedPieces(node) {
    const pieces = piecesOf(node, texts);
    return pieces.some((piece) => piece.name || piece.text !== ':x') ? pieces : null;
  }

  function readDeclarator(node, owner, names, scope) {
    const init = unwrap(node.init);
    const source = isCall(init) && nameOf(init.callee) === 'require' ? literal(init.arguments[0]) : null;
    if (source !== null && !owner) {
      const from = target(source);
      if (node.id.type === 'Identifier') facts.imports.set(node.id.name, { from, name: '*' });
      for (const p of node.id.properties || []) if (nameOf(p.key)) facts.imports.set(bindingNames(p.value)[0], { from, name: nameOf(p.key) });
      return;
    }
    const [first, ...rest] = bindingNames(node.id);
    const unit = declare(first, node, names, owner, FUNCTIONS.has(init?.type) ? 'function' : '');
    for (const name of rest) names.set(name, unit);
    unit.environment = !owner && environment.has(first);
    if (!owner && node.id.type === 'Identifier') unit.pieces = sharedPieces(node.id);
    if (first && PROMPT_NAME.test(first)) addPrompt(unit, first, node.init);
    if (node.id.type !== 'Identifier') visit({ type: 'VariableDeclarator', id: node.id, init: node.init, loc: node.loc }, unit, scope);
    else {
      if (node.id.typeAnnotation) visit(node.id.typeAnnotation, unit, scope);
      if (node.init) readValue(node.init, unit, names, scope);
      promptFunction(first, init, unit);
    }
  }

  /** `buildTriagePrompt()` holds its prompt in the longest text it returns. */
  function promptFunction(name, fn, unit) {
    if (!name || !FUNCTIONS.has(fn?.type) || !PROMPT_NAME.test(name) || !PROMPT_BUILDER.test(name)) return;
    let longest = null;
    walk(fn.body, (node) => {
      if (!['TemplateLiteral', 'StringLiteral'].includes(node.type)) return;
      if (!longest || textOf(node).length > textOf(longest).length) longest = node;
    });
    if (longest) addPrompt(unit, name, longest, 8);
  }

  function readDeclaration(node, owner, names, scope, fallback = '') {
    if (node.type === 'VariableDeclaration') { for (const d of node.declarations) readDeclarator(d, owner, names, scope); return; }
    const unit = declare(node.id?.name || fallback, node, names, owner,
      TYPES.has(node.type) ? 'type' : node.type === 'FunctionDeclaration' ? 'function' : '');
    if (!owner && node.type === 'FunctionDeclaration') unit.pieces = sharedPieces(node);
    if (FUNCTIONS.has(node.type)) { visit(node, unit, scope); promptFunction(node.id?.name, node, unit); }
    else for (const child of children(node)) if (child !== node.id) visit(child, unit, scope);
  }

  /** `module.exports = …` and `exports.name = …`. */
  function readCommonExport(node) {
    const { left, right } = node;
    if (nameOf(left.object) === 'module' && propertyName(left) === 'exports') {
      facts.exports.set('default', { local: right.type === 'Identifier' ? right.name : 'default' });
      for (const p of right.properties || []) {
        const key = p.type !== 'SpreadElement' && nameOf(p.key);
        if (key) facts.exports.set(key, { local: p.value?.type === 'Identifier' ? p.value.name : 'default', member: key });
      }
      if (right.type !== 'Identifier') readValue(right, declare('default', node, facts.names, null, FUNCTIONS.has(right.type) ? 'function' : ''), facts.names, null);
      return true;
    }
    const name = nameOf(left.object) === 'exports' || (isMember(left.object) && propertyName(left.object) === 'exports') ? propertyName(left) : null;
    if (!name) return false;
    facts.exports.set(name, { local: right.type === 'Identifier' ? right.name : name });
    if (right.type !== 'Identifier') {
      const unit = declare(name, node, facts.names, null);
      unit.pieces = sharedPieces(right);
      readValue(right, unit, facts.names, null);
    }
    return true;
  }

  function readStatement(node, owner = null, names = facts.names, scope = null) {
    if (node.type === 'ImportDeclaration') {
      const from = target(literal(node.source));
      if (!node.specifiers.length) root.loads.push({ from, line: lineOf(node), effect: true });
      for (const s of node.specifiers) {
        facts.imports.set(s.local.name, { from, name: s.type === 'ImportNamespaceSpecifier' ? '*' : s.type === 'ImportDefaultSpecifier' ? 'default' : nameOf(s.imported) });
      }
    } else if (node.type === 'ExportAllDeclaration') facts.stars.push(target(literal(node.source)));
    else if (node.type === 'ExportNamedDeclaration') {
      const from = node.source ? target(literal(node.source)) : null;
      for (const s of node.specifiers) {
        const name = nameOf(s.exported);
        facts.exports.set(name, node.source ? { from, name: s.type === 'ExportNamespaceSpecifier' ? '*' : nameOf(s.local) } : { local: nameOf(s.local) });
      }
      if (!node.declaration) return;
      readDeclaration(node.declaration, owner, names, scope);
      for (const name of node.declaration.declarations?.flatMap((d) => bindingNames(d.id)) || [node.declaration.id?.name]) {
        if (name) facts.exports.set(name, { local: name });
      }
    } else if (node.type === 'ExportDefaultDeclaration') {
      const value = node.declaration, name = value.type === 'Identifier' ? value.name : value.id?.name || 'default';
      facts.exports.set('default', { local: name });
      if (value.type === 'Identifier') return;
      if (/Declaration$/.test(value.type)) readDeclaration(value, owner, names, scope, 'default');
      else readValue(value, declare('default', node, names, owner, FUNCTIONS.has(unwrap(value).type) ? 'function' : ''), names, scope);
    } else if (/^(?:Variable|Function|Class|TSTypeAlias|TSInterface|TSEnum)Declaration$/.test(node.type)) readDeclaration(node, owner, names, scope);
    else if (!(node.type === 'ExpressionStatement' && node.expression.type === 'AssignmentExpression' && isMember(node.expression.left)
      && !owner && readCommonExport(node.expression))) visit(node, owner || root, scope);
  }

  for (const statement of program.body) readStatement(statement);
  const filePath = fileRoute(path);
  if (filePath) {
    for (const [name, entry] of facts.exports) {
      const unit = facts.names.get(entry.local);
      const method = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(name) ? name : name === 'default' && /pages\/api\//.test(path) ? 'ALL' : null;
      if (unit && method) unit.route = { method, path: filePath };
    }
  }
  return facts;
}

/** Vue and Svelte files hold one component each, so the whole file is a single unit. */
function scanComponent(content, path, resolve) {
  let script = '', cursor = 0;
  for (const match of content.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const start = match.index + match[0].indexOf('>') + 1;
    script += content.slice(cursor, start).replace(/[^\n]/g, '') + match[1];
    cursor = start + match[1].length;
  }
  const scanned = scanScript(script, path, resolve, path + '.ts'), facts = createFacts(path);
  const unit = createUnit(facts, 'default', 1, { kind: 'function' });
  for (const part of scanned.units) {
    for (const key of ['refs', 'pairs', 'props', 'words', 'whole', 'tables', 'messages']) for (const [name, line] of part[key]) note(unit[key], name, line);
    for (const [name, { line, aliases }] of part.env) for (const alias of ['', ...aliases]) noteEnv(unit, name, line, alias);
    for (const key of ['sql', 'calls', 'loads']) unit[key].push(...part[key]);
  }
  content.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi, (block) => block.replace(/[^\n]/g, '')).split('\n')
    .forEach((text, index) => { for (const word of text.match(/[A-Za-z_$][\w$]*/g) || []) note(unit.props, word, index + 1); });
  for (const name of scanned.imports.keys()) note(unit.refs, name, unit.props.get(name) || 1);
  return Object.assign(facts, { screen: true, imports: scanned.imports, exports: new Map([['default', { local: 'default' }]]),
    names: new Map([['default', unit]]), prompts: scanned.prompts.map((p) => ({ ...p, unit })) });
}

/** Other languages have no import graph here, so only the words they contain are kept. */
function scanText(content, path) {
  const facts = createFacts(path), unit = createUnit(facts, 'default', 1, { kind: 'text' });
  const isEnvFile = ENV_FILE.test(path), isProse = /\.(?:md|mdx|html)$/i.test(path);
  content.split('\n').forEach((text, index) => {
    if (isEnvFile) { note(unit.words, text.match(ENV_LINE)?.[1], index + 1); return; }
    if (!isProse && /^\s*(?:#|\/\/|--|\*|\/\*)/.test(text)) return;
    for (const word of text.match(/[A-Za-z_][\w]*/g) || []) note(unit.words, word, index + 1);
  });
  facts.exports.set('default', { local: 'default' });
  facts.names.set('default', unit);
  facts.source = isEnvFile ? 'env' : isProse ? 'docs' : 'text';
  if (!facts.test && PROMPT_FILE.test(path) && wordCount(content) >= 6) {
    facts.prompts.push({ name: path.split('/').at(-1), line: 1, unit, file: true, text: normalizePrompt(content) });
  }
  return facts;
}

export function scanFiles(files, onProgress = () => {}) {
  const records = files.filter((f) => typeof f.content === 'string' && !shouldIgnorePath(f.path, []));
  const resolve = createResolver(records.map((f) => f.path), collectAliases(records, readStaticConfig, readViteAliases));
  const scanned = new Map();
  records.forEach(({ path, content }, index) => {
    const language = detectLanguage(path);
    const find = (source) => {
      const { kind, target } = resolve(path, source);
      return kind === 'internal' ? target : kind === 'external' ? `npm:${target}` : null;
    };
    try {
      if (isScriptLanguage(language)) scanned.set(path, scanScript(content, path, find));
      else if (language === 'Vue' || language === 'Svelte') scanned.set(path, scanComponent(content, path, find));
      else if (ENV_FILE.test(path) || PROMPT_FILE.test(path) || TEXT_LANGUAGES.has(language) || TEXT_FILES.test(path)) scanned.set(path, scanText(content, path));
    } catch { /* A file that cannot be parsed has no links. The coverage figure already counts it. */ }
    if (index % 25 === 0 || index === records.length - 1) onProgress(index + 1, records.length);
  });
  return scanned;
}
