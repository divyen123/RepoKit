import { createEstimator, MAX_ROWS } from './estimate.js';
import { loopsIn, stepsIn } from './plan.js';
import { canIndex, isDateRange, searchKind } from './sql.js';

// Suggests changes that make heavy routes light, and tries each one out: the same estimate runs again with
// the change in place, and only changes that clearly help are kept.

const WORTH = 1000, TIMES = 5, PAGE = 50;
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const startsWith = (list, start) => start.length <= list.length && start.every((column, i) => same(list[i], column));
const isBetter = (before, after) => before - after >= WORTH && after * TIMES <= before;
const isOrdinary = (index) => !index.method || index.method === 'btree';
/** Columns that are compared with one value work in any order, so (a, b) and (b, a) count as one suggestion. */
const idOf = (table, { columns, also = [], exact = 0, search = '' }) => `index:${table.id}:${search}:${[[...columns.slice(0, exact).sort(), ...columns.slice(exact)], ...also].map((side) => side.join()).join('|')}`;
const unique = (list) => list.filter((item, i) => list.findIndex((other) => same(other, item)) === i);

/** The searches that an index can speed up in each database. MySQL and MongoDB only search words when an index is there. */
const SEARCHABLE = { postgres: ['text', 'words', 'entries', 'places'], mysql: ['text', 'places'], sqlite: ['text'], mongodb: ['text', 'places'] };

/** One index can serve several searches of the same kind. Only a search for words can use what a function returns. */
function searchIndex(leaves, table, dialect) {
  const search = searchKind(leaves[0].how), isUsable = (leaf) => leaf.column && searchKind(leaf.how) === search && (!leaf.expr || (search === 'words' && !leaf.expr.includes('?')));
  if (!SEARCHABLE[dialect]?.includes(search) || (search === 'words' && table?.style === 'prisma') || !leaves.every(isUsable)) return null; // Prisma searches words in a way that skips indexes
  return { columns: unique(leaves.map((leaf) => leaf.expr || leaf.column)), method: search === 'places' ? 'gist' : 'gin', search, ...(leaves.some((leaf) => leaf.how === 'any') ? { any: true } : {}) };
}

/** Closest first: pgvector and PostGIS each have an index that keeps such an order. */
function nearestIndex({ column, near }, table) {
  const type = columnType(table, column);
  if (sizeOf(type) > LONGEST * 2) return null; // too long for any index
  const isPlace = type ? /^(?:geometry|geography|point|box|circle|polygon)/i.test(type) : near === '<->' && /geo|loc|place|point|pos|coord/i.test(column);
  return { columns: [column], method: isPlace ? 'gist' : 'hnsw', search: 'nearest', near };
}
const columnType = (table, column) => table.columns.find((item) => same(item.name, column))?.type || '';
/** How many numbers a vector holds, or 0 if its column does not say. */
const sizeOf = (type) => Number(type.match(/\((\d+)\)/)?.[1] || 0);

/** An OR only stops reading the whole table once each of its sides has an index. */
function indexesFor(gaps, table, isNarrow, dialect) {
  const sides = gaps.map((side) => side.filter((leaf) => leaf.column && !leaf.expr && isNarrow(table, leaf)));
  if (sides.every((side) => side.some((leaf) => leaf.op === 'search'))) return searchIndex(sides.map((side) => side.find((leaf) => leaf.op === 'search')), table, dialect);
  const [columns, ...also] = sides.map((side) => unique(side.filter((leaf) => leaf.op !== 'search').map((leaf) => leaf.column)));
  return columns.length && also.every((side) => side.length) ? { columns, ...(also.length ? { also } : {}) } : null;
}

