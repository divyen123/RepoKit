import { textOf } from './files.js';
import { startTags } from './html.js';
import { styleText, VOID } from './tree.js';

// Writes the built page as a new file, in the language of the project.

const NAMES = { class: 'className', for: 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly', maxlength: 'maxLength', minlength: 'minLength', colspan: 'colSpan', rowspan: 'rowSpan', autocomplete: 'autoComplete', inputmode: 'inputMode', spellcheck: 'spellCheck', srcset: 'srcSet', viewbox: 'viewBox', contenteditable: 'contentEditable', crossorigin: 'crossOrigin', datetime: 'dateTime', enctype: 'encType', novalidate: 'noValidate', 'xlink:href': 'xlinkHref', 'xml:space': 'xmlSpace' };
const FLAGS = new Set(['checked', 'disabled', 'hidden', 'multiple', 'open', 'readonly', 'required', 'selected', 'novalidate', 'loop', 'muted', 'controls', 'playsinline']);
const camel = (name) => name.replace(/-([a-z])/g, (_, char) => char.toUpperCase());
const ONE_LINE = 110;

// Tailwind has short names for these steps of 4 pixels, in every version.
const STEPS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96]);
const WORDS = {
  display: { flex: 'flex', grid: 'grid' }, 'flex-direction': { row: '', column: 'flex-col' }, 'flex-wrap': { wrap: 'flex-wrap', nowrap: '' },
  'align-items': { stretch: '', center: 'items-center', 'flex-start': 'items-start', 'flex-end': 'items-end', baseline: 'items-baseline' },
  'justify-content': { 'flex-start': '', center: 'justify-center', 'flex-end': 'justify-end', 'space-between': 'justify-between' },
  flex: { '1 1 0': 'flex-1', none: 'flex-none' }, width: { '100%': 'w-full' }, 'text-align': { left: 'text-left', center: 'text-center', right: 'text-right' },
};
const SHORT = { gap: 'gap', padding: 'p', 'padding-top': 'pt', 'padding-right': 'pr', 'padding-bottom': 'pb', 'padding-left': 'pl', margin: 'm', 'margin-top': 'mt', 'margin-right': 'mr', 'margin-bottom': 'mb', 'margin-left': 'ml', width: 'w', height: 'h', 'min-width': 'min-w', 'max-width': 'max-w', 'border-radius': 'rounded', 'background-color': 'bg', color: 'text', 'font-size': 'text', 'font-weight': 'font', 'line-height': 'leading', 'border-width': 'border', 'border-color': 'border' };
function tailwindName(prop, value) {
  const word = WORDS[prop]?.[value];
  if (word !== undefined) return word;
  const px = value.match(/^(\d+(?:\.\d+)?)px$/), step = px && Number(px[1]) / 4;
  if (step !== null && STEPS.has(step) && /^(?:gap|p|m|w|h)/.test(SHORT[prop] || '')) return `${SHORT[prop]}-${step}`;
  const inside = value.replace(/,\s+/g, ',').replace(/\s+/g, '_');
  return SHORT[prop] ? `${SHORT[prop]}-[${inside}]` : `[${prop}:${inside}]`;
}

