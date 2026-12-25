import { GUESS, levelBy, MAX_ROWS } from './estimate.js';
import { isWorkedOut, searchKind } from './sql.js';

// Says in plain words what a query does and why it reads so much. Names of tables and columns stand between
// backticks, so the screen can set them in code type and a copied report stays valid Markdown.

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }), short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const fullNumber = (value) => (value >= 1e9 ? `${short.format(value).replace('B', ' billion').replace('T', ' trillion')}` : whole.format(Math.round(value)));
export const shortNumber = (value) => short.format(Math.round(value));
export const plural = (count, word, more = `${word}s`) => `${fullNumber(count)} ${Math.round(count) === 1 ? word : more}`;
const code = (name) => `\`${name}\``;
const sentence = (words, last = 'and') => { const items = [...new Set(words)]; return items.length > 1 ? `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1)}` : items[0] || ''; };
const list = (names, last) => sentence(names.map(code), last);
/** A CASE stands for a value that is worked out, so its column says more than the word `case`. */
const nameOf = ({ expr, column }) => (expr && expr !== 'case' ? expr : column);
/** What a query groups by: `status`, or a day when it cuts up a date. */
const parts = (group) => sentence(group.map(({ column, cut }) => (cut && cut !== 'case' ? cut : column && code(column))).filter(Boolean));
const DATE = /(?:_at|At|_on|On|date|Date|time|Time|created|updated|due)$/;

/** Every column a filter mentions, and whether they are choices (`or`). */
function columnsIn(nodes) {
  const names = [];
  (function visit(items) {
    for (const node of items) {
      if (!node) continue;
      visit(node.all || node.any || (node.not ? [node.not] : []));
      if (node.op && node.column && !node.to) names.push(node.expr && node.expr.length < 40 && !node.expr.includes('?') ? node.expr : node.column);
    }
  })(nodes);
  return { names, isChoice: nodes.length === 1 && Boolean(nodes[0]?.any) };
}
const tablesIn = (query) => query.relations.flatMap((item) => (item.table ? [item.table] : item.query ? tablesIn(item.query) : []));
/** Tables that a filter only looks into: `WHERE NOT EXISTS (SELECT 1 FROM stops …)`. */
const checkedIn = (nodes) => nodes.flatMap((node) => (!node ? [] : node.exists || node.sub ? tablesIn(node.exists || node.sub) : checkedIn(node.all || node.any || (node.not ? [node.not] : []))));

/** One line about a query, such as "List `posts` by `author_id`, newest first, up to 20". `isOne` is set when a unique key finds one row. */
export function queryTitle(query, isOne = false) {
  const [main = 'a table', ...joined] = [...new Set(tablesIn(query))], { names, isChoice } = columnsIn(query.filter);
  const checked = checkedIn(query.filter), by = names.length ? ` by ${list(names, isChoice ? 'or' : 'and')}` : checked.length ? `, checked against ${list(checked)}` : '', withOthers = joined.length ? ` with ${list(joined)}` : '';
  if (query.action === 'insert') return query.conflict ? `Add or update a row in ${code(main)}` : `Add to ${code(main)}`;
  if (query.action === 'update') return `Update ${code(main)}${by || ', every row'}`;
  if (query.action === 'delete') return `Delete from ${code(main)}${by || ', every row'}`;
  if (query.group) return `Group ${code(main)}${withOthers}${parts(query.group) && ` by ${parts(query.group)}`}${query.limit ? `, ${upTo(query.limit)}` : ''}`;
  if (query.aggregate?.one) {
    const { fn, column } = query.aggregate, calc = { sum: 'Add up', avg: 'Average', min: 'Find the lowest', max: 'Find the highest' }[fn];
    return `${calc && column ? `${calc} ${code(column)} in` : 'Count'} ${code(main)}${withOthers}${by}`;
  }
  const { limit, order } = query;
  if ((limit?.n === 1 && !limit.asked) || (isOne && !joined.length)) return `Find one of ${code(main)}${withOthers}${by}${order.length && limit && !limit.first ? `, ${sorting(order)}` : ''}`;
  const most = !limit || limit.standard ? '' : `, ${upTo(limit)}`;
  return `${query.each ? `List each different ${parts(query.each)} in` : 'List'} ${code(main)}${withOthers}${by}${order.length ? `, ${sorting(order)}` : ''}${query.offset ? ', page by page' : ''}${most}`;
}
const upTo = (limit) => (limit.asked ? `up to ${limit.n ?? GUESS.limit} or as many as asked for` : limit.n === null ? 'with a limit' : `up to ${fullNumber(limit.n)}`);
function sorting(order) {
  const [first] = order;
  if (first.chosen) return 'sorted by a column that is chosen elsewhere';
  if (first.random) return 'in random order';
  if (first.related) return `sorted by ${code(first.related)}`;
  if (first.near) return `the ${first.desc ? 'farthest' : 'closest'}${first.column ? ` ${code(first.column)}` : ''} first`;
  if (isWorkedOut(first)) return 'sorted by a calculated value';
  return DATE.test(first.column) ? (first.desc ? 'newest first' : 'oldest first') : `sorted by ${code(nameOf(first))}`;
}

