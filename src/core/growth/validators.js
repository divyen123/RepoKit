import { list, number, object, unknown } from './values.js';

// Zod, Yup and Joi often hold the only cap on a limit or on the length of a list:
// `z.object({ limit: z.coerce.number().max(100), ids: z.array(z.string()).max(50) })`.

const PACKAGES = /^(?:zod|yup|joi|@hapi\/joi|valibot)(?:\/|$)/;

/** The value behind `z.number()`, or null when this call has nothing to do with a validator. */
export function startSchema(target, name, args) {
  const from = target.kind === 'external' ? target.from : '';
  if (!PACKAGES.test(from) && !(target.kind === 'unknown' && /^(?:z|yup|Joi)$/.test(target.names[0] || ''))) return null;
  if (name === 'object' || name === 'strictObject' || name === 'looseObject') return { kind: 'schema', type: 'object', shape: args[0]?.kind === 'object' ? args[0].props : new Map() };
  if (name === 'array') return { kind: 'schema', type: 'array', item: args[0] };
  return { kind: 'schema', type: /^(?:number|int|bigint)$/.test(name) ? 'number' : 'other' };
}

export function schemaCall(schema, name, args) {
  if (/^(?:parse|parseAsync|validateSync|cast)$/.test(name)) return valueFrom(schema);
  if (/^(?:safeParse|safeParseAsync|spa)$/.test(name)) return object([['data', valueFrom(schema)]]);
  if (name === 'validate' || name === 'validateAsync') return object([...(valueFrom(schema).props || []), ['value', valueFrom(schema)]]);
  const value = args[0]?.kind === 'number' ? args[0].value : null;
  if ((name === 'max' || name === 'lte' || name === 'length') && value !== null) return { ...schema, max: value };
  if (name === 'lt' && value !== null) return { ...schema, max: value - 1 };
  if (name === 'default' || name === 'catch' || name === 'prefault') return { ...schema, fallback: value };
  if (name === 'array') return { kind: 'schema', type: 'array', item: schema };
  if (name === 'items' || name === 'of') return { ...schema, item: args[0] };
  if ((name === 'extend' || name === 'merge' || name === 'keys' || name === 'safeExtend') && schema.shape) {
    return { ...schema, shape: new Map([...schema.shape, ...(args[0]?.props || args[0]?.shape || [])]) };
  }
  return schema; // .optional(), .int(), .min(), .partial() and the like change no upper limit.
}

/** What comes out of a checked request: numbers and lists keep the largest value the schema allows. */
export function valueFrom(schema) {
  if (schema?.kind !== 'schema') return unknown({ request: true });
  if (schema.type === 'object') return object([...schema.shape].map(([key, value]) => [key, valueFrom(value)]), { open: true, request: true });
  if (schema.type === 'number') return number(schema.max ?? schema.fallback ?? null, schema.max === undefined ? { request: true } : { capped: true });
  if (schema.type === 'array') return list([], { items: undefined, size: schema.max === undefined ? { request: true } : { fixed: schema.max, most: true }, item: valueFrom(schema.item) });
  return unknown({ request: true });
}
