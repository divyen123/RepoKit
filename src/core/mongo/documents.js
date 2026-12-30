import { isBinaryExtension, MAX_FILE_BYTES, shouldIgnorePath } from '../ignoreRules.js';

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// Keep the original Extended JSON so downloads round-trip without changing IDs or dates.
export function tagOf(value) {
  if (!isObject(value)) return null;
  if (typeof value.$oid === 'string' && /^[0-9a-f]{24}$/i.test(value.$oid) && Object.keys(value).length === 1) return 'objectId';
  if (typeof value.$date === 'string' && /^\d{4}-\d\d-\d\dT/.test(value.$date)
    && Number.isFinite(Date.parse(value.$date)) && Object.keys(value).length === 1) return 'date';
  return null;
}
export const kindOf = (value) => tagOf(value) || (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
export const valueKey = (value) => tagOf(value) === 'objectId' ? value.$oid.toLowerCase() : JSON.stringify(value);
export const sizeOf = (text) => new TextEncoder().encode(text).byteLength;

function safeKey(key) {
  return key.length > 0 && !key.startsWith('$') && !key.includes('.') && !key.includes('\0')
    && !['__proto__', 'prototype', 'constructor'].includes(key);
}

export function checkPath(path) {
  if (typeof path !== 'string' || path.length > 256 || !path.split('.').every(safeKey) || path.split('.').length > 24) {
    throw new Error('Use a field path like profile.name, with no blank, reserved or $ parts.');
  }
  return path;
}

export function checkFile(file) {
  const path = file.webkitRelativePath || file.name;
  if (shouldIgnorePath(path) || isBinaryExtension(path) || !/\.(?:json|jsonl|ndjson)$/i.test(path)) {
    throw new Error('Choose a JSON or JSON Lines file outside ignored folders.');
  }
  if (file.size > MAX_FILE_BYTES) throw new Error('Choose a file of 500 KB or less.');
}

// Reject numbers JSON.parse would silently round and shapes that cannot be addressed by dot paths.
export function inspectDocument(value, fields, path = '', depth = 0) {
  if (depth > 24) throw new Error('Use documents with at most 24 levels of nesting.');
  // Driver values such as ObjectId, Date and Long are scalar leaves, not subdocuments.
  if (depth && (tagOf(value) || (isObject(value) && Object.getPrototypeOf(value) !== Object.prototype))) return;
  if (Array.isArray(value)) {
    for (const item of value) inspectDocument(item, fields, path, depth + 1);
  } else if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (!safeKey(key)) throw new Error('Use plain JSON field names without dots, $ prefixes or reserved keys.');
      const next = path ? path + '.' + key : key;
      fields.add(next);
      if (fields.size > 500 || next.length > 256) throw new Error('Use up to 500 field paths per collection, each up to 256 characters.');
      inspectDocument(child, fields, next, depth + 1);
    }
  } else if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
    throw new Error('Use quotes around large numbers to keep their exact digits.');
  }
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    const lines = text.trim().split(/\r?\n/).filter((line) => line.trim());
    if (lines.length > 1) {
      return lines.map((line, i) => {
        try { return JSON.parse(line); } catch { throw new Error(`Check the JSON near line ${i + 1}. Use double quotes around field names.`); }
      });
    }
    throw new Error('Enter valid JSON with double quotes around field names.');
  }
}

/** A single collection by default. The explicit map format avoids mistaking a document of arrays for a database. */
export function readCollections(text, name = 'documents', multiple = false) {
  if (sizeOf(text) > MAX_FILE_BYTES) throw new Error('Use a JSON sample of 500 KB or less.');
  const value = parse(text.trim());
  const entries = multiple && isObject(value) ? Object.entries(value) : [[name.trim(), Array.isArray(value) ? value : [value]]];
  if (multiple && (!isObject(value) || !entries.length || entries.some(([, docs]) => !Array.isArray(docs)))) {
    throw new Error('Provide an object with one array per collection, such as {"users":[{"_id":1}]}.');
  }
  if (entries.length > 32) throw new Error('Use up to 32 collections in one sample.');
  let count = 0;
  return entries.map(([collection, documents]) => {
    if (!collection.trim() || collection.length > 100 || /[\0$]/.test(collection)) throw new Error('Give each collection a name of 1–100 characters without $.');
    count += documents.length;
    if (count > 5000) throw new Error('Use a sample of up to 5,000 documents.');
    const fields = new Set();
    documents.forEach((doc, i) => {
      if (!isObject(doc)) throw new Error(`Document ${i + 1} in ${collection} must be a JSON object.`);
      inspectDocument(doc, fields);
    });
    return { name: collection, documents };
  });
}
