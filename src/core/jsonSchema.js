const TYPES = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'];
/** Keywords that limit answers but are not checked here. A schema that uses one is refused, not half-checked. */
const UNSUPPORTED = ['$dynamicRef', '$recursiveRef', 'unevaluatedItems', 'unevaluatedProperties'];
const ONE = ['additionalItems', 'additionalProperties', 'contains', 'else', 'if', 'items', 'not', 'propertyNames', 'then'];
const LIST = ['allOf', 'anyOf', 'items', 'oneOf', 'prefixItems'];
const MAP = ['dependencies', 'dependentSchemas', 'patternProperties', 'properties'];
const MAX_DEPTH = 200;
const MAX_STEPS = 100_000;

export const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export const typeOf = (value) => (Array.isArray(value) ? 'array' : value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value);
const isSchema = (value) => isObject(value) || typeof value === 'boolean';
const own = (object, key) => (isObject(object) && Object.hasOwn(object, key) ? object[key] : undefined);

/** The part of the schema a local `$ref` such as `#/$defs/row` points to. */
export function findRef(root, ref) {
  if (ref === '#') return root;
  if (!ref.startsWith('#/')) return undefined;
  let at = root;
  for (const part of ref.slice(2).split('/')) {
    let key = part;
    try { key = decodeURIComponent(part); } catch { /* a plain % is part of the name */ }
    key = key.replace(/~1/g, '/').replace(/~0/g, '~');
    at = Array.isArray(at) ? at[key] : own(at, key);
  }
  return isSchema(at) ? at : undefined;
}

function toRegExp(pattern) {
  try { return new RegExp(pattern, 'u'); } catch { return new RegExp(pattern); }
}

/** Why a schema cannot be used to check answers, or '' when it can. */
export function schemaProblem(schema) {
  if (!isObject(schema)) return 'The JSON Schema must be an object.';
  const seen = new Set(), queue = [schema];
  while (queue.length) {
    const at = queue.pop();
    if (typeof at === 'boolean' || seen.has(at)) continue;
    seen.add(at);
    const unsupported = UNSUPPORTED.find((key) => Object.hasOwn(at, key));
    if (unsupported) return `RepoKit can't check "${unsupported}" in a JSON Schema.`;
    const wrongType = at.type !== undefined && [at.type].flat().find((type) => !TYPES.includes(type));
    if (wrongType) return `"${wrongType}" is not a JSON Schema type.`;
    if (at.enum !== undefined && !Array.isArray(at.enum)) return '"enum" must be a list.';
    if (at.required !== undefined && !Array.isArray(at.required) && typeof at.required !== 'boolean') return '"required" must be a list.';
    for (const pattern of [at.pattern, ...Object.keys(at.patternProperties || {})]) {
      try { if (pattern !== undefined) toRegExp(pattern); } catch { return `The pattern "${pattern}" is not valid.`; }
    }
    if (at.$ref !== undefined) {
      const target = typeof at.$ref === 'string' ? findRef(schema, at.$ref) : undefined;
      if (target === undefined) return `RepoKit can't find "${at.$ref}" in the JSON Schema.`;
      queue.push(target);
    }
    for (const key of ONE) {
      if (at[key] === undefined || (key === 'items' && Array.isArray(at[key]))) continue;
      if (!isSchema(at[key])) return `"${key}" must be a schema.`;
      queue.push(at[key]);
    }
    for (const key of LIST) {
      if (at[key] === undefined || (key === 'items' && !Array.isArray(at[key]))) continue;
      if (!Array.isArray(at[key]) || !at[key].every(isSchema)) return `"${key}" must be a list of schemas.`;
      queue.push(...at[key]);
    }
    for (const key of MAP) {
      if (at[key] === undefined) continue;
      const parts = isObject(at[key]) ? Object.values(at[key]).filter((part) => !(key === 'dependencies' && Array.isArray(part))) : [null];
      if (!parts.every(isSchema)) return `Every entry in "${key}" must be a schema.`;
      queue.push(...parts);
    }
  }
  return '';
}