/** The columns of an index that would lead straight to the rows this part of a query needs. */
function indexFor(part, table, isNarrow, dialect) {
  // A day can be asked for as a range of dates, which an index on the plain column finds.
  const asRange = (leaf) => (isDateRange(leaf.expr) && (leaf.op !== 'range' || leaf.both) && ['eq', 'in', 'range'].includes(leaf.op) ? { ...leaf, expr: null, op: 'range', both: true, dates: true } : leaf);
  const leaves = part.leaves.filter((leaf) => leaf.column).map(asRange).filter((leaf) => leaf.op === 'search' || canIndex(leaf.expr)), isExact = (leaf) => ['eq', 'in'].includes(leaf.op);
  const narrow = leaves.filter((leaf) => isExact(leaf) && isNarrow(table, leaf)), coarse = leaves.filter((leaf) => isExact(leaf) && !narrow.includes(leaf));
  const name = (leaf) => leaf.expr || leaf.column, order = part.order.filter((item) => item.column);
  const ways = new Set(order.map((item) => Boolean(item.desc))), canSort = order.length > 0 && order.length === part.order.length && ways.size === 1 && order.every((item) => !item.near && canIndex(item.expr)), [nearest] = order;
  const range = leaves.find((leaf) => leaf.op === 'prefix' || (leaf.op === 'range' && leaf.both)); // `expires_at > now()` keeps too much to be worth a column
  if (!narrow.length) {
    const search = leaves.find((leaf) => leaf.op === 'search'), found = search ? searchIndex([search], table, dialect) : part.gaps && indexesFor(part.gaps, table, isNarrow, dialect);
    if (!found && nearest?.near && !nearest.desc && order.length === 1 && part.stop !== null) return dialect === 'postgres' ? nearestIndex(nearest, table) : null;
    if (found || (!range && !(canSort && part.stop !== null))) return found;
  }
  const isSorted = canSort && (narrow.length > 0 || !range), tail = isSorted ? order.map(name) : range ? [name(range)] : [], exact = unique((narrow.length ? narrow : coarse).map(name));
  return { columns: unique([...exact, ...tail]), exact: exact.length, ...(isSorted || !range ? {} : range.op === 'prefix' ? { prefix: true } : range.dates ? { dates: true } : {}) };
}

