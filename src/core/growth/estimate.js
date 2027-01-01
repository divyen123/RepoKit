import { tablesOf } from './plan.js';
import { constantFilter, isAdminWord, readCondition, searchKind } from './sql.js';

// Works out how many rows each query reads once every table holds a given number of rows. It plans a query
// the way a database does: use an index if one fits, otherwise read the whole table. It never guesses time.

export const MIN_ROWS = 100, MAX_ROWS = 1_000_000;
/** What the code leaves open: how long a list from the visitor is, the page size they ask for, their page, and how many of the users are admins. */
export const GUESS = { list: 20, limit: 100, page: 50, admins: 10 };
/** A table that stays small, such as a list of countries, keeps this many rows. */
export const SMALL = 100;
const THIRD = 1 / 3, SUPABASE_MOST = 1000;
const REFERENCE = /(?:_id|Id|_uuid|Uuid|_ref)$/, OWN_KEY = /^(?:_?id|uuid)$/i;
const PEOPLE = /(?:^|[._])(?:users?|accounts?|people|persons?|profiles?)$/i;
/** What each kind of index can search for. MySQL and MongoDB keep words in one, which LIKE and regular expressions skip. */
const FINDS = { gin: ['text', 'words', 'entries'], gist: ['text', 'words', 'entries', 'places'], spgist: ['text', 'places'], trigram: ['text'], fulltext: ['words'], text: ['words'], '2dsphere': ['places'], '2d': ['places'], spatial: ['places'] };
/** These cannot even find one exact value. */
const ONLY_SEARCHES = /^(?:text|fulltext|spatial|2d|2dsphere)$/;
/** These lead to the closest rows first. */
const NEAREST = /^(?:hnsw|ivfflat|gist|spgist|diskann)$/;
/** How many groups a date makes once it is cut into days, for example. Dates cover two years. */
const CUTS = { year: 2, quarter: 8, month: 24, week: 104, day: 730, hour: 17_520, weekday: 7, 'week of the year': 53, 'month of the year': 12, 'day of the month': 31, 'hour of the day': 24, case: 10 };
/** A light route reads a few pages of rows. A heavy one reads more than a visitor would want to wait for. */
export const LEVELS = [{ id: 'light', label: 'Light' }, { id: 'medium', label: 'Getting heavy' }, { id: 'heavy', label: 'Heavy' }];
export const STEPS = { read: [1000, 100_000], queries: [20, 1000], returned: [1000, 5000] };

/** 0 light, 1 getting heavy, 2 heavy, for one measure: `read`, `queries` or `returned`. */
export const levelBy = (key, value) => (value > STEPS[key][1] ? 2 : value > STEPS[key][0] ? 1 : 0);
/** The worst of rows read, queries sent and rows sent back. */
export const levelOf = (total) => Math.max(...Object.keys(STEPS).map((key) => levelBy(key, total[key])));

const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
/** `NOT archived` asks for `archived = false`. */
const opposite = (leaf) => ({ ...leaf, yes: false, ...constantFilter(leaf.yes ? 'false' : 'true') });
/** The number of table sizes to remember sums for. A curve takes about fifty. */
const KEPT_SIZES = 200;
const nothing = () => ({ read: 0, returned: 0, queries: 0, maybe: 0 });
const add = (total, more) => { for (const key of ['read', 'returned', 'queries', 'maybe']) total[key] += more[key] || 0; return total; };

/**
 * `share` is how much of a table one lookup finds when its filter is not unique, such as one customer's orders.
 * `unseen` says what to think of indexes on tables the project does not describe: 'exist' or 'missing'.
 * `fixes` holds what-if changes: extra indexes, limits, joined-up loops and pages that continue from a cursor.
 * `base` is an estimator with the same settings and no changes. It answers for every query that they leave alone.
 */