const isDate = (text) => {
  const [, year, month, day] = (text.match(/^(\d{4})-(\d\d)-(\d\d)$/) || []).map(Number);
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year % 400 + 2000, month, 0)).getUTCDate();
};
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d:(?:[0-5]\d|60)(?:\.\d+)?(?:z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/i;
const FORMATS = {
  date: isDate,
  time: (text) => TIME.test(text),
  'date-time': (text) => /^.{10}[t\s]/i.test(text) && isDate(text.slice(0, 10)) && TIME.test(text.slice(11)),
  uuid: (text) => /^(?:urn:uuid:)?[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(text),
  email: (text) => /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)*$/.test(text),
  uri: (text) => /^[a-z][a-z\d+.-]*:[^\s]+$/i.test(text) && URL.canParse(text),
  ipv4: (text) => /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?!$)|$)){4}$/.test(text),
};

/** Text that is equal for equal JSON values, whatever the order of their keys. */
const canonical = (value) => JSON.stringify(value, (_, v) => (isObject(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [`.${k}`, x])) : v));

class TooDeep extends Error {}

function checkNumber(value, schema) {
  const { minimum, maximum, exclusiveMinimum: above, exclusiveMaximum: below, multipleOf } = schema;
  if (typeof minimum === 'number' && (above === true ? value <= minimum : value < minimum)) return `${value} ${above === true ? '<=' : '<'} ${minimum}`;
  if (typeof maximum === 'number' && (below === true ? value >= maximum : value > maximum)) return `${value} ${below === true ? '>=' : '>'} ${maximum}`;
  if (typeof above === 'number' && value <= above) return `${value} <= ${above}`;
  if (typeof below === 'number' && value >= below) return `${value} >= ${below}`;
  if (multipleOf > 0) {
    const times = value / multipleOf;
    if (Math.abs(times - Math.round(times)) > 1e-9 * Math.max(1, Math.abs(times))) return `${value} is not a multiple of ${multipleOf}`;
  }
  return '';
}

function checkText(value, schema) {
  const length = [...value].length;
  if (length < schema.minLength) return `length ${length} < ${schema.minLength}`;
  if (length > schema.maxLength) return `length ${length} > ${schema.maxLength}`;
  if (schema.pattern !== undefined && !toRegExp(schema.pattern).test(value)) return `does not match the pattern ${schema.pattern}`;
  if (Object.hasOwn(FORMATS, schema.format) && !FORMATS[schema.format](value)) return `is not a valid ${schema.format}`;
  return '';
}