export function findFixes(model, options = {}) {
  const estimate = options.base || createEstimator(model, { ...options, fixes: [] }), settings = { ...options, base: estimate }, tables = new Map(model.tables.map((table) => [table.id, table]));
  const before = new Map(model.routes.map((route) => [route.id, estimate(route, MAX_ROWS)])), found = new Map();
  const suggest = (fix) => { if (!found.has(fix.id)) found.set(fix.id, fix); }, isNarrow = (table, leaf) => estimate.isNarrow(table.id, leaf), wanted = (part) => indexFor(part, tables.get(part.table), isNarrow, model.dialect);

  for (const route of model.routes) {
    const total = before.get(route.id);
    for (const [id, result] of total.steps) {
      const step = route.byId.get(id), { query } = step, at = `${step.path}:${step.line}`;
      if (result.unsure || result.skipped === 'failure') continue;
      for (const part of result.parts) {
        const table = tables.get(part.table);
        if (!table || Math.max(part.read, part.maybe) < WORTH) continue;
        const index = wanted(part);
        if (!index || table.indexes.some((item) => !item.where && startsWith(item.columns, index.columns) && isOrdinary(item) === isOrdinary(index))) continue;
        suggest({ id: idOf(table, index), kind: 'index', table: table.id, blind: Boolean(part.blind), ...index });
      }
      if (query.action !== 'read') continue;
      if (result.most === null && result.returned > WORTH && !query.aggregate?.one) suggest({ id: `limit:${at}`, kind: 'limit', at, path: step.path, line: step.line, style: step.style, table: query.relations[0]?.table, isJob: route.kind === 'function' });
      if (result.skip > 0 && (query.offset?.n === null || query.offset?.asked)) suggest({ id: `cursor:${at}`, kind: 'cursor', at, path: step.path, line: step.line, style: step.style, table: query.relations[0]?.table, order: query.order.find((item) => item.column) || null, most: query.limit?.n ?? 20 });
    }
    for (const loop of loopsIn(route.plan)) {
      const inside = stepsIn(loop.body), sent = inside.reduce((sum, id) => sum + total.steps.get(id).queries, 0), first = route.byId.get(inside.find((id) => route.byId.get(id).query.action === 'read') ?? inside[0]);
      if (sent < 20 || loop.loop.repeats || loop.loop.tries) continue;
      const leaf = first.query.filter.flatMap((node) => node?.all || [node]).find((node) => node?.op === 'eq' && !node.to);
      suggest({ id: `batch:${loop.path}:${loop.line}`, kind: 'batch', at: `${loop.path}:${loop.line}`, path: loop.path, line: loop.line, style: first.style, table: first.query.relations[0]?.table, column: leaf?.column || null, action: first.query.action });
    }
  }

  function touches(route, fix) {
    if (fix.kind === 'index') return [...before.get(route.id).steps.values()].some((step) => step.parts.some((part) => part.table === fix.table));
    return fix.kind === 'batch' ? loopsIn(route.plan).some((loop) => `${loop.path}:${loop.line}` === fix.at) : route.steps.some((step) => `${step.path}:${step.line}` === fix.at);
  }
  /**
   * What a change does to every route at a million rows. `base` holds changes that have to come first. `touched` lists
   * every route that uses the changed table or query, so that nobody has to look at the others again.
   */
  function measure(fix, base = []) {
    const next = createEstimator(model, { ...settings, fixes: [...base, fix] }), first = base.length ? createEstimator(model, { ...settings, fixes: base }) : null, routes = [], touched = model.routes.filter((route) => touches(route, fix));
    for (const route of touched) {
      const old = first ? first(route, MAX_ROWS) : before.get(route.id), now = next(route, MAX_ROWS);
      const isBlind = fix.blind && options.unseen !== 'missing', isRelieved = isBlind ? isBetter(old.read + old.maybe, now.read + now.maybe) : (fix.kind === 'batch' ? isBetter(old.queries * WORTH, now.queries * WORTH) : fix.kind === 'limit' ? isBetter(old.returned, now.returned) : false) || isBetter(old.read, now.read) || now.level < old.level;
      if (isRelieved || steps(route, old, now, fix)) routes.push({ id: route.id, read: [old.read, now.read], queries: [old.queries, now.queries], returned: [old.returned, now.returned], level: [old.level, now.level] });
    }
    return { ...fix, routes, touched: touched.map((route) => route.id) };
  }
  /** A route with several slow queries still counts when a change makes one of them much lighter. */
  function steps(route, old, now, fix) {
    if (fix.kind !== 'index') return false;
    return [...old.steps].some(([id, step]) => isBetter(step.read, now.steps.get(id).read) || (step.parts.length === now.steps.get(id).parts.length && step.parts.some((part, i) => part.table === fix.table && isBetter(part.read, now.steps.get(id).parts[i].read))));
  }

  let fixes = [...found.values()].map((fix) => measure(fix)).filter((fix) => fix.routes.length);
  // A sorted list still reads its whole table after it gets a limit, until an index holds that order.
  for (const limit of fixes.filter((fix) => fix.kind === 'limit')) {
    const [{ id: routeId }] = limit.routes, route = model.routes.find((item) => item.id === routeId), { steps: after } = createEstimator(model, { ...settings, fixes: [limit] })(route, MAX_ROWS);
    const part = [...after].filter(([id]) => `${route.byId.get(id).path}:${route.byId.get(id).line}` === limit.at).flatMap(([, step]) => step.parts).find((item) => item.read >= WORTH && item.order.length && item.stop !== null);
    const table = tables.get(part?.table), index = table && wanted(part);
    if (!index || fixes.some((fix) => fix.kind === 'index' && fix.table === table.id && startsWith(fix.columns, index.columns))) continue;
    const fix = measure({ id: idOf(table, index), kind: 'index', table: table.id, blind: Boolean(part.blind), needs: limit.id, ...index }, [limit]);
    if (fix.routes.length) fixes.push(fix);
  }
  // One index on (project, date) also serves lookups by project alone, so shorter ones are left out.
  fixes = fixes.filter((fix) => fix.kind !== 'index' || fix.also || !fixes.some((other) => other !== fix && other.kind === 'index' && other.table === fix.table && other.columns.length > fix.columns.length && startsWith(other.columns, fix.columns) && isOrdinary(fix) === isOrdinary(other)));
  // How much lighter a fix makes its routes, in steps of ten: a hundred times fewer rows counts twice as much as ten times fewer.
  const gain = (fix) => fix.routes.reduce((sum, route) => sum + 0.01 + Math.max(...['read', 'queries', 'returned'].map((key) => Math.log10((1 + route[key][0]) / (1 + route[key][1])))), 0);
  const ranked = fixes.map((fix) => ({ ...fix, ...describeFix(fix, tables.get(fix.table), model.dialect) })).sort((a, b) => Number(Boolean(a.blind)) - Number(Boolean(b.blind)) || gain(b) - gain(a) || a.id.localeCompare(b.id));
  return ranked.flatMap((fix) => (fix.needs ? [] : [fix, ...ranked.filter((other) => other.needs === fix.id)]));
}

// --- The change written out, in the style the project uses ---

const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0]);

const WHERE_IT_GOES = {
  drizzle: 'Add it to the list that follows the columns of this table.', prisma: 'Add it to this model, below the fields.', mongoose: 'Add it below the schema.',
  sequelize: 'Add it to the options of this model.', typeorm: 'Add it above the entity class.', knex: 'Add it in a new migration.', sql: 'Run it in a new migration.', mongodb: 'Run it once, for example when the server starts.',
};
const isWord = (column) => /^\w+$/.test(column), listed = (items) => items.join(', ');

