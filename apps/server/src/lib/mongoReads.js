import { BSON } from 'mongodb';
import { queryStages } from '../../../../src/core/mongo/stages.js';
import { inspectDocument, tagOf } from '../../../../src/core/mongo/documents.js';
import { MongoProblem } from './mongoClient.js';

const READ = { maxTimeMS: 4500, timeoutMS: 5500, batchSize: 20 };
const SAMPLE = 100, RESULTS = 500, COLLECTIONS = 200;

export function validCollection(name) {
  return typeof name === 'string' && name.length > 0 && Buffer.byteLength(name) <= 255
    && !/[\0$]|^system\.|^\.|\.$|\.\./.test(name);
}

export async function listCollections(database) {
  const cursor = database.listCollections({}, { ...READ, nameOnly: true, authorizedCollections: true });
  const names = [];
  for await (const { name } of cursor) {
    if (!validCollection(name)) continue;
    names.push(name);
    if (names.length > COLLECTIONS) break;
  }
  return { collections: names.slice(0, COLLECTIONS).sort(), truncated: names.length > COLLECTIONS };
}

// Convert only the two recognized Extended JSON input types, never arbitrary BSON or JavaScript.
function literals(value) {
  const type = tagOf(value);
  if (type === 'objectId') return new BSON.ObjectId(value.$oid);
  if (type === 'date') return new Date(value.$date);
  if (Array.isArray(value)) return value.map(literals);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, literals(item)]));
  return value;
}

export function livePipeline(query) {
  try {
    return [...literals(queryStages(query)), { $limit: RESULTS + 1 }];
  } catch {
    throw new MongoProblem('Check the JSON and use only supported read-only query operators.');
  }
}

// Retain large integers exactly. Other BSON types use the driver's Extended JSON representation.
function documentValue(value) {
  if (value instanceof BSON.Long && !(value instanceof BSON.Timestamp)) return { $numberLong: value.toString() };
  if (Array.isArray(value)) return value.map(documentValue);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, documentValue(item)]));
  }
  return BSON.EJSON.serialize(value);
}

export async function readDocuments(database, collection, pipeline = null) {
  if (!validCollection(collection)) throw new MongoProblem('Choose an application collection.');
  const source = database.collection(collection);
  const cursor = pipeline
    ? source.aggregate(pipeline, { ...READ, allowDiskUse: false })
    : source.find({}, { ...READ, limit: SAMPLE + 1 });
  const maxRows = pipeline ? RESULTS : SAMPLE;
  const maxBytes = pipeline ? 2 * 1024 * 1024 : 500 * 1024;
  const rows = [], fields = new Set();
  let bytes = 2;
  for await (const doc of cursor) {
    if (rows.length >= maxRows) return { rows, truncated: true };
    if (!pipeline) {
      // A small sample can still have thousands of distinct fields. Preserve the usable prefix.
      try {
        inspectDocument(doc, fields);
      } catch {
        return { rows, truncated: true, unsupported: true };
      }
    }
    const row = documentValue(doc);
    bytes += Buffer.byteLength(JSON.stringify(row)) + Number(rows.length > 0);
    if (bytes > maxBytes) return { rows, truncated: true };
    rows.push(row);
  }
  return { rows, truncated: false };
}
