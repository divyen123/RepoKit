import { isDistinctive } from '../impact/names.js';
import { readQuery } from '../impact/targets.js';
import { buildTraceIndex, reachOf, WHOLE } from '../impact/trace.js';
import { classifyFile } from '../repository/languages.js';
import { splitStatements, stripSqlComments } from '../sqlText.js';

// Finds which code still asks for a table or column, also when the name is gone from the database.
// The impact map only knows the columns that exist, so it is handed one made-up SQL file that holds
// every table and column the migrations ever had. Runs in a worker. Nothing leaves the browser.

const TABLES_FILE = '~rehearsal/tables.sql';
const SAFE_NAME = /^[\w$ -]+$/;
const ORM_FILE = /\.(?:[cm]?[jt]sx?|prisma)$/i;
const OTHER_LANGUAGE = /\.(?:py|go|rb|php|java|kt|cs|rs|exs?|scala|swift)$/i;
const SQL_STRING = /("""|'''|["'`])(\s*(?:select|insert\s+into|update|delete\s+from|with)\s(?:(?!\1)[\s\S]){4,4000}?)\1/gi;
const READS_DATA = /^(?:with|select|insert|update|delete)\b/i;
/** A column list that is kept apart, and that queries in other files take in. */
const FOR_QUERY = / for a query$/;
const PRISMA_READ = /\.(?:find(?:Many|First|Unique)(?:OrThrow)?|create|update|upsert|delete)$/;
const PRISMA_CALL = /^(?:find(?:Many|First|Unique)(?:OrThrow)?|(?:create|update|delete)(?:Many)?|upsert|aggregate|groupBy|count)$/;

const idOf = ({ schema, name }) => (schema === 'public' ? name : `${schema}.${name}`);
const lineAt = (text, at) => text.slice(0, Math.max(0, at)).split('\n').length;

function tablesSql(names) {
  return names.filter((t) => SAFE_NAME.test(t.name) && SAFE_NAME.test(t.schema)).map((t) => {
    // The table's own name goes in as a column, which finds queries that name the table and none of its columns.
    const columns = [...new Set([...t.columns, t.name])].filter((c) => SAFE_NAME.test(c));
    // `createdAt` goes before `created_at`, or the index takes it for another spelling of the same column.
    columns.sort((a, b) => Number(a === a.toLowerCase()) - Number(b === b.toLowerCase()));
    return `CREATE TABLE "${t.schema}"."${t.name}" (${columns.map((c) => `"${c}" text`).join(', ')});`;
  }).join('\n');
}

const COLUMN_CALL = /\.(?:select|pluck|first|distinct|columns?|returning|eq|neq|gte?|lte?|i?like|is|in|contains|overlaps|filter|not|order(?:By)?|group(?:By)?|having|(?:where|andWhere|orWhere)\w*|onConflict|count|min|max|sum|avg)\(\s*\[?\s*((?:(['"`])(?:(?!\2)[^\\])*\2\s*,?\s*)*)/g;
const WRITE_CALL = /\.(?:insert|update|upsert|match|where)\(\s*\[?\s*\{([^}]*)\}/g;

/**
 * How a query builder chain such as `from('customers').select('id, name')` deals with a column: 'reads' it,
 * takes 'all' columns, or neither. `'full_name as name'` and `'name:full_name'` only give `name` as a new name.
 */
function chainUse(content, table, column) {
  const safe = column.replace(/\$/g, '\\$'), named = new RegExp(`(\\bas\\s+)?(?<![\\w$])${safe}(?![\\w$])(\\s*:(?!:))?`, 'gi');
  let all = false;
  for (const match of content.matchAll(new RegExp(`['"\`](?:\\w+\\.)?${table.replace(/\$/g, '\\$')}(?:\\s+(?:as\\s+)?\\w+)?['"\`]\\s*\\)`, 'gi'))) {
    const start = Math.max(...[';', '{', '}'].map((stop) => content.lastIndexOf(stop, match.index))), rest = content.slice(match.index + match[0].length);
    const end = rest.search(/;|\n\s*\n|\b(?:from|table|into|knex|db)\(\s*['"`]/), chain = content.slice(start + 1, match.index) + (end < 0 ? rest : rest.slice(0, end)).slice(0, 1500);
    const calls = [...chain.matchAll(COLUMN_CALL)];
    if (calls.some(([, texts]) => [...texts.matchAll(named)].some((m) => !m[1] && !m[2]))) return 'reads';
    if ([...chain.matchAll(WRITE_CALL)].some(([, keys]) => new RegExp(`(?:^|[,\\s])["']?${safe}["']?\\s*(?:[:,]|$)`).test(keys))) return 'reads';
    all ||= /\.(?:select|returning|first)\(\s*\)/.test(chain) || calls.some(([call, texts]) => /^\.select/.test(call) && /\*/.test(texts)) || !/\.select\(|\bselect\(/.test(chain);
  }
  return all ? 'all' : '';
}

/** The lines a function or component covers, up to the next one beside it. */
function textOf(index, unit) {
  const lines = (index.contents.get(unit.path) || '').split('\n');
  const next = index.scanned.get(unit.path).units.filter((u) => u.parent === unit.parent && u.line > unit.line).map((u) => u.line);
  return lines.slice(unit.line - 1, next.length ? Math.min(...next) - 1 : undefined).join('\n');
}

/** Prisma reaches a table through its model: `customer` for `model Customer { @@map("customers") }`. */
function prismaDelegates(files) {
  const delegates = new Map();
  for (const { path, content } of files) {
    if (!/\.prisma$/i.test(path)) continue;
    for (const [, model, body] of content.matchAll(/^[ \t]*model\s+(\w+)\s*\{([\s\S]*?)^[ \t]*\}/gm)) {
      const table = body.match(/@@map\("([^"]+)"\)/)?.[1] || model;
      delegates.set(table, [...(delegates.get(table) || []), model[0].toLowerCase() + model.slice(1)]);
    }
  }
  return delegates;
}

const readsField = (unit, fields) => [...unit.pairs].find(([pair]) => fields.some((field) => pair.endsWith(`.${field}`)));

/** Keeps the uses that would really break. An ORM only asks for the columns its own schema lists. */
function realUses(target, { table, column, content, declared, fields }) {
  const listed = declared.has(target), modelled = declared.size > 0;
  return target.uses.flatMap((use) => {
    const { unit, text } = use;
    if (unit.test || use.confidence === 'low' || (text.startsWith('mentions ') && /\.sql$/i.test(unit.path))) return [];
    // A CREATE TABLE kept in a string, such as an example, does not ask the database for anything.
    if (/ in SQL$/.test(text)) return use.stop ? [] : [use];
    if (FOR_QUERY.test(text)) return [use];
    if (text.startsWith('mentions ')) return [use];
    if (use.whole) {
      const viaOrm = unit.whole.size > 0 || [...unit.pairs.keys()].some((pair) => PRISMA_READ.test(pair));
      if (listed && viaOrm) return [{ ...use, whole: false, confidence: 'high', text: `reads whole rows of ${table.name}, and the code still lists ${column}` }];
      return !listed && fields.has(column) ? [] : [use];
    }
    if (/^uses \S+ from /.test(text)) {
      const how = chainUse(content(unit), table.name, column);
      if (how === 'reads') return [{ ...use, confidence: 'high', text: `asks for ${column} from ${table.name}` }];
      return how === 'all' && readsField(unit, target.fields) ? [use] : [];
    }
    if (!modelled || listed) return [use];
    // `uses customers.name`: a property the schema in the code no longer has.
    return /^uses \S+\.\S+$/.test(text) && !fields.has(column) ? [use] : [];
  });
}

/** The way from the query to a unit, one step per file. `own` marks the places that write the name themselves. */
function stepsTo(best, unit) {
  const steps = [];
  for (let current = unit; current; current = best.get(current).from) {
    const { line, text, local, from, level } = best.get(current);
    if (!local) steps.unshift({ path: current.path, line, text, own: from ? / and uses \S+$/.test(text) : level !== WHOLE });
  }
  return steps;
}

/** Screens that depend on a target, nearest first. A screen that only draws another affected screen is left out. */
function screensFor(index, target, name) {
  if (!target.uses.length) return [];
  const { best, kept } = reachOf(index, target), found = new Map(), distinctive = isDistinctive(name);
  const isScreen = (path) => Boolean(index.scanned.get(path)?.screen);
  const origin = (unit) => { let entry = best.get(unit); while (entry.from) entry = best.get(entry.from); return entry; };
  for (const [unit, entry] of best) {
    if (unit.test || !isScreen(unit.path)) continue;
    const rows = origin(unit).level === WHOLE;
    let field = null;
    if (entry.level === WHOLE) {
      // The part that loads the rows and the part that shows them can be two components in one file.
      if (entry.link !== 'api' || distinctive) continue;
      field = index.scanned.get(unit.path).units.map((u) => readsField(u, target.fields)).find(Boolean);
      if (!field) continue;
    } else {
      if (!kept.has(unit)) continue;
      if (rows) {
        field = readsField(unit, target.fields);
        if (!field && !distinctive && !/\.(?:vue|svelte)$/i.test(unit.path)) continue;
      }
    }
    const steps = stepsTo(best, unit), via = steps.slice(0, -1).some((s) => s.path !== unit.path && isScreen(s.path));
    if (via && !(distinctive && rows && field)) continue;
    if (field && steps.at(-1).line !== field[1]) steps.push({ path: unit.path, line: field[1], text: `uses ${field[0].split('.').at(-1)}`, own: true });
    const sure = distinctive || entry.confidence === 'high', known = found.get(unit.path);
    if (known && (known.use.sure !== sure ? known.use.sure : known.cost <= entry.cost)) continue;
    found.set(unit.path, { cost: entry.cost, use: { path: unit.path, screen: true, sure, line: steps.at(-1).line, steps } });
  }
  return [...found.values()].map(({ use }) => use);
}

/** Files that ask for a name themselves, whether or not a screen depends on them. */
function filesFor(index, uses, name) {
  const found = new Map();
  for (const { unit, line, text, confidence, whole } of uses) {
    if (whole || unit.path === TABLES_FILE) continue;
    const known = found.get(unit.path) || { path: unit.path, screen: Boolean(index.scanned.get(unit.path)?.screen), sure: false, steps: [] };
    known.sure ||= confidence === 'high' || isDistinctive(name);
    if (!known.steps.some((s) => s.line === line)) known.steps.push({ path: unit.path, line, text, own: true });
    found.set(unit.path, known);
  }
  return [...found.values()].map((file) => ({ ...file, line: Math.min(...file.steps.map((s) => s.line)) }));
}

/** Queries in .sql files and in strings of languages the impact map does not follow. */
function readOtherSql(files, names) {
  const byName = new Map();
  for (const table of names) {
    const key = table.name.toLowerCase(), columns = new Map(table.columns.map((c) => [c, { name: c }]));
    byName.set(key, [...(byName.get(key) || []), { id: idOf(table), name: table.name, columns }]);
  }
  const found = [];
  for (const { path, content } of files) {
    const isSql = /\.sql$/i.test(path);
    if ((!isSql && !OTHER_LANGUAGE.test(path)) || classifyFile(path) === 'Test') continue;
    const queries = isSql ? splitStatements(stripSqlComments(content)).filter(({ text }) => READS_DATA.test(text)) : [...content.matchAll(SQL_STRING)].map((m) => ({ text: m[2], at: m.index + m[1].length }));
    const source = isSql ? stripSqlComments(content) : content;
    for (const { text, at } of queries) {
      const seen = new Set();
      for (const use of readQuery(text, byName)) {
        const line = lineAt(source, at + (use.column ? Math.max(0, text.search(new RegExp(`(?<![\\w$])${use.column.name.replace(/[^\w ]/g, '.')}(?![\\w$])`, 'i'))) : 0));
        const more = { path, screen: false, line };
        if (use.column) found.push({ table: use.table.id, column: use.column.name, ...more, sure: use.confidence === 'high', steps: [{ path, line, text: `names ${use.table.name}.${use.column.name} in SQL`, own: true }] });
        if (!seen.has(use.table.id)) found.push({ table: use.table.id, ...more, sure: true, steps: [{ path, line, text: `reads ${use.table.name}`, own: true }] });
        seen.add(use.table.id);
      }
    }
  }
  return found;
}

/** One entry per file and name. A screen's own chain says more than a plain mention. */
function merge(...lists) {
  const found = new Map();
  for (const use of lists.flat()) {
    const known = found.get(use.path);
    if (!known) found.set(use.path, { path: use.path, screen: use.screen, sure: use.sure, line: use.line, steps: use.steps });
    else if (!known.screen) { known.sure ||= use.sure; known.steps = [...known.steps, ...use.steps.filter((s) => !known.steps.some((k) => k.line === s.line))]; }
  }
  return [...found.values()];
}

/**
 * Which code asks for which name. `names` lists every table with all columns it ever had. The answer is
 * `{ tables: { [id]: { found, columns: { [column]: found } } }, read }`, where `found` holds one entry per
 * file: `{ path, screen, sure, line, steps }`.
 */
export function findUsage(files, names, onProgress) {
  const index = buildTraceIndex([...files, { path: TABLES_FILE, content: tablesSql(names) }], onProgress);
  const content = (unit) => textOf(index, unit), queries = readOtherSql(files, names), delegates = prismaDelegates(files), tables = {};
  const models = [...index.scanned].flatMap(([path, facts]) => facts.tables.map(({ table, line }) => ({ path, table, line })));
  for (const table of names) {
    const id = idOf(table), targetFor = (column) => index.targets.get(`column:${id}.${column}`);
    const inCode = (target) => target?.definitions.find((d) => ORM_FILE.test(d.path));
    const targets = table.columns.map((column) => ({ column, target: targetFor(column) })).filter((t) => t.target);
    const declared = new Set([...index.targets.values()].filter((t) => t.kind === 'column' && t.id.slice(7, t.id.lastIndexOf('.')) === id && inCode(t)));
    const fields = new Set([...declared].flatMap((t) => t.fields)), other = queries.filter((q) => q.table === id);
    const columns = {};
    for (const { column, target } of targets) {
      const uses = realUses(target, { table, column, content, declared, fields }), listed = inCode(target);
      const stale = listed ? [{ path: listed.path, screen: false, sure: true, line: listed.line, steps: [{ path: listed.path, line: listed.line, text: `still lists ${table.name}.${column}`, own: true }] }] : [];
      const found = merge(screensFor(index, { ...target, uses }, column), stale, other.filter((q) => q.column === column), filesFor(index, uses, column));
      if (found.length) columns[column] = found;
    }
    const byUnit = new Map();
    const add = (use) => { if (!use.unit.test && use.unit.path !== TABLES_FILE && !byUnit.has(use.unit)) byUnit.set(use.unit, { ...use, whole: false, confidence: 'high' }); };
    for (const [owner, refs] of index.tableRefs) if (owner.table === table.name && table.schema === 'public') for (const { unit, name, line } of refs) add({ unit, line, text: `uses the table ${name}`, stop: unit.kind === 'type' });
    for (const target of new Set([targetFor(table.name), ...targets.map((t) => t.target)])) {
      for (const use of target?.uses || []) if (use.confidence !== 'low' && !use.text.startsWith('mentions ') && !FOR_QUERY.test(use.text) && !(use.stop && / in SQL$/.test(use.text))) add({ ...use, text: use.text.includes(' in SQL') ? `names ${table.name} in SQL` : `reads ${table.name}` });
    }
    for (const delegate of delegates.get(table.name) || []) {
      for (const unit of index.units) for (const [pair, line] of unit.pairs) if (pair.startsWith(`${delegate}.`) && PRISMA_CALL.test(pair.slice(delegate.length + 1)) && unit.props.has(delegate)) add({ unit, line, text: `reads ${table.name}` });
    }
    const uses = [...byUnit.values()], owner = models.find((m) => m.table === table.name && table.schema === 'public') || [...declared].map(inCode).sort((a, b) => a.line - b.line)[0];
    const stale = owner ? [{ path: owner.path, screen: false, sure: true, line: owner.line, steps: [{ path: owner.path, line: owner.line, text: `still lists the table ${table.name}`, own: true }] }] : [];
    const found = merge(screensFor(index, { id: `table:${id}`, kind: 'column', label: id, definitions: [], fields: [], uses }, table.name), stale, other.filter((q) => !q.column), filesFor(index, uses, table.name));
    if (found.length) tables[table.id] = { found, columns };
  }
  return { tables, read: files.length };
}