export function createEstimator(model, { share = 0.01, small = [], unseen = 'exist', fixes = [], base = null, distribution = null } = {}) {
  const smallTables = new Set(small), prepared = new Map(), conditions = new Map();
  const lower = (index) => (index.method ? { ...index, method: index.method.toLowerCase() } : index);
  const tables = new Map(model.tables.map((table) => [table.id, { ...table, byName: new Map(table.columns.map((column) => [column.name.toLowerCase(), column])),
    indexes: [...table.indexes.map(lower), ...fixes.filter((fix) => fix.kind === 'index' && fix.table === table.id).flatMap((fix) => [fix.columns, ...(fix.also || [])].map((columns) => ({ name: '', columns, unique: false, primary: false, where: '', method: fix.method || 'btree', added: true, dates: Boolean(fix.dates) })))] }]));
  const at = (kind) => new Set(fixes.filter((fix) => fix.kind === kind).map((fix) => fix.at));
  const limited = at('limit'), batched = at('batch'), continued = at('cursor');
  let size = MIN_ROWS, results = new Map();

  const rowsOf = (id) => (smallTables.has(id) ? Math.min(SMALL, size) : size);
  const columnOf = (table, name) => table?.byName.get(String(name).toLowerCase());

  // --- Reading a query's filter ---

  /** Sorts the filter of a query by the table each part belongs to. The row count plays no role yet. */
  function prepare(query) {
    if (prepared.has(query)) return prepared.get(query);
    const describe = (item) => ({ ...item, info: tables.get(item.table) || null, leaves: [], choices: [], joins: [] });
    const relations = query.relations.map(describe);
    const byKey = (key) => relations.find((item) => same(item.key, key)) || relations.find((item) => same(item.table, key));
    const ownerOf = ({ key, column }) => (key ? byKey(key) : relations.find((item) => columnOf(item.info, column)) || relations[0]);
    const checks = [];
    let unsure = false;

    function collect(node) {
      if (node.all) node.all.forEach(collect);
      else if (node.any) choice(node.any);
      else if (node.not) { if (node.not.bool) collect(opposite(node.not)); else inner(node.not); } // NOT archived
      else if (node.exists && canJoin(node.exists)) {
        relations.push(...node.exists.relations.map((item) => ({ ...describe(item), semi: true })));
        node.exists.filter.filter(Boolean).forEach(collect);
      } else if (node.exists || node.sub) checks.push({ query: node.exists || node.sub, each: Boolean(node.exists) });
      else if (node.op === 'unsure') unsure = true;
      else if (node.to) link(node);
      else if (node.op !== 'linked') ownerOf(node)?.leaves.push(node);
    }
    /** Databases plan EXISTS as a join that finds each row once, so they can start from either side. */
    const canJoin = (inner) => inner.action === 'read' && !inner.group && !inner.aggregate && !inner.subs.length && inner.relations.every((item) => item.table && !byKey(item.key));
    /** `a.id = b.a_id` ties two tables together, or a table to the query around this one. */
    function link(node) {
      const owner = ownerOf(node), other = node.to.key ? byKey(node.to.key) : relations.find((item) => item !== owner && columnOf(item.info, node.to.column));
      if (owner && other && owner !== other) {
        owner.joins.push({ column: node.column, to: other });
        other.joins.push({ column: node.to.column, to: owner });
      } else if (owner && !other) owner.leaves.push({ key: node.key, column: node.column, op: 'eq', outer: true });
      else if (!owner && other) other.leaves.push({ key: other.key, column: node.to.column, op: 'eq', outer: true });
    }
    /** Queries inside NOT or OR still have to run, even though they may narrow nothing. */
    function inner(node) {
      for (const part of node.all || node.any || (node.not ? [node.not] : [])) inner(part);
      const query = node.exists || node.sub || node.query;
      if (query) checks.push({ query, each: Boolean(node.exists) });
    }
    function choice(branches) {
      const leaves = branches.map((branch) => (branch.all || [branch])), all = leaves.flat();
      if (all.some((leaf) => leaf.op === 'unsure')) { unsure = true; return; }
      if (all.some((leaf) => !leaf.op || leaf.to || leaf.query)) { branches.forEach(inner); return; }
      const owner = ownerOf(all[0]);
      if (owner && all.every((leaf) => ownerOf(leaf) === owner)) owner.choices.push(leaves);
    }
    query.filter.filter(Boolean).forEach(collect);
    const order = query.order.map((item) => ({ ...item, owner: item.column ? ownerOf(item) : relations.length === 1 ? relations[0] : null }));
    // With a known filter, one that cannot be read only narrows things further.
    if (relations.some((item) => item.leaves.some((leaf) => isNarrow(item.info, leaf)))) unsure = false;
    const found = { relations, checks, unsure, order };
    prepared.set(query, found);
    return found;
  }

  // --- How many rows a filter keeps ---

  /** `role = 'admin'` or `is_admin = true`: however many users there are, few of them are admins. */
  const isAdmin = (table, { admin, yes, column }) => PEOPLE.test(table?.name || '') && Boolean(admin || (yes && isAdminWord(String(column).replace(/^is_?/i, ''))));

  function count(value, fallback) {
    if (!value) return fallback;
    let found = fallback;
    if (value.fixed !== undefined) found = value.tries ? 1 : value.fixed;
    else if (value.rows !== undefined && results.has(value.rows)) { const from = results.get(value.rows); found = from.returned / (value.all ? 1 : from.runs); }
    else if (value.repeats) found = 1;
    if (value.cap !== undefined) found = Math.min(found, value.cap);
    return value.per ? Math.max(1, found / value.per) : found;
  }
  /** `status = 'open'` looks for one value, `id IN (…)` for as many as the list holds. */
  const valuesIn = (leaf) => leaf.values ?? (leaf.op === 'in' ? Math.max(1, count(leaf.size, GUESS.list)) : 1);

  /** The table a column points at. Columns such as `user_id` count even when no foreign key is written down. */
  function parentOf(table, column) {
    const key = table?.foreignKeys.find((item) => item.columns.length === 1 && same(item.columns[0], column));
    return key ? { rows: rowsOf(key.to) } : REFERENCE.test(column || '') ? { rows: size } : null;
  }

  /** Rows that one filter keeps, over all runs together. */
  function keeps(table, rows, leaf, runs) {
    if (distribution && table?.id === distribution.table && leaf.op === 'eq' && !leaf.fixed && leaf.column === distribution.column) {
      return rows * Math.min(1, runs * distribution.fraction);
    }
    const column = columnOf(table, leaf.column), values = valuesIn(leaf), few = leaf.bool ? 2 : column?.values;
    if (leaf.op === 'eq' || leaf.op === 'in') {
      if (isAdmin(table, leaf)) return runs * Math.min(rows, GUESS.admins);
      if (few) return runs * rows * Math.min(1, values / few);
      const parent = parentOf(table, leaf.column);
      if (leaf.fixed && !parent) return runs * rows * Math.min(1, values * THIRD);
      // One customer can own a large share of the orders. Many customers together own no more than all of them.
      return rows * Math.min(1, parent ? Math.max(share, (runs * values) / parent.rows) : runs * values * share);
    }
    if (leaf.op === 'range') return runs * rows * (leaf.both ? share : THIRD);
    return leaf.op === 'prefix' || leaf.op === 'search' ? runs * rows * share : runs * rows;
  }
  /** A narrow filter keeps so little that a database cannot count on finding matches early. */
  function isNarrow(table, leaf) {
    if (leaf.op === 'eq' || leaf.op === 'in') return isAdmin(table, leaf) || !(leaf.bool || columnOf(table, leaf.column)?.values || (leaf.fixed && !parentOf(table, leaf.column)));
    return leaf.op === 'prefix' || leaf.op === 'search' || Boolean(leaf.both);
  }

  const covers = (name, leaf) => same(name, leaf.expr || leaf.column);
  /** A partial index such as `WHERE deleted_at IS NULL` only helps queries that ask for the same thing. */
  function wantedBy(index) {
    if (!conditions.has(index.where)) conditions.set(index.where, readCondition(index.where));
    const node = conditions.get(index.where);
    return (node?.all || (node ? [node] : [])).map((part) => (part.not?.bool ? opposite(part.not) : part));
  }
  /** Does a filter only let rows through that a partial index covers? Values are compared by their marks. */
  function isSame(leaf, part) {
    if (!same(leaf.column, part.column) || (leaf.expr || '') !== (part.expr || '')) return false;
    if (part.op === 'notnull') return ['eq', 'in', 'range', 'prefix', 'notnull'].includes(leaf.op);
    if (!part.marks) return leaf.op === part.op;
    if (!leaf.marks) return false; // a value that comes from outside can be any value
    if (part.differs) return leaf.differs ? leaf.marks.join() === part.marks.join() : !leaf.marks.some((mark) => part.marks.includes(mark));
    return !leaf.differs && leaf.marks.every((mark) => part.marks.includes(mark));
  }
  const fits = (index, leaves) => !index.where || (wantedBy(index).length > 0 && wantedBy(index).every((part) => part.op && leaves.some((leaf) => isSame(leaf, part))));

  /** How many rows a unique key finds per run, or null if the filter has no unique key. */
  function uniqueRows(table, leaves) {
    const exact = leaves.filter((leaf) => leaf.op === 'eq' || leaf.op === 'in');
    const found = (columns) => {
      const parts = columns.map((column) => exact.find((leaf) => same(column, leaf.column) || covers(column, leaf)));
      return parts.every(Boolean) ? parts.reduce((total, leaf) => total * valuesIn(leaf), 1) : null;
    };
    const byRow = exact.find((leaf) => same(leaf.column, 'rowid')); // SQLite's own number of a row
    if (byRow) return valuesIn(byRow);
    if (!table?.known) { const key = exact.find((leaf) => OWN_KEY.test(leaf.column || '')); return key ? valuesIn(key) : null; }
    const sizes = table.indexes.filter((index) => (index.unique || index.primary) && index.columns.length && fits(index, leaves)).map((index) => found(index.columns)).filter((value) => value !== null);
    return sizes.length ? Math.min(...sizes) : null;
  }

  function matches(table, rows, leaves, choices, runs) {
    if (!leaves.length && !choices.length) return runs * rows;
    const unique = uniqueRows(table, leaves);
    if (unique !== null) return Math.min(runs * unique, runs * rows);
    const parts = leaves.map((leaf) => keeps(table, rows, leaf, runs));
    for (const branches of choices) parts.push(Math.min(runs * rows, branches.reduce((total, branch) => total + matches(table, rows, branch, [], runs), 0)));
    return Math.max(1, Math.min(runs * rows, ...parts));
  }

  // --- How a database finds those rows ---

  /** Can reading along an index deliver the rows in the asked order? Columns fixed to one value do not matter. */
  function sorts(index, used, order, leaves) {
    const wanted = order.filter((item) => !leaves.some((leaf) => leaf.op === 'eq' && valuesIn(leaf) <= 1 && same(leaf.column, item.column)));
    if (!wanted.length) return true;
    const rest = index.columns.slice(used), way = wanted[0].desc;
    if (!rest.length || wanted.some((item) => !item.column || item.near || Boolean(item.desc) !== Boolean(way))) return false;
    return wanted.slice(0, rest.length).every((item, i) => same(rest[i], item.expr || item.column));
  }

  /** The cheapest way to find the rows of one table: every row, one index, or an index for each side of an OR. */
  function access(relation, leaves, { runs, scans = runs, order = [], stop = null }) {
    const table = relation.info, id = relation.table, rows = rowsOf(id), { choices } = relation;
    const total = matches(table, rows, leaves, choices, runs);
    /** With a limit, reading ends early, as long as the filters left over keep a good part of the rows. */
    const early = (read, left, times) => {
      if (stop === null || left.some((leaf) => isNarrow(table, leaf)) || choices.some((branches) => branches.every((branch) => branch.some((leaf) => isNarrow(table, leaf))))) return read;
      return Math.min(read, (times * stop) / Math.min(1, ...left.map((leaf) => keeps(table, rows, leaf, 1) / rows)));
    };
    const nearest = order.length === 1 && order[0].near && !order[0].desc ? order[0] : null;
    const all = scans * rows, options = [{ how: 'scan', read: order.length ? all : early(all, leaves, scans) }];
    options[0].early = options[0].read < all;

    function helps({ added, method }, part) {
      if (part.how === 'any') return Boolean(added && method === 'gin'); // = ANY(tags) skips the index, @> does not
      if (part.op === 'search') return Boolean(FINDS[method]?.includes(searchKind(part.how)));
      if (part.op === 'range') return method === 'brin' || method === 'gist';
      if (part.op === 'prefix') return ['gin', 'gist', 'spgist'].includes(method);
      return (part.op === 'eq' && !ONLY_SEARCHES.test(method)) || (part.op === 'in' && !FINDS[method]);
    }
    /** The closest rows come first, so reading stops at the limit. */
    const inOrder = (index) => ({ how: 'index', index, used: [], sorted: true, near: true, read: Math.max(runs, early(all, leaves, runs)), early: stop !== null });
    function throughIndex(index, parts) {
      if (!fits(index, parts)) return null;
      if (index.method && index.method !== 'btree') {
        if (nearest && NEAREST.test(index.method) && same(index.columns[0], nearest.column)) return inOrder(index);
        const leaf = parts.find((part) => index.columns.some((column) => covers(column, part)) && helps(index, part));
        return leaf ? { how: 'index', index, used: [leaf], read: Math.max(runs, matches(table, rows, [leaf], [], runs)) } : null;
      }
      const used = [];
      let several = false;
      for (const column of index.columns) {
        const leaf = parts.find((part) => ['eq', 'in', 'null'].includes(part.op) && covers(column, part));
        if (!leaf) break;
        used.push(leaf);
        several ||= valuesIn(leaf) > 1;
      }
      const exact = used.length, next = index.columns[exact];
      // An index for `date(created_at) = …` comes with a changed query, one that asks for a range of dates.
      const range = next && parts.find((part) => ((part.op === 'range' || part.op === 'prefix') && covers(next, part)) || (index.dates && part.expr && same(next, part.column)));
      if (range) used.push(range);
      const sorted = order.length > 0 && !several && sorts(index, exact, order, parts);
      if (!used.length && !sorted) return null;
      const held = index.where ? parts.filter((part) => wantedBy(index).some((item) => isSame(part, item))) : []; // the index only holds such rows
      const read = used.length ? matches(table, rows, [...used, ...held], [], runs) : held.length ? scans * matches(table, rows, held, [], 1) : all, left = parts.filter((part) => !used.includes(part) && !held.includes(part));
      const found = !order.length || sorted ? early(read, left, runs) : read;
      return { how: 'index', index, used, sorted, read: Math.max(runs, found), early: found < read || (sorted && !used.length && stop !== null) };
    }

    // MATCH in MySQL and $text in MongoDB refuse to run without their index, so it must be there.
    const sure = leaves.find((leaf) => leaf.sure), found = sure && matches(table, rows, [sure], [], runs);
    if (sure) options.push({ how: 'index', index: null, used: [sure], read: Math.max(runs, order.length || sure.how === 'match' ? found : early(found, leaves.filter((leaf) => leaf !== sure), runs)) });
    if (nearest?.sure) options.push(inOrder(null));
    let gaps = null; // the sides of an OR that keep it from using indexes
    if (table) { // a table that the project does not describe only has the indexes of a what-if change
      for (const index of table.indexes) { const found = throughIndex(index, leaves); if (found) options.push(found); }
      for (const branches of choices) {
        const ways = branches.map((branch) => table.indexes.map((index) => throughIndex(index, [...branch, ...leaves])).filter((way) => way?.used.some((leaf) => branch.includes(leaf))).sort((a, b) => a.read - b.read)[0]);
        if (ways.every(Boolean)) options.push({ how: 'index', index: ways[0].index, several: true, used: ways.flatMap((way) => way.used), read: ways.reduce((sum, way) => sum + way.read, 0) });
        else if (branches.every((branch) => branch.some((leaf) => isNarrow(table, leaf)))) gaps ??= branches.filter((_, i) => !ways[i]);
      }
    }
    // A table that is smaller than the limit is read whole either way. The index still gets the credit, because it helps from there on.
    const best = options.reduce((a, b) => (b.read < a.read || (b.read === a.read && a.how === 'scan' && (b.used?.length || b.early)) ? b : a));
    const part = { table: id, key: relation.key, rows, runs, total, leaves, order, stop, gaps, isByKey: uniqueRows(table, leaves) !== null, ...best, maybe: 0 };
    if (best.how === 'scan') part.partial = table?.indexes.find((index) => index.where && !fits(index, leaves) && leaves.some((leaf) => isNarrow(table, leaf) && covers(index.columns[0], leaf))) || null;
    // Nothing in the project says which indexes this table has, so a full read may or may not happen. An index that is
    // tried out does not take away the ones that may be there.
    if (id && !table?.known && (best.how !== 'scan' || best.read > runs * 10)) {
      const helped = leaves.filter((leaf) => ['eq', 'in', 'range', 'prefix'].includes(leaf.op)), usable = helped.length > 0 || (order.length > 0 && stop !== null && order.every((item) => item.column));
      if (part.isByKey) { if (best.how === 'scan' || total < best.read) Object.assign(part, { how: 'index', index: null, read: total }); }
      else if (usable) {
        const found = Math.max(runs, helped.length ? matches(table, rows, helped, [], runs) : all), left = leaves.filter((leaf) => !helped.includes(leaf));
        const guess = Math.max(runs, early(found, left, runs));
        if (best.how === 'scan' || guess < best.read) part.blind = true;
        if (unseen === 'exist' && part.blind) Object.assign(part, { how: 'index', index: null, maybe: best.read, read: Math.min(best.read, guess) });
      }
    }
    return part;
  }

  // --- Whole queries ---

  function limitsOf(query, key) {
    const { limit, offset } = query, isCount = Boolean(query.aggregate?.one && !query.group), isGrouped = Boolean(query.group || query.distinct || (query.aggregate && !query.aggregate.one));
    let most = limit ? limit.n ?? GUESS.limit : null;
    if (limited.has(key) && (most === null || most > 50)) most = 50;
    // A visitor who picks the page can ask for a late one, and the rows before it are read and dropped.
    const skip = !offset || continued.has(key) ? 0 : offset.n === null || offset.asked ? GUESS.page * (most ?? GUESS.limit) : offset.n;
    return { most, skip, isCount, isGrouped, stop: isCount || isGrouped || most === null || limit?.first ? null : most + skip };
  }

  /** Joined tables where every row finds one match keep the order and the limit of the first table. */
  const isPlainJoin = (relation) => relation.joins.length > 0 && !relation.semi && !relation.leaves.length && !relation.choices.length && !relation.query && (relation.left || uniqueRows(relation.info, relation.joins.map((join) => ({ column: join.column, op: 'eq' }))) !== null);

  function joinFrom(driver, found, { runs, scans, stop }) {
    const { relations, order } = found, parts = [], waiting = relations.filter((item) => item !== driver), joined = new Set([driver]);
    const isOwnOrder = order.every((item) => item.owner === driver), canStop = stop !== null && isOwnOrder && waiting.every(isPlainJoin);
    const total = nothing();
    let rows;
    function read(relation, leaves, options) {
      if (relation.query) {
        const inner = plan(relation.query, runs, scans);
        add(total, { ...inner, queries: 0, returned: 0 });
        parts.push(...inner.parts);
        return { ...inner, total: inner.returned, how: 'inner' };
      }
      const part = access(relation, leaves, options);
      add(total, { read: part.read, maybe: part.maybe });
      parts.push(part);
      return part;
    }
    const first = read(driver, driver.leaves, { runs, scans, order: isOwnOrder ? order : [], stop: canStop ? stop : null });
    rows = canStop && (!order.length || first.sorted) ? Math.min(first.total, runs * stop) : first.total;
    while (waiting.length) {
      const next = waiting.find((item) => item.joins.some((join) => joined.has(join.to))) || waiting[0], joins = next.joins.filter((join) => joined.has(join.to));
      waiting.splice(waiting.indexOf(next), 1);
      joined.add(next);
      const bound = joins.map((join) => ({ key: next.key, column: join.column, op: 'eq', values: Math.max(1, rows / runs), joined: true }));
      const part = read(next, [...next.leaves, ...bound], { runs, scans });
      rows = next.semi && !driver.semi ? Math.min(rows, part.total) : !joins.length || next.left ? Math.max(rows, part.total) : part.total;
    }
    return { total, parts, rows, start: first.total };
  }

  function plan(query, runs, scans = runs, key = '') {
    const found = prepare(query), { relations, checks } = found, { most, skip, isCount, isGrouped, stop } = limitsOf(query, key);
    const total = nothing(), parts = [];
    total.queries = scans;
    const include = (more) => { add(total, { ...more, queries: 0, returned: 0 }); parts.push(...more.parts); };
    if (query.action === 'insert') {
      if (query.conflict) total.read = runs; // looks for a row that is already there
      for (const sub of query.subs) include(plan(sub.query, runs, scans));
      return { ...total, parts, changed: runs };
    }
    if (!relations.length) { // `SELECT $1, unnest($2)` reads no table of its own
      for (const sub of query.subs) include(plan(sub.query, runs, scans));
      return { ...total, parts };
    }
    // Filters on the result of another query: `user_id IN (SELECT …)`.
    for (const relation of relations) for (const leaf of relation.leaves) {
      if (!leaf.query) continue;
      const inner = plan(leaf.query, runs, scans);
      leaf.values = Math.max(1, inner.returned / runs);
      include(inner);
    }
    const drivers = relations.filter((item) => !item.left), choices = (drivers.length ? drivers : relations.slice(0, 1)).map((driver) => joinFrom(driver, found, { runs, scans, stop }));
    // When two ways cost the same, the one that starts with fewer rows shows better which index is missing.
    const cost = ({ total: { read, maybe } }) => read + maybe, best = choices.reduce((a, b) => (cost(b) < cost(a) * 0.99 || (cost(b) <= cost(a) * 1.01 && b.start < a.start) ? b : a));
    let { rows } = best;
    const { fn, column } = query.aggregate || {}, only = relations.length === 1 ? relations[0] : null;
    if (isCount && (fn === 'min' || fn === 'max') && only?.info && !only.leaves.length && !only.choices.length && only.info.indexes.some((index) => same(index.columns[0], column))) {
      best.total.read = runs; // the first or last entry of an index
      Object.assign(best.parts[0], { how: 'index', read: runs, early: true, index: only.info.indexes.find((index) => same(index.columns[0], column)) });
    }
    add(total, { read: best.total.read, maybe: best.total.maybe });
    for (const part of best.parts) part.query ??= query; // a query inside this one has marked its own
    parts.push(...best.parts);
    for (const { query: inner, each } of checks) {
      // EXISTS looks up one row for each row found, or reads the other table once if that is less.
      const lookups = plan(inner, each ? Math.max(1, rows) : runs, scans);
      include(lookups);
    }
    if (query.action === 'delete') cascade(relations[0]?.table, rows, include, absentIn(query));
    if (query.action !== 'read') {
      for (const sub of query.subs) include(inside(sub, rows, runs, scans));
      return { ...total, returned: 0, parts, changed: rows, unsure: found.unsure };
    }
    rows = isCount ? runs : isGrouped ? groups(query, relations, rows, runs) : rows;
    total.returned = isCount ? runs : Math.max(0, Math.min(rows, most === null ? rows : runs * most, skip ? Math.max(runs * Math.min(most ?? rows, 1), rows - runs * skip) : rows));
    const direct = total.returned;
    for (const sub of query.subs) {
      const inner = inside(sub, direct, runs, scans);
      include(inner);
      if (sub.per !== 'row') total.returned += inner.returned; // UNION
    }
    if (query.include.length && !isCount) related(query.include, direct, runs, total, parts);
    return { ...total, parts, unsure: found.unsure, skip, most };
  }

  /** A query in the column list runs again for every row, unless it says nothing about that row. */
  function inside(sub, rows, runs, scans) {
    const isTied = sub.per === 'row' && prepare(sub.query).relations.some((relation) => relation.leaves.some((leaf) => leaf.outer));
    return isTied ? plan(sub.query, Math.max(1, rows)) : plan(sub.query, runs, scans);
  }

  /** How many different values a column holds. A lookup by one of them finds `share` of the table, so there are that many times fewer. */
  function different(table, { column, cut }) {
    if (cut) return CUTS[cut];
    const { values, type = '' } = columnOf(table, column) || {}, parent = parentOf(table, column);
    if (values || parent) return values || parent.rows;
    if (type === 'date') return CUTS.day;
    return column && (/time|date/i.test(type) || uniqueRows(table, [{ column, op: 'eq' }]) !== null) ? size : 1 / share;
  }
  /** One row per status, or at most one per matching row. */
  function groups({ group, each }, relations, rows, runs) {
    const parts = group ? (group.length ? group : [{ column: null }]) : each;
    if (!parts) return rows;
    const tableOf = ({ key, column }) => (relations.find((item) => (key ? same(item.key, key) : columnOf(item.info, column))) || relations[0])?.info;
    return Math.min(rows, runs * parts.reduce((total, part) => total * different(tableOf(part), part), 1));
  }

  /** Rows of other tables that an ORM loads with each result: `include: { posts: true }`. */
  function related(items, parents, runs, total, parts) {
    for (const item of items) {
      const table = tables.get(item.table), relation = { key: item.name, table: item.table, info: table, leaves: [], choices: [], joins: [] }, wanted = Math.max(1, parents);
      if (item.through) { // many to many: the table in between has an index on both sides
        const links = Math.max(wanted, size * Math.min(1, Math.max(share, wanted / size)));
        total.read += links * 2;
        total.queries += item.perRow || item.joined ? 0 : runs;
        total.returned += item.count ? 0 : links;
        parts.push({ table: item.table, key: item.name, rows: rowsOf(item.table), runs, total: links, leaves: [], order: [], how: 'index', index: null, read: links * 2, maybe: 0, include: item.name });
        related(item.include, links, runs, total, parts);
        continue;
      }
      const leaf = { key: item.name, column: item.child, op: 'eq', values: wanted / runs, joined: true };
      // Drizzle looks related rows up once for every result, so without an index it reads the table every time.
      const part = access(relation, [leaf], { runs, scans: item.perRow ? wanted : runs });
      part.include = item.name;
      parts.push(part);
      add(total, { read: part.read, maybe: part.maybe, queries: item.perRow || item.joined ? 0 : runs });
      const most = item.limit ? wanted * (item.limit.n ?? GUESS.limit) : Infinity, sent = item.count ? 0 : Math.min(part.total, most);
      total.returned += sent;
      related(item.include, sent, runs, total, parts);
    }
  }

  /** `DELETE FROM routes WHERE NOT EXISTS (… stops …)` only deletes rows that no stop points at. */
  const absentIn = (query) => new Set(query.filter.flatMap((node) => node?.all || [node]).flatMap((node) => node?.not?.exists?.relations.map((item) => item.table) || []));
  /** Before a row can go, the database looks for rows in other tables that point at it. */
  function cascade(id, removed, include, absent, seen = new Set()) {
    if (!id || seen.has(id) || seen.size > 4) return;
    seen.add(id);
    for (const table of tables.values()) for (const key of table.foreignKeys) {
      if (key.to !== id || key.isLoose || table.id === id || absent.has(table.id) || key.columns.length !== 1) continue;
      const relation = { key: table.id, table: table.id, info: table, leaves: [], choices: [], joins: [] }, wanted = Math.max(1, removed);
      const part = access(relation, [{ key: table.id, column: key.columns[0], op: 'eq', values: 1, joined: true }], { runs: wanted });
      part.cascade = key.cascade ? 'delete' : 'check';
      include({ ...nothing(), read: part.read, maybe: part.maybe, parts: [part] });
      if (key.cascade) cascade(table.id, part.total, include, absent, seen);
    }
  }

  // --- Whole routes ---

  /** What one query does at the current table size. */
  function answer(step, runs, scans) {
    let { query } = step;
    if (step.style === 'supabase' && query.action === 'read' && !query.limit && !query.aggregate) query = supabaseLimit(query);
    const found = plan(query, runs, scans, `${step.path}:${step.line}`);
    // Nobody knows how much a filter keeps that cannot be read. A full read is shown, but not counted.
    if (found.unsure) {
      found.maybe = Math.max(found.maybe, found.read, ...found.parts.slice(0, 1).map((part) => scans * part.rows));
      if (found.parts.some((part) => part.how === 'scan' && !part.early)) Object.assign(found, { read: 0, returned: 0 });
    }
    return found;
  }
  // Routes share many queries, so one answer serves them all. Whole answers are kept for the last table size, and only
  // the numbers for earlier ones.
  const whole = new Map(), brief = new Map(), sources = new Map(), changed = new Map();
  let isBrief = false;
  /** The rows of earlier queries that this one depends on, as in `id IN (the ids found above)`. */
  function given(query) {
    if (!sources.has(query)) sources.set(query, [...new Set([...JSON.stringify(query).matchAll(/"rows":(\d+)/g)].map(([, id]) => Number(id)))]);
    return sources.get(query).map((id) => { const from = results.get(id); return from ? `${from.returned}/${from.runs}` : ''; }).join();
  }
  /** Does one of the what-if changes have anything to do with this query? */
  function isChanged(step, place) {
    if (!changed.has(step.query)) changed.set(step.query, fixes.some((fix) => fix.kind === 'index' && (step.query.action === 'delete' || tablesOf(step.query).has(fix.table)))); // a delete also looks at tables that point here
    return changed.get(step.query) || limited.has(place) || continued.has(place);
  }
  function keep(kept, most) {
    if (!kept.has(size)) kept.set(size, new Map());
    if (kept.size > most) kept.delete(kept.keys().next().value);
    return kept.get(size);
  }
  function recall(step, runs, scans) {
    const place = `${step.path}:${step.line}`;
    if (base && !isChanged(step, place)) return base.lend(step, runs, scans, { size, results, isBrief });
    const kept = isBrief ? keep(brief, KEPT_SIZES) : keep(whole, 1), key = `${place} ${runs} ${scans} ${given(step.query)}`;
    if (!kept.has(step.query)) kept.set(step.query, new Map());
    const known = kept.get(step.query).get(key);
    if (known) return known;
    const { parts, ...found } = answer(step, runs, scans), { read, returned, queries, maybe } = found;
    kept.get(step.query).set(key, isBrief ? { read, returned, queries, maybe } : { ...found, parts });
    return kept.get(step.query).get(key);
  }
  function runStep(step, runs, scans, starts) {
    const result = { ...recall(step, runs, scans), runs, starts, skipped: false };
    results.set(step.id, result);
    return result;
  }
  const withLimit = new Map();
  const supabaseLimit = (query) => { if (!withLimit.has(query)) withLimit.set(query, { ...query, limit: { n: SUPABASE_MOST, standard: true } }); return withLimit.get(query); };

  /** `starts` is how often the loop around these queries starts, which is more than once inside another loop. */
  function walk(plan, steps, runs, scans, starts = 1) {
    const total = nothing();
    for (const node of plan) {
      if (node.step !== undefined) add(total, runStep(steps.get(node.step), runs, scans, starts));
      else if (node.loop) {
        const times = count(node.loop, GUESS.list), isJoined = batched.has(`${node.path}:${node.line}`);
        add(total, walk(node.body, steps, runs * times, isJoined ? scans : scans * times, runs));
      } else {
        const sides = node.either.map((side) => ({ side, total: walk(side, steps, runs, scans, starts) }));
        const worst = node.fails ? sides[0] : sides.reduce((a, b) => (b.total.read > a.total.read || (b.total.read === a.total.read && b.total.queries > a.total.queries) ? b : a));
        for (const { side } of sides) if (side !== worst.side) skip(side, node.fails ? 'failure' : 'choice');
        add(total, worst.total);
      }
    }
    return total;
  }
  /** Only the heaviest side of an `if` counts, and no `catch`. The other sides are shown, but marked with the reason. */
  function skip(plan, why) {
    for (const node of plan) {
      if (node.step !== undefined) results.get(node.step).skipped = why;
      else for (const inner of node.either || [node.body]) skip(inner, why);
    }
  }

  /** Everything one request to a route does when tables hold `rows` rows. */
  function estimate(route, rows) {
    size = rows;
    results = new Map();
    route.byId ??= new Map(route.steps.map((step) => [step.id, step]));
    const total = walk(route.plan, route.byId, 1, 1);
    return { ...total, level: levelOf(total), steps: results };
  }
  /** Only the sums, for places that show many routes at many sizes. */
  function sums(route, rows) {
    isBrief = true;
    const { read, returned, queries, maybe, level } = estimate(route, rows);
    isBrief = false;
    return { read, returned, queries, maybe, level };
  }
  /** Answers for another estimator, in the middle of its route. */
  function lend(step, runs, scans, state) {
    ({ size, results, isBrief } = state);
    const found = recall(step, runs, scans);
    isBrief = false;
    return found;
  }
  return Object.assign(estimate, { sums, lend, isNarrow: (id, leaf) => isNarrow(tables.get(id), leaf) });
}
