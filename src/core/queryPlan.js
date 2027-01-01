import { MAX_FILE_BYTES } from './ignoreRules.js';

const number = (value) => Number.isFinite(value) && value >= 0 ? value : null;
const name = (value) => typeof value === 'string' ? value.slice(0, 160) : '';
const array = (value) => Array.isArray(value) ? value : [];
const identifier = /^[A-Za-z_][\w.]*$/;

function pgFields(node) {
  const expression = name(node.Filter).replace(/'(?:[^']|'')*'/g, '');
  const columns = [...expression.matchAll(/(?:^|[(\s])([a-z_][\w.]*)\s*(?:[<>=]|IS\s|LIKE\s)/gi)].map((m) => m[1].split('.').at(-1));
  return [...new Set([...columns, ...array(node['Sort Key']).map(name).filter((s) => identifier.test(s))])].slice(0, 4);
}

function mongoFields(node) {
  return [node.filter, node.sortPattern, node.keyPattern].flatMap((v) => Object.keys(v || {}).filter((s) => identifier.test(s))).slice(0, 4);
}

function describe(node) {
  const { stage, fields, rows, removed, loops, index, spill, documents } = node;
  const keys = fields.length ? fields.join(', ') : 'the filter fields';
  const work = ((rows || 0) + (removed || 0)) * (loops ?? 1);
  const notes = [];
  if (/seq scan|collscan/i.test(stage)) {
    notes.push('Reads the table or collection directly. This may be efficient for small inputs or broad matches.');
    if (fields.length || removed > 0 || documents > rows) notes.push('Review an index on ' + keys + ' if the filter is selective.');
  } else if (index || /index|ixscan|ixseek/i.test(stage)) notes.push('Uses an index' + (index ? ' named ' + index : '') + '. Compare entries visited with results returned.');
  if (/sort/i.test(stage)) notes.push('Reorders incoming rows. Review whether an index on ' + (fields.length ? keys : 'the sort keys') + ' can supply this order.');
  if (/join|nested loop|^nlj$|lookup/i.test(stage)) notes.push('Combines inputs. Check join key indexes and how often the inner input runs.');
  if (spill) notes.push('This operation used disk. Check whether a narrower input or earlier filter helps.');
  if (loops > 10) notes.push('Repeated ' + loops + ' times. Check the total work across loops.');
  if (node.estimate > 0 && rows !== null && (rows > node.estimate * 10 || rows * 10 < node.estimate)) notes.push('Actual rows differ substantially from the estimate. Review statistics and filter assumptions.');
  const review = spill || loops > 10 || work >= 10000 || documents >= 10000 || removed > 1000 || /seq scan|collscan|sort|join|nested loop|^nlj$|lookup/i.test(stage);
  return { ...node, notes, review };
}

function childrenOf(node) {
  return [node.inputStage, node.outerStage, node.innerStage, node.thenStage, node.elseStage, ...array(node.inputStages),
    ...array(node.shards).map((shard) => shard?.executionStages || shard?.winningPlan?.queryPlan || shard?.winningPlan || shard)].filter(Boolean);
}

export function parseQueryPlan(text, engine) {
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw new Error('Use a plan up to 500 KB.');
  let doc;
  try { doc = JSON.parse(text); } catch { throw new Error('Paste a valid JSON explain plan.'); }
  const pg = engine === 'PostgreSQL';
  if (pg) {
    if (Array.isArray(doc) && doc.length === 1) doc = doc[0];
    if (doc?.['QUERY PLAN']) doc = doc['QUERY PLAN'];
    if (Array.isArray(doc) && doc.length === 1) doc = doc[0];
  }
  const cursor = array(doc?.stages).find((step) => step?.$cursor)?.$cursor;
  const source = cursor || doc, stats = source?.executionStats, winner = source?.queryPlanner?.winningPlan;
  const root = pg ? doc?.Plan || doc : stats?.executionStages || winner?.queryPlan || winner || doc;
  let count = 0;
  const indexes = new Set();
  function visit(raw, depth) {
    if (++count > 500 || depth > 40) throw new Error('Compare a smaller plan (up to 500 nodes and 40 levels).');
    const stage = name(pg ? raw?.['Node Type'] : raw?.stage);
    if (!stage) throw new Error('Expected a ' + engine + ' plan with named stages.');
    const index = name(pg ? raw['Index Name'] : raw.indexName);
    if (index) indexes.add(index);
    const fields = pg ? pgFields(raw) : mongoFields(raw);
    if (!pg && !fields.length && /collscan/i.test(stage)) fields.push(...mongoFields({ filter: source?.queryPlanner?.parsedQuery }));
    const node = {
      stage, index, fields, relation: name(pg ? raw['Relation Name'] : raw.collectionName),
      rows: number(pg ? raw['Actual Rows'] : raw.nReturned), estimate: number(raw['Plan Rows']),
      removed: number(raw['Rows Removed by Filter']), loops: number(raw['Actual Loops']),
      cost: number(raw['Total Cost']), milliseconds: number(pg ? raw['Actual Total Time'] : raw.executionTimeMillisEstimate),
      documents: number(raw.docsExamined), keys: number(raw.keysExamined),
      spill: raw['Sort Space Type'] === 'Disk' || raw.usedDisk === true,
      children: (pg ? array(raw.Plans) : childrenOf(raw)).map((child) => visit(child, depth + 1)),
    };
    return describe(node);
  }
  const tree = visit(root, 1);
  const metrics = pg ? { 'Execution ms': number(doc['Execution Time']), 'Planner cost': tree.cost, 'Estimated rows': tree.estimate, 'Returned rows': tree.rows } :
    { 'Execution ms': number(stats?.executionTimeMillis), 'Documents examined': number(stats?.totalDocsExamined) ?? tree.documents,
      'Keys examined': number(stats?.totalKeysExamined) ?? tree.keys, 'Returned documents': number(stats?.nReturned) ?? tree.rows };
  return { engine, tree, metrics, count, indexes: [...indexes], cursor: !!cursor };
}

export function comparePlans(before, after) {
  if (before.engine !== after.engine) throw new Error('Compare plans for the same database engine.');
  return Object.entries(before.metrics).map(([label, a]) => {
    const b = after.metrics[label];
    return { label, before: a, after: b, change: a === null || b === null ? null : Number((b - a).toFixed(4)) };
  });
}
