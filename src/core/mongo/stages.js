import { checkPath, isObject, sizeOf, tagOf } from './documents.js';

const query = new Set(['$all', '$and', '$elemMatch', '$eq', '$exists', '$gt', '$gte', '$in', '$lt', '$lte', '$ne', '$nin', '$nor', '$not', '$or', '$size', '$type']);
const accumulator = new Set(['$avg', '$max', '$min', '$sum']);
const pipeline = new Set(['$group', '$limit', '$match', '$project', '$skip', '$sort']);

function requireValid(ok, message) {
  if (!ok) throw new Error(message);
}

function parse(text, label) {
  requireValid(sizeOf(text) <= 16 * 1024, `Keep the ${label} under 16 KB.`);
  try { return JSON.parse(text); } catch { throw new Error(`Check the ${label} JSON. Use double quotes around keys and strings.`); }
}

function checkFilter(value, depth = 0) {
  requireValid(depth <= 24, 'The filter is nested too deeply.');
  if (depth && tagOf(value)) return;
  if (Array.isArray(value)) {
    for (const item of value) checkFilter(item, depth + 1);
  } else if (isObject(value)) {
    for (const [key, operand] of Object.entries(value)) {
      if (key.startsWith('$')) {
        requireValid(query.has(key), `${key} is not supported in filters.`);
        if (['$in', '$nin', '$all'].includes(key)) requireValid(Array.isArray(operand), key + ' needs an array.');
        if (['$or', '$and', '$nor'].includes(key)) requireValid(Array.isArray(operand) && operand.length && operand.every(isObject), key + ' needs an array of filters.');
        if (key === '$exists') requireValid(typeof operand === 'boolean', '$exists needs true or false.');
        if (key === '$size') requireValid(Number.isSafeInteger(operand) && operand >= 0, '$size needs a non-negative integer.');
      } else {
        checkPath(key);
        // Mingo otherwise reads $oid and $date as query operators.
        if (tagOf(operand)) value[key] = { $eq: operand };
      }
      checkFilter(operand, depth + 1);
    }
  } else if (typeof value === 'number') requireValid(Number.isFinite(value), 'Use finite numbers.');
}

function fieldReference(value) {
  return typeof value === 'string' && value.startsWith('$') && checkPath(value.slice(1));
}

function checkGroup(group) {
  requireValid(group._id === null || fieldReference(group._id), 'Use a field like "$status" or null as the group _id.');
  requireValid(Object.keys(group).length <= 11, 'Use at most 10 accumulators.');
  for (const [field, expr] of Object.entries(group)) {
    if (field === '_id') continue;
    requireValid(!checkPath(field).includes('.') && isObject(expr) && Object.keys(expr).length === 1, 'Give each group field one accumulator.');
    const [[op, value]] = Object.entries(expr);
    requireValid(accumulator.has(op) && (Number.isFinite(value) || fieldReference(value)), 'Use $sum, $avg, $min or $max on a field or number.');
  }
}

function checkStage(stage) {
  requireValid(isObject(stage) && Object.keys(stage).length === 1, 'Use one operator in each pipeline stage.');
  const [[op, value]] = Object.entries(stage);
  if (op === '$count') {
    requireValid(!checkPath(value).includes('.'), 'Use a single field name for $count.');
    return;
  }
  requireValid(pipeline.has(op), `${op} is not supported in pipelines.`);
  if (op === '$limit' || op === '$skip') {
    requireValid(Number.isSafeInteger(value) && value >= (op === '$limit' ? 1 : 0), `Check the integer for ${op}.`);
    return;
  }
  requireValid(isObject(value), `${op} needs a JSON object.`);
  if (op === '$match') return checkFilter(value);
  if (op === '$group') return checkGroup(value);
  const values = op === '$sort' ? [1, -1] : [0, 1, false, true];
  requireValid(Object.keys(value).length > 0, op + ' needs at least one field.');
  for (const [key, direction] of Object.entries(value)) {
    checkPath(key);
    requireValid(values.includes(direction), `Use ${values.join(' or ')} for ${op}.`);
  }
}

function findStages({ text, sort, projection, limit }) {
  const stages = [{ $match: parse(text, 'filter') }];
  if (sort?.trim()) stages.push({ $sort: parse(sort, 'sort') });
  if (limit?.trim()) stages.push({ $limit: Number(limit) });
  if (projection?.trim()) stages.push({ $project: parse(projection, 'projection') });
  return stages;
}

/** The worker and the API accept exactly the same read-only subset. */
export function queryStages(request) {
  const stages = request.mode === 'pipeline' ? parse(request.text, 'pipeline') : findStages(request);
  requireValid(Array.isArray(stages) && stages.length <= 20, 'Enter an array of up to 20 pipeline stages.');
  stages.forEach(checkStage);
  return stages;
}