/** Why a parsed answer does not fit a schema, or '' when it does. Use `schemaProblem` on the schema first. */
export function checkAnswer(answer, root) {
  let steps = 0;
  const fits = (value, schema, path, depth) => check(value, schema, path, depth) === '';

  function checkList(value, schema, path, depth) {
    if (value.length < schema.minItems) return `${path}: ${value.length} items < ${schema.minItems}`;
    if (value.length > schema.maxItems) return `${path}: ${value.length} items > ${schema.maxItems}`;
    if (schema.uniqueItems === true && new Set(value.map(canonical)).size < value.length) return `${path}: has the same item twice`;
    const tuple = schema.prefixItems || (Array.isArray(schema.items) ? schema.items : []);
    const rest = Array.isArray(schema.items) ? schema.additionalItems : schema.items;
    for (const [i, item] of value.entries()) {
      const part = i < tuple.length ? tuple[i] : rest;
      const wrong = part === undefined ? '' : check(item, part, `${path}[${i}]`, depth);
      if (wrong) return wrong;
    }
    if (schema.contains !== undefined) {
      const count = value.filter((item, i) => fits(item, schema.contains, `${path}[${i}]`, depth)).length;
      if (count < (schema.minContains ?? 1)) return `${path}: too few items match "contains"`;
      if (count > schema.maxContains) return `${path}: too many items match "contains"`;
    }
    return '';
  }

  function checkObject(value, schema, path, depth) {
    const keys = Object.keys(value);
    for (const key of Array.isArray(schema.required) ? schema.required : []) {
      if (!Object.hasOwn(value, key)) return `${path}.${key}: missing required property`;
    }
    if (keys.length < schema.minProperties) return `${path}: ${keys.length} properties < ${schema.minProperties}`;
    if (keys.length > schema.maxProperties) return `${path}: ${keys.length} properties > ${schema.maxProperties}`;
    const patterns = Object.entries(schema.patternProperties || {}).map(([pattern, part]) => [toRegExp(pattern), part]);
    for (const key of keys) {
      const parts = patterns.filter(([pattern]) => pattern.test(key)).map(([, part]) => part);
      if (own(schema.properties, key) !== undefined) parts.unshift(schema.properties[key]);
      if (!parts.length && schema.additionalProperties !== undefined) parts.push(schema.additionalProperties);
      for (const part of parts) {
        const wrong = check(value[key], part, `${path}.${key}`, depth);
        if (wrong) return wrong;
      }
      if (schema.propertyNames !== undefined && !fits(key, schema.propertyNames, path, depth)) return `${path}.${key}: this name is not allowed`;
    }
    for (const [key, needs] of Object.entries({ ...schema.dependencies, ...schema.dependentRequired, ...schema.dependentSchemas })) {
      if (!Object.hasOwn(value, key)) continue;
      const missing = Array.isArray(needs) && needs.find((name) => !Object.hasOwn(value, name));
      if (missing) return `${path}.${missing}: missing, and "${key}" needs it`;
      const wrong = Array.isArray(needs) ? '' : check(value, needs, path, depth);
      if (wrong) return wrong;
    }
    return '';
  }

  function check(value, schema, path, parentDepth) {
    const depth = parentDepth + 1;
    if (depth > MAX_DEPTH || ++steps > MAX_STEPS) throw new TooDeep();
    if (schema === true) return '';
    if (schema === false) return `${path}: not allowed by the schema`;
    if (value === null && schema.nullable === true) return '';
    if (schema.$ref !== undefined) {
      const wrong = check(value, findRef(root, schema.$ref), path, depth);
      if (wrong) return wrong;
    }
    const type = typeOf(value);
    if (schema.type !== undefined) {
      const allowed = [schema.type].flat();
      if (!allowed.includes(type) && !(type === 'integer' && allowed.includes('number'))) return `${path}: expected ${allowed.join(' or ')}, got ${type === 'integer' ? 'number' : type}`;
    }
    if (schema.enum && !schema.enum.some((option) => canonical(option) === canonical(value))) return `${path}: must be one of [${schema.enum.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(', ')}]`;
    if (Object.hasOwn(schema, 'const') && canonical(schema.const) !== canonical(value)) return `${path}: must be ${JSON.stringify(schema.const)}`;
    const plain = type === 'string' ? checkText(value, schema) : typeof value === 'number' ? checkNumber(value, schema) : '';
    if (plain) return `${path}: ${plain}`;
    const inside = type === 'array' ? checkList(value, schema, path, depth) : type === 'object' ? checkObject(value, schema, path, depth) : '';
    if (inside) return inside;
    for (const part of schema.allOf || []) {
      const wrong = check(value, part, path, depth);
      if (wrong) return wrong;
    }
    if (schema.anyOf && !schema.anyOf.some((part) => fits(value, part, path, depth))) return `${path}: fits none of the "anyOf" options`;
    if (schema.oneOf) {
      const count = schema.oneOf.filter((part) => fits(value, part, path, depth)).length;
      if (count !== 1) return `${path}: fits ${count || 'none'} of the "oneOf" options${count ? ', but must fit only one' : ''}`;
    }
    if (schema.not !== undefined && fits(value, schema.not, path, depth)) return `${path}: fits a schema that "not" rules out`;
    if (schema.if !== undefined) {
      const next = fits(value, schema.if, path, depth) ? schema.then : schema.else;
      if (next !== undefined) return check(value, next, path, depth);
    }
    return '';
  }

  try {
    return check(answer, root, '$', 0);
  } catch (error) {
    if (error instanceof TooDeep) return 'The JSON Schema repeats too deeply to check this answer.';
    throw error;
  }
}

/** Checks the text of a model's answer against a JSON Schema. Used in the browser and by the server. */
export function evaluateJsonSchema(schema, text) {
  const problem = schemaProblem(schema);
  if (problem) return { pass: false, reason: problem };
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    return { pass: false, reason: 'Output is not raw JSON' };
  }
  const wrong = checkAnswer(answer, schema);
  return { pass: !wrong, reason: wrong || 'Schema valid' };
}

/** Reads a schema as typed. `problem` says what is wrong, with the line when the browser gives one. */
export function readSchema(text) {
  let schema;
  try {
    schema = JSON.parse(text);
  } catch (error) {
    const line = error.message.match(/line (\d+)/)?.[1] || (/position (\d+)/.test(error.message) && text.slice(0, Number(error.message.match(/position (\d+)/)[1])).split('\n').length);
    return { schema: undefined, problem: `The JSON Schema in Evaluator is not valid JSON.${line ? ` Look at line ${line}.` : ''}` };
  }
  return { schema, problem: schemaProblem(schema) || '' };
}
