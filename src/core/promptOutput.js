import { findRef, isObject, typeOf } from './jsonSchema.js';

const all = (parts, key) => parts.every((part) => part[key] !== undefined);

/** Follows local `$ref` links and folds `allOf` into one schema. */
function resolve(schema, root, depth = 0) {
  if (!isObject(schema) || depth > 12) return {};
  if (typeof schema.$ref === 'string') {
    const target = findRef(root, schema.$ref);
    const { $ref: _ref, ...rest } = schema;
    return resolve({ ...(isObject(target) ? target : {}), ...rest }, root, depth + 1);
  }
  if (Array.isArray(schema.allOf)) {
    const { allOf, ...rest } = schema;
    const parts = [...allOf, rest].map((part) => resolve(part, root, depth + 1));
    return Object.assign({}, ...parts, {
      properties: Object.assign({}, ...parts.map((part) => part.properties)),
      required: parts.flatMap((part) => part.required || []),
    });
  }
  return schema;
}

function bound(schema, side) {
  const plain = side === 'max' ? schema.maximum : schema.minimum;
  const strict = side === 'max' ? schema.exclusiveMaximum : schema.exclusiveMinimum;
  if (typeof strict === 'number' && (typeof plain !== 'number' || (side === 'max' ? strict <= plain : strict >= plain))) return { value: strict, exclusive: true };
  return typeof plain === 'number' ? { value: plain, exclusive: strict === true } : undefined;
}

/** What one field may contain. Alternatives are merged, so the result covers every allowed answer. */
export function describeField(raw, root = raw, depth = 0) {
  const schema = resolve(raw, root);
  const options = schema.anyOf || schema.oneOf;
  if (Array.isArray(options) && depth < 6) {
    const { anyOf: _any, oneOf: _one, ...shared } = schema;
    const parts = options.map((option) => describeField({ ...shared, ...resolve(option, root) }, root, depth + 1));
    const real = parts.filter((part) => part.types.length || !part.nullable);
    const merged = real.length === 1 ? real[0] : {
      types: [...new Set(real.flatMap((part) => part.types))],
      values: all(real, 'values') ? real.flatMap((part) => part.values) : undefined,
      minLength: all(real, 'minLength') ? Math.min(...real.map((part) => part.minLength)) : undefined,
      maxLength: all(real, 'maxLength') ? Math.max(...real.map((part) => part.maxLength)) : undefined,
    };
    return { ...merged, nullable: parts.some((part) => part.nullable) };
  }
  const listed = 'const' in schema ? [schema.const] : Array.isArray(schema.enum) ? schema.enum : undefined;
  const values = listed?.filter((value) => value !== null);
  const declared = schema.type === undefined ? (listed || []).map(typeOf) : [schema.type].flat();
  return {
    types: [...new Set(declared.filter((type) => type !== 'null').map((type) => (type === 'number' && Number.isInteger(schema.multipleOf) ? 'integer' : type)))],
    nullable: (declared.includes('null') && (!listed || listed.includes(null))) || schema.nullable === true,
    values,
    minLength: schema.minLength,
    maxLength: schema.maxLength,
    min: bound(schema, 'min'),
    max: bound(schema, 'max'),
    format: schema.format,
    pattern: schema.pattern,
    items: isObject(schema.items) && depth < 6 ? describeField(schema.items, root, depth + 1) : undefined,
  };
}

/**
 * The object that is saved as one row. A list, or an object that only wraps a list, is read as one row per
 * item. `raw` is that object as it stands in the schema.
 */
export function findRow(root) {
  const row = resolve(root, root);
  if (row.items) return { row: resolve(row.items, root), raw: row.items, list: 'Each item in the list is checked as one row.' };
  const names = Object.keys(row.properties || {});
  const only = names.length === 1 ? resolve(row.properties[names[0]], root) : null;
  const item = only?.items ? resolve(only.items, root) : null;
  if (item?.properties) return { row: item, raw: only.items, list: `Each item in "${names[0]}" is checked as one row.` };
  return { row, raw: root, list: '' };
}

/** The fields of one saved row, from a prompt's JSON Schema. */
export function readOutputFields(schemaText) {
  let root;
  try {
    root = typeof schemaText === 'string' ? JSON.parse(schemaText) : schemaText;
  } catch {
    return { fields: [], error: 'The JSON Schema in Evaluator is not valid JSON.' };
  }
  const { row, list } = findRow(root);
  if (!isObject(row.properties) || !Object.keys(row.properties).length) {
    return { fields: [], error: 'The JSON Schema in Evaluator has no "properties" to compare.' };
  }
  const required = new Set(Array.isArray(row.required) ? row.required : []);
  return { list, fields: Object.entries(row.properties).map(([name, schema]) => ({ name, required: required.has(name), ...describeField(schema, root) })) };
}
