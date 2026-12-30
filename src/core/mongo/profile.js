import { isObject, kindOf, tagOf, valueKey } from './documents.js';

const scalar = (value) => ['string', 'boolean', 'number'].includes(typeof value) || tagOf(value);
const stem = (name) => name.toLowerCase().replace(/_/g, '').replace(/s$/, '');

// A name match is a hint, never a foreign key constraint.
function reference(name, collections, byId) {
  const key = name.replace(/_?Id$/i, '');
  if (!key || key === name) return null;
  const target = collections.find((item) => stem(item.name) === stem(key));
  if (!target) return null;
  if (!byId.has(target)) byId.set(target, new Set(target.documents.map((doc) => doc._id).filter(scalar).map(valueKey)));
  const ids = byId.get(target);
  return ids.size ? { name: target.name, ids, missing: 0 } : null;
}

/** Count each path once per document, even across arrays of subdocuments. */
export function describeCollection(documents, collections) {
  const fields = new Map(), byId = new Map();
  function visit(value, prefix, index, inArray) {
    if (Array.isArray(value)) {
      for (const item of value) visit(item, prefix, index, true);
    } else if (isObject(value) && !tagOf(value)) {
      for (const [key, child] of Object.entries(value)) {
        const path = prefix ? prefix + '.' + key : key;
        if (!fields.has(path)) fields.set(path, {
          key, path, inArray, types: new Set(), seen: new Set(), values: new Map(),
          repeated: 0, ref: reference(key, collections, byId), children: [],
        });
        const field = fields.get(path);
        field.seen.add(index);
        const type = kindOf(child);
        if (field.types.size && !field.types.has(type)) field.issueIndex ??= index;
        field.types.add(type);
        if (scalar(child)) {
          field.sample ??= child;
          const token = valueKey(child), last = field.values.get(token);
          field.values.set(token, index);
          if (last !== undefined && last !== index) {
            field.repeated++;
            if (path === '_id') field.issueIndex ??= index;
          }
          if (field.ref && !field.ref.ids.has(token)) {
            field.ref.missing++;
            field.issueIndex ??= index;
          }
        }
        visit(child, path, index, inArray);
      }
    }
  }
  documents.forEach((doc, i) => visit(doc, '', i, false));

  const roots = [];
  for (const field of fields.values()) {
    const { path, types, seen, repeated, ref } = field;
    field.present = seen.size;
    field.types = [...types];
    field.issues = [];
    if (types.size > 1) field.issues.push('Mixed types');
    if (seen.size < documents.length) {
      field.issues.push(`${documents.length - seen.size} missing`);
      field.issueIndex ??= documents.findIndex((_, i) => !seen.has(i));
    }
    if (path === '_id' && repeated) field.issues.push(`${repeated} duplicate ID${repeated === 1 ? '' : 's'}`);
    if (ref?.missing) field.issues.push(`${ref.missing} unmatched`);
    const parent = path.includes('.') && fields.get(path.slice(0, path.lastIndexOf('.')));
    (parent ? parent.children : roots).push(field);
  }
  return { roots, fields: [...fields.values()] };
}