/** An index in the project's own words, such as Prisma's @@index, or null if it has to be SQL. */
function indexInCode({ style, props, columns, name, ops }, search) {
  if (search === 'nearest') return style === 'drizzle' && ops ? `index('${name}').using('hnsw', table.${props[0]}.op('${ops}'))` : null;
  if (search) return search !== 'entries' ? null : { drizzle: `index('${name}').using('gin', ${listed(props.map((prop) => `table.${prop}`))})`, prisma: `@@index([${listed(props)}], type: Gin)` }[style];
  return { drizzle: `index('${name}').on(${listed(props.map((prop) => `table.${prop}`))})`, prisma: `@@index([${listed(props)}])`, sequelize: `indexes: [{ fields: [${listed(columns.map((column) => `'${column}'`))}] }]`,
    typeorm: `@Index([${listed(props.map((prop) => `'${prop}'`))}])`, knex: `table.index([${listed(columns.map((column) => `'${column}'`))}])` }[style];
}

/** What makes an index with the start of a text find LIKE 'abc%'. PostgreSQL needs it with most sort orders. */
const FOR_LIKE = { postgres: 'text_pattern_ops', sqlite: 'COLLATE NOCASE' };
const TEXT = /^(?:text|varchar|char|citext|string)/i;
const DISTANCES = { '<->': 'l2', '<=>': 'cosine', '<#>': 'ip', '<+>': 'l1' }, LONGEST = 2000;
/** `lower(name)` can stand in an index as it is. Anything else that is worked out needs brackets of its own. */
function isCall(text) {
  let depth = 0;
  return /^\w+\(/.test(text) && [...text].findIndex((letter) => ((depth += letter === '(' ? 1 : letter === ')' ? -1 : 0), letter === ')' && !depth)) === text.length - 1;
}
/** How long a vector is, and what an index on it is called. An index on `vector` holds up to 2,000 numbers, one on `halfvec` twice as many. */
function vectorOf(table, { columns: [column], method, near }) {
  if (method !== 'hnsw') return {};
  const type = columnType(table, column), size = sizeOf(type), kind = type.match(/^(?:halfvec|sparsevec|bit)/i)?.[0].toLowerCase() || 'vector', isLong = kind === 'vector' && size > LONGEST;
  return { cast: isLong ? `${column}::halfvec(${size})` : '', ops: `${isLong ? 'halfvec' : kind}_${DISTANCES[near]}_ops` };
}

function indexInSql(table, { name, columns, search, prefix, method, cast, ops }, dialect) {
  const isPostgres = dialect === 'postgres', capital = isPostgres ? table.columns.map((item) => item.name).filter((item) => /[A-Z]/.test(item)) : [];
  const quoted = (text) => capital.reduce((result, item) => result.replace(new RegExp(`\\b${item}\\b`, 'g'), `"${item}"`), text);
  const quote = (column) => (isWord(column) ? (!isPostgres || /^[a-z_][a-z\d_]*$/.test(column) ? column : `"${column}"`) : dialect === 'mysql' || !isCall(column) ? `(${quoted(column)})` : quoted(column)), names = columns.map(quote);
  const target = !isPostgres || /^[a-z_][a-z\d_.]*$/.test(table.id) ? table.id : table.id.split('.').map((part) => `"${part}"`).join('.');
  if (search === 'text') {
    if (dialect === 'mysql') return `ALTER TABLE ${target} ADD FULLTEXT INDEX ${name} (${listed(names)});`;
    if (dialect === 'sqlite') return `CREATE VIRTUAL TABLE ${table.name}_search USING fts5(${listed(names)}, content='${table.name}');\nINSERT INTO ${table.name}_search(${table.name}_search) VALUES ('rebuild');`;
    return `CREATE EXTENSION IF NOT EXISTS pg_trgm;\nCREATE INDEX ${name} ON ${target} USING gin (${listed(names.map((column) => `${column} gin_trgm_ops`))});`;
  }
  if (search === 'nearest') return `CREATE INDEX ${name} ON ${target} USING ${method} (${cast ? `(${quoted(cast)})` : names[0]}${ops ? ` ${ops}` : ''});`;
  if (search === 'places') return isPostgres ? `CREATE INDEX ${name} ON ${target} USING gist (${listed(names)});` : `ALTER TABLE ${target} ADD SPATIAL INDEX ${name} (${listed(names)});`;
  if (search === 'words' && columns.every((column) => TEXT.test(table.columns.find((item) => item.name === column)?.type))) {
    const words = `${columns.join('_')}_words`.toLowerCase(); // words are looked up in a tsvector, so plain text gets one next to it
    return `ALTER TABLE ${target} ADD COLUMN ${words} tsvector GENERATED ALWAYS AS (to_tsvector('english', ${names.map((column) => `coalesce(${column}, '')`).join(" || ' ' || ")})) STORED;\nCREATE INDEX ${name} ON ${target} USING gin (${words});`;
  }
  if (search) return `CREATE INDEX ${name} ON ${target} USING gin (${listed(names)});`;
  const last = prefix && FOR_LIKE[dialect] ? ` ${FOR_LIKE[dialect]}` : '';
  return `CREATE INDEX ${name} ON ${target} (${listed(names)}${last});`;
}

/** The code of an index and where to put it. */
function writeIndex(table, { columns, search, prefix, method, near, also = [] }, dialect) {
  if (also.length) { const sides = [columns, ...also].map((side) => writeIndex(table, { columns: side }, dialect)); return { code: sides.map((side) => side.code).join('\n'), place: sides[0].place }; }
  const name = `${table.name}_${columns.join('_')}_idx`.replace(/\W+/g, '_').toLowerCase().slice(0, 60), index = { name, columns, props: columns.map((column) => propOf(table, column)), style: table.style, search, prefix, method, ...(search === 'nearest' ? vectorOf(table, { columns, method, near }) : {}) };
  const own = columns.every(isWord) && !(prefix && FOR_LIKE[dialect]) && !index.cast ? indexInCode(index, search) : null;
  if (own) return { code: own, place: table.style };
  if (dialect === 'mongodb') {
    const keys = `{ ${listed(columns.map((column) => `${isWord(column) ? column : `'${column}'`}: ${{ text: "'text'", places: "'2dsphere'" }[search] || 1}`))} }`;
    return table.style === 'mongoose' ? { code: `schema.index(${keys})`, place: 'mongoose' } : { code: `db.collection('${table.name}').createIndex(${keys})`, place: 'mongodb' };
  }
  return { code: indexInSql(table, index, dialect), place: 'sql' };
}

const LIMITS = { prisma: `take: ${PAGE}`, typeorm: `take: ${PAGE}`, sequelize: `limit: ${PAGE}`, sql: `LIMIT ${PAGE}` };
const propOf = (table, column) => table?.props.find(([, name]) => same(name, column))?.[0] || column;

/** The next page starts after the last row that was shown, so an index leads straight to it. */
function cursorCode({ style, order, most }, table, dialect) {
  const column = order?.column || (dialect === 'mongodb' ? '_id' : 'id'), isDown = Boolean(order?.desc), prop = propOf(table, column), symbol = table?.symbol || 'table';
  return { drizzle: `.where(${isDown ? 'lt' : 'gt'}(${symbol}.${prop}, last)).limit(${most})`, prisma: `cursor: { ${propOf(table, 'id')}: last }, skip: 1, take: ${most}`, mongoose: `.find({ ${column}: { ${isDown ? '$lt' : '$gt'}: last } }).limit(${most})`,
    sequelize: `where: { ${prop}: { [${isDown ? 'Op.lt' : 'Op.gt'}]: last } }, limit: ${most}`, typeorm: `where: { ${prop}: ${isDown ? 'LessThan' : 'MoreThan'}(last) }, take: ${most}`, knex: `.where('${column}', '${isDown ? '<' : '>'}', last).limit(${most})`,
    kysely: `.where('${column}', '${isDown ? '<' : '>'}', last).limit(${most})`, supabase: `.${isDown ? 'lt' : 'gt'}('${column}', last).limit(${most})` }[style] || `WHERE ${column} ${isDown ? '<' : '>'} $1 ORDER BY ${column}${isDown ? ' DESC' : ''} LIMIT ${most}`;
}

function batchCode({ style, column, action }, table) {
  const field = column || 'id', prop = propOf(table, field), symbol = table?.symbol || 'table';
  if (action === 'insert') return { drizzle: `db.insert(${symbol}).values(rows)`, prisma: 'createMany({ data: rows })', mongoose: 'insertMany(rows)', sequelize: 'bulkCreate(rows)', typeorm: 'insert(rows)', knex: '.insert(rows)', kysely: '.values(rows)', supabase: '.insert(rows)' }[style] || `INSERT INTO ${table?.name || 'table'} (…) SELECT * FROM unnest($1::text[], $2::text[])`;
  return { drizzle: `.where(inArray(${symbol}.${prop}, ids))`, prisma: `where: { ${prop}: { in: ids } }`, mongoose: `.find({ ${prop}: { $in: ids } })`, sequelize: `where: { ${prop}: ids }`, typeorm: `where: { ${prop}: In(ids) }`,
    knex: `.whereIn('${field}', ids)`, kysely: `.where('${field}', 'in', ids)`, supabase: `.in('${field}', ids)` }[style] || `WHERE ${field} = ANY($1)`;
}

/** A title, the code to add, where it goes, and anything worth knowing before doing it. */
export function describeFix(fix, table, dialect) {
  const name = table?.name || fix.table || 'the table';
  if (fix.kind === 'index') {
    const { code, place } = writeIndex(table, fix, dialect);
    const longer = !fix.method && !fix.also && table.indexes.find((index) => !index.unique && !index.primary && !index.where && index.columns.length < fix.columns.length && startsWith(fix.columns, index.columns));
    const notes = [];
    if (fix.needs) notes.push('It helps once the list has a limit.');
    if (fix.also) notes.push('The query looks for either one or the other, so it takes an index for each.');
    if (fix.blind) notes.push('This project does not describe this table, so the index may already be there. Check first.');
    if (fix.dates) notes.push(`Then compare ${fix.columns.at(-1)} with a start and an end in the query. A function around the column skips this index.`);
    if (fix.search === 'text') notes.push({ mysql: 'Search with MATCH … AGAINST afterwards. LIKE does not use this index.', mongodb: 'Search with $text afterwards. A regular expression does not use this index.', sqlite: 'Search this new table with MATCH, and keep it up to date with triggers. LIKE does not use it.' }[dialect] || 'It finds text in the middle of a word, which an ordinary index cannot do.');
    else if (fix.search) notes.push({ words: code.includes('ADD COLUMN') ? 'Search in this new column afterwards.' : 'It lists the words of each row, so a search goes straight to them.', entries: fix.any ? `Write ${fix.columns[0]} @> ARRAY[…] in the query. The form = ANY(${fix.columns[0]}) skips this index.` : 'It looks inside lists, which an ordinary index cannot do.', places: 'It sorts places by where they are, which an ordinary index cannot do.', nearest: fix.method === 'gist' ? 'It leads to the closest places without comparing them all.' : 'It leads to the closest rows without comparing them all, and may miss a few.' }[fix.search]);
    if (fix.method === 'hnsw' && /^(?:vector|halfvec)$/i.test(columnType(table, fix.columns[0]))) notes.push(`The column needs a size first, such as vector(1536).`);
    if (code.includes('::halfvec')) notes.push(`Write ${vectorOf(table, fix).cast} in the query too, because an index on a plain vector stops at 2,000 dimensions.`);
    else if (fix.prefix && FOR_LIKE[dialect]) notes.push(`Without ${FOR_LIKE[dialect]}, LIKE may not be able to use it.`);
    if (longer) notes.push(`It can replace the index on ${list(longer.columns)}, which it also covers.`);
    return { title: `${fix.method ? 'Add a search index' : fix.also ? 'Add indexes' : 'Add an index'} on ${name} ${list([fix.columns, ...(fix.also || [])].map((side) => `(${side.join(', ')})`))}`, code, path: table.path, line: table.line, where: WHERE_IT_GOES[place], notes };
  }
  if (fix.kind === 'limit') {
    return { title: fix.isJob ? `Go through ${name} in pages` : `Limit how many rows of ${name} come back`, code: LIMITS[fix.style] || `.limit(${PAGE})`, where: 'Add it to this query, and let people ask for the next page.', notes: ['Skip this if the code needs every row.'] };
  }
  if (fix.kind === 'cursor') return { title: `Page through ${name} from the last row seen`, code: cursorCode(fix, table, dialect), where: 'Use it in place of skipping rows. Late pages then cost the same as the first.', notes: [] };
  const isRead = fix.action === 'read';
  return { title: isRead ? `Load ${name} for all items at once` : `Change ${name} in one go`, code: batchCode(fix, table), where: isRead ? 'Run one query before the loop, then match the rows up in memory.' : 'Collect the rows in the loop, then send them in one query.', notes: [] };
}
