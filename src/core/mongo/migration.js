import { checkPath, isObject, kindOf, tagOf, valueKey } from './documents.js';

function migrationPath(text) {
  const parts = checkPath(text.trim()).split('.');
  if (parts[0] === '_id') throw new Error('The _id field is immutable. Choose another field.');
  return parts;
}

function locate(doc, path, create = false) {
  let parent = doc;
  for (const part of path.slice(0, -1)) {
    if (!Object.hasOwn(parent, part)) {
      if (!create) return { missing: true };
      parent[part] = {};
    }
    parent = parent[part];
    if (!isObject(parent) || tagOf(parent)) return { blocked: part };
  }
  const key = path.at(-1);
  return { parent, key, missing: !Object.hasOwn(parent, key) };
}

function convert(value, type) {
  if (type === kindOf(value)) return value;
  if (type === 'string' && ['boolean', 'number'].includes(typeof value)) return String(value);
  if (type === 'boolean') {
    if ([1, 'true', '1'].includes(value)) return true;
    if ([0, 'false', '0'].includes(value)) return false;
  }
  if (type === 'number' && typeof value === 'string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value.trim())) {
    const number = Number(value);
    if (Number.isFinite(number) && (!Number.isInteger(number) || Number.isSafeInteger(number))) return number;
  }
  return undefined;
}

function changeDocument(before, action, source, destination, type) {
  const from = locate(before, source);
  if (from.blocked) return { status: 'conflict', reason: `${from.blocked} is not an object.` };
  if (from.missing) return { status: 'missing', reason: 'The source field is missing.' };
  const value = from.parent[from.key];
  const after = structuredClone(before);
  const own = locate(after, source);
  if (action === 'convert') {
    const result = convert(value, type);
    if (result === undefined) return { status: 'conflict', reason: `Cannot convert this value to ${type}.` };
    if (result === value) return { status: 'unchanged', reason: `Already a ${type}.` };
    own.parent[own.key] = result;
  } else {
    if (action === 'rename') {
      const target = locate(after, destination, true);
      if (target.blocked) return { status: 'conflict', reason: `${target.blocked} is not an object.` };
      if (!target.missing) return { status: 'conflict', reason: 'The destination already exists.' };
      target.parent[target.key] = own.parent[own.key];
    }
    delete own.parent[own.key];
  }
  return { status: 'changed', after };
}

/** Run one operation on a copy. A conflict never partially applies a move. */
export function previewMigration(documents, { action, field, target, type }) {
  if (!['rename', 'remove', 'convert'].includes(action)) throw new Error('Choose a migration operation.');
  if (action === 'convert' && !['number', 'string', 'boolean'].includes(type)) throw new Error('Choose a supported type.');
  const source = migrationPath(field);
  const destination = action === 'rename' ? migrationPath(target) : null;
  const from = source.join('.'), to = destination?.join('.');
  if (to && ((from + '.').startsWith(to + '.') || (to + '.').startsWith(from + '.'))) {
    throw new Error('The two paths must be different and neither can contain the other.');
  }
  const counts = { changed: 0, missing: 0, conflict: 0, unchanged: 0 };
  const ids = new Set();
  let canExportScript = true;
  const rows = documents.map((before, index) => {
    const id = valueKey(before._id);
    if (!['string', 'number', 'objectId'].includes(kindOf(before._id)) || ids.has(id)) canExportScript = false;
    ids.add(id);
    const result = changeDocument(before, action, source, destination, type);
    counts[result.status]++;
    return { index, before, after: before, ...result };
  });
  return { rows, counts, action, from, to, type, canExportScript: canExportScript && counts.changed > 0 };
}

/** Only changed, uniquely addressable documents. No writes unless the reviewed file is explicitly edited. */
export function migrationScript(collection, preview) {
  if (!preview.canExportScript) throw new Error('Script export needs changes and unique IDs.');
  const { rows, action, from, to } = preview;
  const operations = rows.filter((row) => row.status === 'changed').map(({ before, after }) => {
    const filter = { _id: before._id, $expr: { $eq: ['$$ROOT', { $literal: before }] } };
    const update = {};
    if (action !== 'convert') update.$unset = { [from]: '' };
    if (action !== 'remove') {
      const target = locate(after, (to || from).split('.'));
      update.$set = { [to || from]: target.parent[target.key] };
    }
    return { updateOne: { filter, update } };
  });
  return [
    '// Review the sample values and select the intended database in mongosh before enabling writes.',
    '// A document is skipped if it no longer matches the imported snapshot.',
    'const applyChanges = false;',
    `const collection = db.getCollection(${JSON.stringify(collection)});`,
    `const operations = ${JSON.stringify(operations, null, 2)};`,
    'if (applyChanges) printjson(collection.bulkWrite(EJSON.deserialize(operations)));',
    'else print(operations.length + " proposed updates. No writes enabled.");',
    '',
  ].join('\n');
}