/** Attributes and styles of one element. A row or column has no classes of its own, so Tailwind names always win there. */
function attributes(node, { isJsx, isTailwind }) {
  const attrs = { ...node.attrs };
  let style = node.style;
  if (isTailwind && node.box && !attrs.class) { attrs.class = Object.entries(style).map(([prop, value]) => tailwindName(prop, value)).filter(Boolean).join(' '); style = {}; }
  if (attrs['data-rk-file']) attrs.src = attrs['data-rk-file'];
  const parts = [];
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('data-rk') || (value === '' && name === 'class')) continue;
    if (!isJsx) { parts.push(FLAGS.has(name) ? name : `${name}="${String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`); continue; }
    if (node.tag === 'option' && name === 'selected') continue;
    const jsxName = node.tag === 'input' && name === 'value' && !/^(?:submit|button|reset|radio|checkbox)$/.test(attrs.type) ? 'defaultValue' : name === 'checked' ? 'defaultChecked' : NAMES[name] || (/^(?:aria|data)-/.test(name) ? name : camel(name));
    parts.push(FLAGS.has(name) ? jsxName : /["\\\n&]/.test(value) ? `${jsxName}={${JSON.stringify(String(value))}}` : `${jsxName}="${value}"`);
  }
  if (Object.keys(style).length) parts.push(isJsx ? `style={{ ${Object.entries(style).map(([prop, value]) => `${prop.startsWith('--') ? `'${prop}'` : camel(prop)}: '${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`).join(', ')} }}` : `style="${styleText(style).replace(/"/g, "'")}"`);
  return parts.length ? ` ${parts.join(' ')}` : '';
}

function words(text, isJsx) {
  const plain = text.replace(/\s+/g, ' ');
  if (!isJsx) return plain.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return /[{}<>&]/.test(plain) ? `{${JSON.stringify(plain)}}` : plain;
}

/** An element as lines of code. Short ones stay on one line. */
export function writeElement(node, options, indent = '') {
  if (typeof node === 'string') return `${indent}${words(node, options.isJsx).trim()}`;
  const open = `<${node.tag}${attributes(node, options)}`, children = node.children.filter((child) => typeof child !== 'string' || child.trim());
  if (VOID.has(node.tag)) return `${indent}${open}${options.isJsx ? ' />' : '>'}`;
  if (!children.length) return `${indent}${open}${options.isJsx ? ' />' : `></${node.tag}>`}`;
  const inline = node.children.map((child) => (typeof child === 'string' ? words(child, options.isJsx) : writeElement(child, options))).join('').trim();
  const line = `${indent}${open}>${inline}</${node.tag}>`;
  if (children.every((child) => typeof child === 'string') || (!inline.includes('\n') && line.length <= ONE_LINE && !children.every((child) => typeof child !== 'string' && child.children.length))) return line;
  if (children.some((child) => typeof child === 'string') && !inline.includes('\n')) return line;
  // A space between words and an element gets lost at the end of a line in JSX, so it is written out.
  const space = (child, at) => (options.isJsx && typeof child === 'string' ? [at > 0 && /^\s/.test(child) ? "{' '}" : '', at < children.length - 1 && /\s$/.test(child) ? "{' '}" : ''] : ['', '']);
  const lines = children.map((child, at) => { const [before, after] = space(child, at); return typeof child === 'string' ? `${indent}  ${before}${words(child, options.isJsx).trim()}${after}` : writeElement(child, options, `${indent}  `); });
  return `${indent}${open}>\n${lines.join('\n')}\n${indent}</${node.tag}>`;
}

const PAGES = /^(?:.*\/)?(?:pages|views|screens|routes)\/[^/]+\.(?:jsx|tsx|vue|svelte)$/i, NEXT = /^((?:.*\/)?app)\/(?:.*\/)?page\.([jt]sx)$/;
export const componentName = (title) => { const name = title.normalize('NFKD').replace(/[^\w\s-]/g, '').split(/[\s_-]+/).filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(''); return /^[A-Z]/.test(name) ? name : `Page${name}`; };
export const slugOf = (title) => title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s-]+/g, '-') || 'new-page';

/** Where the new page belongs and in which language: { path, format }. `example` is a file the copied page came from. */
export function placeFor(files, page, title, sources = []) {
  const paths = Object.keys(files || {});
  if (page.source !== 'bookmark') return { path: `${page.url.includes('/') ? `${page.url.slice(0, page.url.lastIndexOf('/'))}/` : ''}${slugOf(title)}.html`, format: 'html' };
  const next = paths.map((path) => path.match(NEXT)).find(Boolean);
  if (next) return { path: `${next[1]}/${slugOf(title)}/page.${next[2]}`, format: 'jsx' };
  const count = (pattern) => sources.filter((path) => pattern.test(path)).length || paths.filter((path) => pattern.test(path)).length;
  const ending = [['tsx', count(/\.tsx$/)], ['jsx', count(/\.jsx$/)], ['vue', count(/\.vue$/)], ['svelte', count(/\.svelte$/)]].sort((a, b) => b[1] - a[1])[0], kind = ending[1] ? ending[0] : 'jsx';
  const folder = paths.find((path) => PAGES.test(path) && path.endsWith(kind)) || paths.find((path) => path.endsWith(`.${kind}`)) || 'src/x';
  return { path: `${folder.includes('/') ? `${folder.slice(0, folder.lastIndexOf('/'))}/` : ''}${componentName(title)}.${kind}`, format: kind === 'vue' || kind === 'svelte' ? kind : 'jsx' };
}

/** The whole file. A plain HTML page keeps the head of the page its parts came from, so that it finds the same styles. */
export function writePage({ tree, title, path, format, isTailwind, files, page }) {
  const options = { isJsx: format === 'jsx', isTailwind };
  if (format === 'jsx') return `export default function ${path.endsWith('/page.jsx') || path.endsWith('/page.tsx') ? `${componentName(title)}Page` : componentName(title)}() {\n  return (\n${writeElement(tree, options, '    ')}\n  );\n}\n`;
  if (format === 'vue') return `<template>\n${writeElement(tree, options, '  ')}\n</template>\n`;
  if (format === 'svelte') return `${writeElement(tree, options)}\n`;
  const source = textOf(files, page.url) || '', safe = title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const head = source.match(/<head[^>]*>[^]*?<\/head>/i)?.[0].replace(/<title[^>]*>[^<]*<\/title>/i, () => `<title>${safe}</title>`) || `<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${safe}</title>\n</head>`;
  const tags = startTags(source), openTag = (name) => { const tag = tags.find((item) => item.name === name); return tag ? source.slice(tag.start, tag.end) : `<${name}>`; };
  return `<!doctype html>\n${openTag('html')}\n${head}\n${openTag('body')}\n${writeElement(tree, options, '  ')}\n</body>\n</html>\n`;
}
