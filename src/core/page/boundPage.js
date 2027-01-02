import { componentName, writePage } from './writePage.js';
import { bindingTargets, pathsOf, propType, shapeAt } from './bindingData.js';

const read = (data, path) => path === '$' ? data : path.split('.').reduce((v, k) => v && Object.hasOwn(v, k) ? v[k] : undefined, data);
const access = (base, path) => base + (path === '$' ? '' : path.split('.').map((k) => '?.[' + JSON.stringify(k) + ']').join(''));
const validCallback = /^on[A-Z][A-Za-z0-9_]*$/;

function validate(tree, shape) {
  const callbacks = new Map(), problems = [];
  for (const { node, repeat } of bindingTargets(tree)) {
    const rule = node.binding;
    if (!rule) continue;
    const list = rule.repeat || repeat;
    const scope = list ? shapeAt(shape, list)?.item : shape;
    const problem = (text) => problems.push(node.tag + ' · ' + text);
    if (rule.repeat && repeat) problem('Choose a single repeating ancestor.');
    if (list && !scope) problem('Missing array ' + list);
    const fields = pathsOf(scope);
    for (const key of ['text', 'src', 'show']) if (rule[key] && !fields.includes(rule[key])) problem('Missing field ' + rule[key]);
    if (rule.text && node.children.some((child) => typeof child !== 'string')) problem('Choose a text-only part for the label.');
    if (rule.src && node.tag !== 'img') problem('Choose an image for the source.');
    if (rule.minLength && (!/^\d+$/.test(rule.minLength) || Number(rule.minLength) > 10000)) problem('Use a minimum length of 0 to 10000.');
    if (rule.callback && node.tag !== 'button') problem('Only a button can trigger this callback.');
    if (rule.callback && scope) {
      if (!validCallback.test(rule.callback) || shape.properties.has(rule.callback)) problem('Use a unique callback name like onSelectItem.');
      else if (callbacks.has(rule.callback) && callbacks.get(rule.callback) !== scope) problem('Use different callbacks for different row types.');
      else callbacks.set(rule.callback, scope);
    }
  }
  return { callbacks, error: problems[0] };
}

function controls(attrs, rule, jsx) {
  if (rule.required) attrs.required = '';
  if (rule.format) attrs.type = rule.format;
  if (rule.minLength) attrs.minlength = jsx ? { code: String(Number(rule.minLength)) } : rule.minLength;
  if (rule.callback) attrs.type = 'button';
}

// The preview is a plain element tree. Never execute generated code or put sample data into the export.
export function previewBindings(tree, sample) {
  if (sample.error) return { error: sample.error };
  const { error } = validate(tree, sample.shape);
  if (error) return { error };
  let remaining = 3000, truncated = false, characters = 0;
  function expand(node, data) {
    if (typeof node === 'string') return [node];
    const rule = node.binding || {};
    const rows = rule.repeat ? read(data, rule.repeat) : [data];
    if (!Array.isArray(rows)) return [];
    if (rows.length > 50) truncated = true;
    return rows.slice(0, 50).flatMap((row) => {
      if (--remaining < 0 || characters > 2_000_000) { truncated = true; return []; }
      if (rule.show && Boolean(read(row, rule.show)) === !!rule.invert) return [];
      const attrs = { ...node.attrs };
      controls(attrs, rule, false);
      if (rule.callback) attrs['data-rk-callback'] = rule.callback;
      if (rule.src) {
        delete attrs.srcset;
        const source = String(read(row, rule.src) || '');
        if (/^data:image\/(?:png|webp|jpeg|gif);base64,/i.test(source)) attrs.src = source;
        else { delete attrs.src; attrs.alt = attrs.alt || 'Bound image'; }
        characters += source.length;
      }
      const children = rule.text ? [String(read(row, rule.text) ?? '')] : node.children.flatMap((child) => expand(child, row));
      if (rule.text) characters += children[0].length;
      return [{ ...node, attrs, children }];
    });
  }
  const [preview] = expand(tree, sample.data);
  return { preview, truncated };
}

export function writeBoundPage({ tree, sample, title, typed, ...options }) {
  if (sample.error) return { error: sample.error };
  const { callbacks, error } = validate(tree, sample.shape);
  if (error) return { error };
  function compile(node, scope) {
    if (typeof node === 'string') return node;
    const rule = node.binding || {}, attrs = { ...node.attrs };
    const row = rule.repeat ? 'item' : scope;
    const next = { ...node, attrs, children: node.children.map((child) => compile(child, row)) };
    controls(attrs, rule, true);
    if (node.tag === 'form') attrs.onSubmit = { code: '(event) => event.preventDefault()' };
    if (rule.src) {
      delete next.attachment;
      delete attrs.srcset;
      delete attrs['data-rk-file'];
      attrs.src = { code: 'String(' + access(row, rule.src) + ' ?? "") || undefined' };
    }
    if (rule.callback) {
      attrs.onClick = { code: '(event) => { const form = event.currentTarget.form; if (!form || form.reportValidity()) props.' +
        rule.callback + '?.(' + row + ', form ? new FormData(form) : null); }' };
    }
    if (rule.text) next.boundText = 'String(' + access(row, rule.text) + ' ?? "")';
    if (rule.show) next.condition = (rule.invert ? '!' : '') + 'Boolean(' + access(row, rule.show) + ')';
    if (rule.repeat) {
      attrs.key = { code: 'index' };
      next.each = access(scope, rule.repeat);
    }
    return next;
  }
  const name = componentName(title);
  const props = [...sample.shape.properties].map(([key, field]) => '  ' + JSON.stringify(key) + ': ' + propType(field) + ';');
  for (const [callback, type] of callbacks) props.push('  ' + callback + '?: (item: ' + propType(type) + ', form: FormData | null) => void;');
  const types = typed ? 'export interface ' + name + 'Props {\n' + props.join('\n') + '\n}\n\n' : '';
  const binding = { types, signature: typed ? 'props: ' + name + 'Props' : 'props' };
  return { code: writePage({ ...options, title, format: 'jsx', tree: compile(tree, 'props'), binding }) };
}
