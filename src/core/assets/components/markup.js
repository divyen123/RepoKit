import { bindings } from './design.js';
import { structure } from './structure.js';
import { motionTriggers } from '../motion/bindings.js';

// Literal text never becomes an expression or a closing script tag in any of the export formats.
export const literal = (value) => JSON.stringify(value).replace(/[<>&{}]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const htmlNames = { strokeWidth: 'stroke-width', strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin', tabIndex: 'tabindex', defaultChecked: 'checked' };

function expression(key) {
  if (key === 'tipId') return "uid + '-tip'";
  const match = /^(panel|tab|selected|hidden|index)(\d+)$/.exec(key);
  if (!match) return key;
  const [, part, i] = match;
  if (part === 'tab' || part === 'panel') return `uid + '-${part}-${i}'`;
  if (part === 'index') return `selected === ${i} ? 0 : -1`;
  return `selected ${part === 'selected' ? '===' : '!=='} ${i}`;
}

function handler(name, value, vue) {
  const selected = value.startsWith('select') && value.slice(6);
  if (vue) {
    if (value === 'onChange') return `@change="emit('change', $event)"`;
    const event = name.slice(2).toLowerCase();
    const call = selected ? `selected = ${selected}` : value === 'action' ? "emit('action', $event)" : value;
    return `@${event}="${call}"`;
  }
  const call = selected ? `() => setSelected(${selected})` : value === 'action' ? 'onAction' : value;
  return `${name}={${call}}`;
}

const utilities = {
  glyph: 'shrink-0', caption: 'min-w-0', detail: 'block font-normal', cta: 'inline-flex items-center justify-center gap-2',
  'tab-list': 'flex flex-wrap gap-1', features: 'grid list-none gap-2', track: 'relative', summary: 'flex items-center cursor-pointer',
  price: 'flex items-center gap-2', 'field-wrap': 'relative flex items-center min-w-0', message: 'min-w-0 flex-1',
};

export function markup(design, scope, format) {
  const html = format === 'HTML', vue = format === 'Vue', jsx = !html && !vue;
  const values = bindings(design, 'default', scope, 0);
  const attribute = ([key, value]) => {
    if (key.startsWith('on')) return html ? (value === 'action' ? 'data-action' : '') : handler(key, value, vue);
    const name = jsx ? key : htmlNames[key] || key;
    if (value?.key) {
      if (html) value = values[value.key];
      else return vue ? `:${name}="${expression(value.key)}"` : `${name}={${expression(value.key)}}`;
    }
    if (typeof value === 'boolean' && !key.startsWith('aria-')) return value ? name : '';
    if (jsx && typeof value === 'number') return `${name}={${value}}`;
    return `${name}="${escape(value)}"`;
  };
  function write(node, indent = '') {
    const { tag, part, attrs, children } = node;
    let classes = indent ? part : scope;
    if (format === 'Tailwind') {
      const extra = indent ? utilities[part] : 'relative max-w-full min-w-0 items-center box-border motion-reduce:transition-none';
      if (extra) classes += ' ' + extra;
    }
    const props = Object.entries({ ...(classes ? { [jsx ? 'className' : 'class']: classes } : {}), ...attrs }).map(attribute).filter(Boolean);
    if (!html && !indent) {
      const triggers = motionTriggers(design);
      if (['pointer', 'scroll', 'click'].some((id) => triggers.has(id))) props.push(vue ? 'ref="motionRef"' : 'ref={motionRef}');
      if (triggers.has('exit')) props.push(vue ? ':data-exiting="exiting"' : 'data-exiting={exiting}');
    }
    if (vue && !indent && design.type === 'toast') props.push('v-if="!gone"');
    const head = indent + '<' + [tag, ...props].join(' ');
    if (tag === 'input') return head + (jsx || vue ? ' />' : '>');
    const nested = children.some((child) => child.tag);
    const content = children.map((child) => {
      if (child.tag) return write(child, indent + '  ');
      const value = child.key ? expression(child.key) : literal(child);
      const text = html ? escape(child.key ? values[child.key] : child)
        : vue ? `{{ ${value} }}` : `{${value}}`;
      return (nested ? indent + '  ' : '') + text;
    }).join('\n');
    return head + '>' + (nested ? `\n${content}\n${indent}` : content) + `</${tag}>`;
  }
  return write(structure(design));
}
