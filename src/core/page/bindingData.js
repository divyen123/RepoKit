import { MAX_FILE_BYTES } from '../ignoreRules.js';
import { element, mainOf, section } from './tree.js';

export const demoData = JSON.stringify({ products: [
  { name: 'Keyboard', price: 89, available: true, details: { label: 'Add keyboard' } },
  { name: 'Mouse', price: 39, available: false, details: { label: 'Add mouse' } },
] }, null, 2);

export function parseSample(text) {
  if (!text.trim()) return { error: 'Import or paste sample JSON.' };
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) return { error: 'Use a JSON sample up to 500 KB.' };
  let data;
  try { data = JSON.parse(text); } catch { return { error: 'Enter valid JSON.' }; }
  if (Array.isArray(data)) data = { items: data };
  if (!data || typeof data !== 'object') return { error: 'Use a JSON object or array.' };
  let fields = 0;
  function infer(values, depth) {
    if (depth > 14 || ++fields > 500) throw new Error('Use a smaller sample with at most 500 fields and 14 nesting levels.');
    const present = values.filter((v) => v != null), optional = present.length !== values.length;
    const kinds = new Set(present.map((v) => Array.isArray(v) ? 'array' : typeof v));
    let shape;
    if (kinds.size > 1 && (kinds.has('object') || kinds.has('array'))) throw new Error('Keep array and object shapes consistent in the sample.');
    if (kinds.has('array')) shape = { item: infer(present.flat(), depth + 1) };
    else if (kinds.has('object')) {
      const keys = new Set(present.flatMap((row) => Object.keys(row)));
      if (keys.size + fields > 500) throw new Error('Use a smaller sample with at most 500 fields.');
      const properties = new Map();
      for (const key of keys) {
        if (key.includes('.') || !key || key === '$' || [...key].some((c) => c.charCodeAt(0) < 32)) throw new Error('Use nonempty field names without dots, control characters or the reserved $ name.');
        properties.set(key, infer(present.map((row) => Object.hasOwn(row, key) ? row[key] : undefined), depth + 1));
      }
      shape = { properties };
    } else shape = { scalar: [...kinds].join(' | ') || 'unknown' };
    return { ...shape, optional };
  }
  try { return { data, shape: infer([data], 0) }; } catch (err) { return { error: err.message }; }
}

export function pathsOf(shape, arrays = false, prefix = '') {
  if (shape?.properties) return [...shape.properties].flatMap(([key, child]) => pathsOf(child, arrays, prefix ? prefix + '.' + key : key));
  return shape && !!shape.item === arrays ? [prefix || '$'] : [];
}

export const shapeAt = (shape, path) => path.split('.').reduce((s, key) => s?.properties?.get(key), shape);

export function propType(shape) {
  const type = shape.item ? 'Array<' + propType(shape.item) + '>' : shape.scalar ||
    '{ ' + [...shape.properties].map(([key, child]) => JSON.stringify(key) + (child.optional ? '?' : '') + ': ' + propType(child)).join('; ') + ' }';
  return type + (shape.optional ? ' | null' : '');
}

export function bindingTargets(tree) {
  const rows = [];
  function visit(node, depth, repeat) {
    if (typeof node === 'string' || node.tag === 'svg') return;
    if (depth > 1) rows.push({ node, depth, repeat });
    for (const child of node.children) visit(child, depth + 1, node.binding?.repeat || repeat);
  }
  for (const node of tree.children) visit(node, node === mainOf(tree) ? 1 : 2, '');
  return rows;
}

export function bindingStarter(kind, array, shape) {
  const make = (tag, text, binding, attrs = {}, style = {}) => element(tag, attrs, text ? [text] : [], { binding, style });
  const button = (label, callback) => make('button', label, { callback }, { type: 'button' }, {
    padding: '10px 16px', background: '#4546b4', color: '#fff', 'font-weight': '600', border: 'none', 'border-radius': '8px', cursor: 'pointer',
  });
  if (kind === 'form') {
    const email = make('input', '', { required: true, format: 'email' }, { name: 'email', placeholder: 'Email', 'aria-label': 'Email' },
      { border: '1px solid #8888', 'border-radius': '8px', padding: '10px', 'min-width': '0', flex: '1 1 180px' });
    return section([element('form', {}, [email, button('Subscribe', 'onSubscribe')],
      { style: { display: 'flex', 'flex-wrap': 'wrap', gap: '8px' } })]);
  }
  const fields = pathsOf(shapeAt(shape, array)?.item).slice(0, 5);
  const cell = { padding: '10px', 'border-bottom': '1px solid #8885', 'text-align': 'left' };
  const cards = kind === 'cards';
  const cells = fields.map((text, i) => make(cards ? i ? 'p' : 'h3' : 'td', text, { text }, {}, cards ? { margin: '0' } : cell));
  if (cards) return section([element('article', {}, [...cells, button('Select', 'onSelectItem')],
    { binding: { repeat: array }, style: { display: 'grid', gap: '10px', padding: '18px', border: '1px solid #8886', 'border-radius': '12px' } })],
  { style: { display: 'grid', 'grid-template-columns': 'repeat(auto-fit,minmax(min(210px,100%),1fr))', padding: '20px', gap: '14px' } });
  const headings = fields.map((key) => make('th', key, undefined, { scope: 'col' }, cell));
  return section([element('table', {}, [element('thead', {}, [element('tr', {}, headings)]),
    element('tbody', {}, [element('tr', {}, cells, { binding: { repeat: array } })])])]);
}