/** Says why a loop repeats, from what is known about the list it goes through. */
function loopText(loop, { runs, starts }, steps) {
  const { size } = loop, again = starts > 1 ? ` The loop itself starts ${plural(starts, 'time')}.` : '', times = `${size.most ? 'up to ' : ''}${plural(runs, 'time')}`, at = `line ${loop.line}`;
  if (size.repeats) return `Repeats until it is done (loop on ${at}). One round is counted, because the code does not say how many it takes.${again}`;
  if (size.tries) return `Tries up to ${plural(size.fixed, 'time')} and stops once it works (loop on ${at}). One try is counted.${again}`;
  if (size.rows !== undefined && steps.has(size.rows)) return `Runs ${times}, once for each row of ${code(tablesIn(steps.get(size.rows).query)[0] || 'the list')} loaded before (loop on ${at}).`;
  if (size.request) return `Runs once for each item the visitor sends (loop on ${at}). ${GUESS.list} are assumed.${again}`;
  if (size.fixed !== undefined) return `Runs ${times} (loop on ${at}).`;
  return `Runs once for each item of a list (loop on ${at}). ${GUESS.list} are assumed.${again}`;
}

const LOOKS_FOR = { text: 'Looks for text anywhere in', words: 'Searches the words in', entries: 'Looks for entries inside', places: 'Compares places in' };
const indexName = (index) => `(${index.columns.map(code).join(', ')})`;
const isBig = (value) => value > 1000;

