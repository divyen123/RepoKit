import { MAX_FILE_BYTES } from '../ignoreRules.js';

const verbs = /^(get|post|put|delete|patch|options|head|trace)$/;
const normalize = (name) => name.replace(/\/(?::[^/]+|\{[^/]+\})(?=\/|$)/g, '/{}').replace(/\/$/, '');
const isMap = (obj) => obj && typeof obj === 'object' && !Array.isArray(obj);

function read(text, label) {
  function invalid(message) { throw new Error(label + ' · ' + message); }
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) invalid('Limit the specification to 500 KB.');
  let doc;
  try { doc = JSON.parse(text); } catch { invalid('Enter valid JSON.'); }
  if (!/^3\.[01]\./.test(doc?.openapi) || !isMap(doc.paths)) invalid('Use OpenAPI 3.0 or 3.1 with a paths object.');
  const entries = new Map(), notes = new Set();
  let budget = 25000;
  function resolve(value) {
    for (let n = 0; value?.$ref; n++) {
      if (n > 12 || typeof value.$ref !== 'string' || !value.$ref.startsWith('#/')) invalid('Only local, resolvable references are supported.');
      value = value.$ref.slice(2).split('/').reduce((obj, part) => {
        const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
        return obj && Object.hasOwn(obj, key) ? obj[key] : undefined;
      }, doc);
      if (!isMap(value)) invalid('Check local references.');
    }
    if (!isMap(value)) invalid('Expected an object in the specification.');
    if (--budget < 0) invalid('Too many expanded definitions. Compare fewer paths.');
    return value;
  }
  for (const [path, raw] of Object.entries(doc.paths)) {
    if (!path.startsWith('/')) continue;
    const route = resolve(raw);
    for (const verb of Object.keys(route).filter((v) => verbs.test(v))) {
      const op = resolve(route[verb]), name = verb.toUpperCase() + ' ' + path;
      const fields = new Map(), key = normalize(name);
      if (entries.has(key)) invalid('More than one operation matches ' + name);
      entries.set(key, { name, fields });
      function field(at, value, required, input, seen = new Set()) {
        const schema = resolve(value || {});
        if (seen.size >= 24 || seen.has(schema)) { notes.add('Recursive or deeply nested fields were skipped.'); return; }
        if (schema.oneOf || schema.anyOf || schema.allOf) notes.add('Composed schemas require manual review.');
        const types = new Set([schema.type || (schema.properties ? 'object' : schema.items ? 'array' : 'unspecified')].flat());
        if (schema.nullable) types.add('null');
        fields.set(at, { type: [...types].sort().join(' | '), required, input });
        const stack = new Set(seen).add(schema);
        if (schema.items) field(at + '[]', schema.items, false, input, stack);
        for (const [prop, child] of Object.entries(schema.properties || {})) {
          field(at + '.' + prop, child, Array.isArray(schema.required) && schema.required.includes(prop), input, stack);
        }
      }
      for (const rawParam of [...(route.parameters || []), ...(op.parameters || [])]) {
        const param = resolve(rawParam);
        field(param.in + ' ' + param.name, param.schema, param.required === true, true);
      }
      function body(at, rawBody, input) {
        const spec = resolve(rawBody);
        const content = Object.entries(spec.content || {}).filter(([mime]) => /[/+]json$/i.test(mime));
        if (input || !content.length) field(at, {}, input && !!spec.required, input);
        for (const [mime, media] of content) field(at + ' ' + mime, media.schema, false, input);
      }
      if (op.requestBody) body('request body', op.requestBody, true);
      if (!isMap(op.responses)) invalid('Include responses for ' + name);
      for (const [code, response] of Object.entries(op.responses)) if (/^2|^default$/.test(code)) body('response ' + code, response, false);
    }
  }
  return { entries, notes };
}

export function compareContracts(before, after) {
  try {
    const a = read(before, 'Before'), b = read(after, 'After');
    const changes = [];
    for (const [key, { name, fields }] of a.entries) {
      const current = b.entries.get(key);
      function add(field, reason) { changes.push({ name, field, reason }); }
      if (!current) { add('', 'Endpoint removed'); continue; }
      const missing = new Set();
      for (const [at, old] of fields) {
        const next = current.fields.get(at);
        if (!next) {
          if (!missing.has(at.replace(/(?:\[\]|\.[^.]+)$/, ''))) {
            add(at, old.input ? 'Input removed' : 'Response removed');
          }
          missing.add(at);
        } else if (old.type !== next.type) add(at, old.type + ' → ' + next.type);
        else if (old.required !== next.required && next.input === next.required) add(at, next.input ? 'Now required' : 'No longer guaranteed');
      }
      for (const [at, next] of current.fields) {
        if (!fields.has(at) && next.input && next.required) add(at, 'New required input');
      }
    }
    return { changes, notes: [...new Set([...a.notes, ...b.notes])], before: a.entries.size, after: b.entries.size };
  } catch (error) { return { error: /^(Before|After) ·/.test(error.message) ? error.message : 'Check the structure of both specifications.' }; }
}

export function contractReport(diff, endpoints) {
  const cache = new Map();
  return { ...diff, changes: diff.changes.map((change) => {
    const key = normalize(change.name);
    if (!cache.has(key)) {
      const parts = key.split('/');
      cache.set(key, endpoints.filter(({ name }) => {
        const actual = normalize(name).split('/');
        return actual.length === parts.length && parts.every((s, i) => s === '{}' || s === actual[i]);
      }).map((match) => match.name));
    }
    return { ...change, locations: cache.get(key) };
  }), endpoints };
}
