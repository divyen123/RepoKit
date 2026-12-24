import { findRef, isObject } from './jsonSchema.js';
import { findRow } from './promptOutput.js';

const OPPOSITE = { maximum: 'exclusiveMaximum', exclusiveMaximum: 'maximum', minimum: 'exclusiveMinimum', exclusiveMinimum: 'minimum' };
const isNull = (schema) => isObject(schema) && (schema.type === 'null' || schema.const === null || (Array.isArray(schema.enum) && schema.enum.every((value) => value === null)));

/** The part of the schema that lists this field, behind any `$ref` or `allOf`. */
function findOwner(schema, root, name, depth = 0) {
  if (!isObject(schema) || depth > 12) return null;
  if (isObject(schema.properties) && Object.hasOwn(schema.properties, name)) return schema;
  for (const part of [...(Array.isArray(schema.allOf) ? schema.allOf : [])].reverse()) {
    const owner = findOwner(part, root, name, depth + 1);
    if (owner) return owner;
  }
  return typeof schema.$ref === 'string' ? findOwner(findRef(root, schema.$ref), root, name, depth + 1) : null;
}

/** Copies a shared definition into the field, so a change to it leaves other fields alone. */
function ownCopy(schema, root) {
  let copy = structuredClone(schema);
  for (let depth = 0; typeof copy.$ref === 'string' && depth < 12; depth++) {
    const { $ref, ...rest } = copy, target = findRef(root, $ref);
    copy = { ...(isObject(target) ? structuredClone(target) : {}), ...rest };
  }
  return copy;
}

/** The field's schema and every alternative inside it. */
function parts(schema) {
  return [schema, ...['allOf', 'anyOf', 'oneOf'].flatMap((key) => (Array.isArray(schema[key]) ? schema[key].filter(isObject).flatMap(parts) : []))];
}

function withoutNull(schema) {
  for (const part of parts(schema)) {
    if (Array.isArray(part.type)) {
      part.type = part.type.filter((type) => type !== 'null');
      if (part.type.length === 1) [part.type] = part.type;
    }
    if (Array.isArray(part.enum)) part.enum = part.enum.filter((value) => value !== null);
    delete part.nullable;
    for (const key of ['anyOf', 'oneOf']) {
      if (!Array.isArray(part[key])) continue;
      const left = part[key].filter((option) => !isNull(option));
      if (left.length === 1 && isObject(left[0])) { delete part[key]; Object.assign(part, { ...left[0], ...part }); } else part[key] = left;
    }
  }
}

function change(schema, patch) {
  const every = parts(schema);
  if (patch.op === 'set') {
    for (const [key, value] of Object.entries(patch.values)) {
      const holders = every.filter((part) => part[key] !== undefined || part[OPPOSITE[key]] !== undefined);
      for (const part of holders.length ? holders : [schema]) { delete part[OPPOSITE[key]]; part[key] = value; }
    }
  }
  if (patch.op === 'type') {
    const swap = (type) => (type === patch.from ? patch.to : type);
    for (const part of every) if (part.type !== undefined) part.type = Array.isArray(part.type) ? [...new Set(part.type.map(swap))] : swap(part.type);
  }
  if (patch.op === 'values') {
    // A value maps to its new spelling, or to null when the table has no such value.
    for (const part of every) {
      if (Array.isArray(part.enum)) part.enum = [...new Set(part.enum.map((value) => (Object.hasOwn(patch.map, value) ? patch.map[value] : value)))].filter((value) => value !== null);
      if (patch.map[part.const]) part.const = patch.map[part.const];
    }
  }
  if (patch.op === 'notNull') withoutNull(schema);
}

/** Makes one suggested change to a field, and returns the new schema text. Unreadable text comes back as it was. */
export function fixSchema(schemaText, field, patch) {
  let root;
  try { root = JSON.parse(schemaText); } catch { return schemaText; }
  const owner = findOwner(findRow(root).raw, root, field);
  if (!owner) return schemaText;
  if (patch.op === 'require') owner.required = [...new Set([...(Array.isArray(owner.required) ? owner.required : []), field])];
  else {
    const own = ownCopy(owner.properties[field], root);
    if (patch.items) own.items = ownCopy(own.items, root);
    change(patch.items ? own.items : own, patch);
    owner.properties[field] = own;
  }
  return JSON.stringify(root, null, schemaText.match(/\n([ \t]+)\S/)?.[1] || 2);
}