/** Why one table of a query costs what it costs. */
function partReason(part, query, isNarrow) {
  const own = part.leaves.filter((leaf) => leaf.column), isPlain = !own.some((leaf) => isNarrow(part.table, leaf)), sides = (isPlain && part.gaps?.flat().filter((leaf) => leaf.column && isNarrow(part.table, leaf))) || [];
  const table = code(part.table), leaves = [...own, ...sides], narrow = leaves.filter((leaf) => isNarrow(part.table, leaf));
  const wanted = list((narrow.length ? narrow : leaves).map((leaf) => leaf.column), sides.length ? 'or' : 'and'), times = part.runs > 1 && !part.cascade ? ' each time' : '';
  if (part.how === 'scan' && !part.early) {
    const every = `every row of ${table} is read${times}`;
    if (part.cascade) return { tone: 'bad', text: `Before a row can go, the database looks for rows of ${table} that point at it. ${wanted} has no index, so ${every}.` };
    if (part.include) return { tone: 'bad', text: `Also loads ${table} for the results. ${wanted} has no index, so ${every}.` };
    if (leaves.some((leaf) => leaf.joined)) return { tone: 'bad', text: `Joins ${table} on ${list(leaves.filter((leaf) => leaf.joined).map((leaf) => leaf.column))}, and ${every}.` };
    const hidden = narrow.find((leaf) => leaf.expr);
    if (narrow.length && narrow.every((leaf) => leaf.how === 'any')) return { tone: 'bad', text: `Looks inside ${wanted} with = ANY(…), a form that skips every index, so ${every}.` };
    if (narrow.length && narrow.every((leaf) => leaf.op === 'search')) return { tone: 'bad', text: `${LOOKS_FOR[searchKind(narrow[0].how)]} ${wanted}, which an ordinary index cannot do, so ${every}.` };
    if (hidden) return { tone: 'bad', text: `Compares ${code(hidden.expr)} instead of the column itself, so an index on ${code(hidden.column)} does not help and ${every}.` };
    if (narrow.length) return { tone: 'bad', text: `${part.partial ? `The index on ${indexName(part.partial)} only covers some rows, and this query does not say that it wants those` : `No index on ${wanted}`}, so ${every}${query.limit?.n === 1 ? '' : ` to find ${plural(part.total / part.runs, 'match', 'matches')}`}.` };
    if (part.order.some((item) => item.chosen) && part.stop !== null) return { tone: 'bad', text: `Sorts by a column that is chosen elsewhere. Without an index on that column, ${every} before the limit applies.` };
    const related = part.order.find((item) => item.related), nearest = part.order.find((item) => item.near);
    if (part.order.some((item) => item.random) && part.stop !== null) return { tone: 'bad', text: `Puts the table in random order, so ${every}. Picking a few random ids avoids that.` };
    if (related && part.stop !== null) return { tone: 'bad', text: `Sorts by something in ${code(related.related)}, so ${every} before the limit applies.` };
    if (nearest && part.stop !== null) return { tone: 'bad', text: `Looks for the ${nearest.desc ? 'farthest' : 'closest'} ${code(nearest.column)} without an index for that, so ${every} before the limit applies.` };
    if (part.order.some(isWorkedOut) && part.stop !== null) return { tone: 'bad', text: `Sorts by a calculated value, so ${every} before the limit applies.` };
    if (part.order.length && part.stop !== null) return { tone: 'bad', text: `Sorts by ${list(part.order.map(nameOf))} without an index, so ${every} before the limit applies.` };
    if (query.aggregate) return { tone: 'bad', text: `${query.group ? 'Grouping' : query.aggregate.fn === 'count' ? 'Counting' : 'This'} goes through the whole table, so ${every}. Keeping a stored total avoids that.` };
    if (query.distinct) return { tone: 'bad', text: `Finding the different ones goes through the whole table, so ${every}.` };
    if (leaves.length || part.order.length) return { tone: 'bad', text: leaves.length ? `Filters by ${wanted}, which many rows share, so ${every}.` : `Sorts the whole table, so ${every}.` };
    return { tone: 'bad', text: query.limit ? `The limit applies too late to help, so ${every}.` : query.filter.some(Boolean) ? `No index fits its filter, so ${every}.` : `No filter and no limit, so ${every}.` };
  }
  if (part.blind) return { tone: 'info', text: `This project does not describe ${table}, so its indexes cannot be seen. Without one on ${wanted || list(part.order.map((item) => item.column))}, every row would be read.` };
  if (part.near && part.early) return { tone: isBig(part.read) ? 'warn' : 'ok', text: `${part.index ? `The index on ${indexName(part.index)}` : 'A search index'} leads to the closest rows first, so it stops after ${plural(part.read, 'row')}.` };
  if (part.early && (part.how !== 'index' || part.index)) return { tone: isBig(part.read) ? 'warn' : 'ok', text: part.how === 'index' ? `Reads the index on ${indexName(part.index)} in order and stops after ${plural(part.read, 'row')}.` : `Stops after ${plural(part.read, 'row')}, because any rows will do.` };
  if (part.how !== 'index') return null;
  const isKey = part.index?.unique || part.index?.primary || !part.index, reads = plural(part.read, 'row');
  if (part.cascade) return isBig(part.read) ? { tone: 'warn', text: `Also ${part.cascade === 'delete' ? 'deletes' : 'checks'} ${reads} of ${table} that point here.` } : null;
  if (part.include) return { tone: isBig(part.read) ? 'warn' : 'ok', text: `Also loads ${plural(part.total, 'row')} of ${table} for the results, through an index.` };
  if (part.several) return { tone: isBig(part.read) ? 'warn' : 'ok', text: `Uses an index for each side of the choice: ${reads}.` };
  if (isKey && part.read <= part.runs * 1.01) return { tone: 'ok', text: `Finds ${table} by a unique key.` };
  return { tone: isBig(part.read) ? 'warn' : 'ok', text: part.index ? `The index on ${indexName(part.index)} leads to ${reads} of ${table}.` : `Finds ${reads} of ${table}.` };
}

/** The loop around each query, the innermost one. */
function loopsByStep(plan, loop = null, found = new Map()) {
  for (const node of plan) {
    if (node.step !== undefined) { if (loop) found.set(node.step, loop); } else if (node.loop) loopsByStep(node.body, { size: node.loop, path: node.path, line: node.line }, found);
    else for (const side of node.either) loopsByStep(side, loop, found);
  }
  return found;
}
/** What explainStep() has to know about the rest of the route. */
export const contextOf = (route, estimate) => ({ loops: loopsByStep(route.plan), steps: new Map(route.steps.map((step) => [step.id, step])), isNarrow: estimate.isNarrow });

/** Everything worth saying about one query of a route at the chosen table size, the worst first. `part` says which of the tables it reads a reason is about. */
export function explainStep(step, result, { loops, steps, isNarrow }) {
  const { query } = step, loop = loops.get(step.id), reasons = [];
  if (result.unsure) return [{ tone: 'info', text: `Its filter could not be read from the code, so it ${!result.read ? 'is not counted' : result.parts.some((part) => part.early) ? 'may read more than this' : 'may read less than this'}.` }];
  if (result.skipped) reasons.push({ tone: 'info', text: result.skipped === 'failure' ? 'Only runs when something goes wrong, so it is not counted.' : 'Only one side of this choice runs. The other side reads at least as much, so that one is counted.' });
  if (loop) reasons.push({ tone: result.runs > 1000 ? 'bad' : result.runs > 20 ? 'warn' : 'info', text: loopText(loop, result, steps) });
  result.parts.forEach((part, i) => { const reason = partReason(part, part.query || query, isNarrow); if (reason && !reasons.some((other) => other.text === reason.text)) reasons.push({ ...reason, part: i }); });
  if (query.action === 'read' && !query.aggregate?.one) {
    if (result.most === null && isBig(result.returned) && !findsOne(step, result)) reasons.push({ tone: 'bad', text: `No limit, so ${result.runs > 1 ? 'all matches come' : `all ${plural(result.returned, query.group ? 'group' : 'row')} come`} back.` });
    if (query.limit?.asked) reasons.push({ tone: 'warn', text: `The visitor picks the limit, and nothing stops a very large one. ${fullNumber(query.limit.n ?? GUESS.limit)} is assumed.` });
    else if (query.limit?.n === null) reasons.push({ tone: 'info', text: `The size of its limit could not be read from the code. ${GUESS.limit} is assumed.` });
    if (query.limit?.standard) reasons.push({ tone: 'info', text: 'No limit is written here. Supabase stops at 1,000 rows by default.' });
    if (result.skip > 0) reasons.push({ tone: 'warn', text: `Skipped rows are read too. Page ${query.offset.n === null || query.offset.asked ? `${GUESS.page} is assumed, which` : 'after page, this'} skips ${result.skip > result.read / result.runs ? 'up to ' : ''}${plural(result.skip, 'row')}.` });
  }
  if (query.action === 'insert') reasons.push({ tone: 'ok', text: query.conflict ? 'Looks up the row that may already be there by a unique key.' : 'Adding rows reads none.' });
  if (query.open) reasons.push({ tone: 'info', text: 'Part of this query is put together elsewhere and could not be read, so it may do less than this.' });
  const rank = { bad: 0, warn: 1, info: 2, ok: 3 };
  return reasons.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/**
 * The queries that stay light while another one makes their route heavy. They need no explanation. What counts is a
 * million rows, so the answer stays the same while the slider moves.
 */
export function harmlessSteps(route, estimate) {
  const { level, steps } = estimate(route, MAX_ROWS), context = contextOf(route, estimate);
  const calm = route.steps.filter((step) => explainStep(step, steps.get(step.id), context).every(({ tone }) => tone === 'ok'));
  return new Set(level && calm.length < route.steps.length ? calm.map((step) => step.id) : []);
}

/** The sentence above the routes. `levels` counts the light ones, those getting heavy and the heavy ones. */
export function verdict(rows, [light, medium, heavy], tried = 0) {
  const all = light + medium + heavy, start = `With ${tried ? `${plural(tried, 'fix', 'fixes')} on and ` : ''}${fullNumber(rows)} rows in every table`, are = (count) => (count === 1 ? 'is' : 'are');
  if (!heavy && !medium) return `${start}, ${all === 1 ? 'this route' : 'every route'} is light.`;
  const most = heavy || medium;
  return `${start}, ${most} of ${plural(all, 'route')} ${are(most)} ${heavy ? 'heavy' : 'getting heavy'}${heavy && medium ? ` and ${medium} ${are(medium)} getting heavy` : ''}.`;
}

/** What makes a route heavier than its rows alone would, if anything does. */
export function otherLoad(total) {
  const read = levelBy('read', total.read);
  if (levelBy('queries', total.queries) > read) return plural(total.queries, 'query', 'queries');
  return levelBy('returned', total.returned) > read ? `${fullNumber(total.returned)} sent back` : '';
}

/** What a fix does for one route, or for the one it helps most, at a million rows: `{ id, from, to, unit }`. Nothing for an index that may already be there. */
export function fixEffect(fix, routeId) {
  const [key, unit] = { batch: ['queries', 'queries'], limit: ['returned', 'rows sent back'] }[fix.kind] || ['read', 'rows read'];
  const best = fix.routes.find(({ id }) => id === routeId) || fix.routes.reduce((a, b) => (b[key][0] - b[key][1] > a[key][0] - a[key][1] ? b : a)), [from, to] = best[key];
  return from > to ? { id: best.id, from: fullNumber(from), to: fullNumber(to), unit } : null;
}

/** Whether a query looks for one row by a unique key, so that it finds one whatever the size of the table. */
const findsOne = ({ query }, { unsure, returned, runs, parts: [part] }) => query.action === 'read' && !unsure && returned <= runs * 1.001 && Boolean(part?.isByKey);
/** A title for each query of a route. */
export function stepTitles(route, estimate) {
  const { steps } = estimate(route, MAX_ROWS);
  return new Map(route.steps.map((step) => { return [step.id, queryTitle(step.query, findsOne(step, steps.get(step.id)))]; }));
}

const KINDS = { page: 'Page', action: 'Action', function: 'Function' };
/** `GET` for a route, and `Function` for code that no route calls. */
export const kindOf = (route) => KINDS[route.kind] || route.method;

/** The suggestions as Markdown, ready to paste into an issue or hand to a coding agent. */
export function fixReport(name, model, fixes, estimate) {
  const totals = model.routes.filter((route) => route.steps.length).map((route) => ({ route, total: estimate(route, MAX_ROWS) })), heavy = totals.filter(({ total }) => total.level === 2).sort((a, b) => b.total.read - a.total.read);
  const lines = [`# Growth Lab: ${name}`, '', `Estimated rows read per request once every table holds ${fullNumber(MAX_ROWS)} rows. These are row counts, not times.`, '',
    `${heavy.length} of ${plural(totals.length, 'route')} ${heavy.length === 1 ? 'gets' : 'get'} heavy.`, '', '## What to change', ''];
  fixes.forEach((fix, i) => {
    lines.push(`${i + 1}. **${fix.title}** (helps ${plural(fix.routes.length, 'route')})`, '', `   ${fix.path ? `${code(`${fix.path}:${fix.line}`)}. ` : ''}${[fix.where, ...fix.notes].join(' ')}`, '', '   ```', ...fix.code.split('\n').map((line) => `   ${line}`), '   ```', '');
  });
  if (!fixes.length) lines.push('Nothing to change.', '');
  lines.push('## Heavy routes', '', '| Route | Rows read | Rows sent back | Queries |', '| --- | ---: | ---: | ---: |', ...heavy.map(({ route, total }) => `| ${code(`${kindOf(route)} ${route.path}`)} | ${fullNumber(total.read)} | ${fullNumber(total.returned)} | ${fullNumber(total.queries)} |`), '');
  return lines.join('\n');
}

