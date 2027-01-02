import { loudClass } from './classes.js';
import { textOf } from './files.js';
import { startTags } from './html.js';
import { dataField, PAGE_STATES } from './states.js';
import { mainOf, pageExtras, styleText, VOID } from './tree.js';

// Writes the built page as a new file, in the language of the project.

const NAMES = { class: 'className', for: 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly', maxlength: 'maxLength', minlength: 'minLength', colspan: 'colSpan', rowspan: 'rowSpan', autocomplete: 'autoComplete', inputmode: 'inputMode', spellcheck: 'spellCheck', srcset: 'srcSet', viewbox: 'viewBox', contenteditable: 'contentEditable', crossorigin: 'crossOrigin', datetime: 'dateTime', enctype: 'encType', novalidate: 'noValidate', 'xlink:href': 'xlinkHref', 'xml:space': 'xmlSpace' };
const FLAGS = new Set(['checked', 'disabled', 'hidden', 'inert', 'multiple', 'open', 'readonly', 'required', 'selected', 'novalidate', 'loop', 'muted', 'controls', 'playsinline']);
const camel = (name) => name.replace(/-([a-z])/g, (_, char) => char.toUpperCase());
const ONE_LINE = 110;

// Tailwind has short names for these steps of 4 pixels, in every version.
const STEPS = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96]);
const WORDS = {
  display: { flex: 'flex', grid: 'grid', block: 'block' }, 'flex-direction': { row: '', column: 'flex-col' }, 'flex-wrap': { wrap: 'flex-wrap', nowrap: '' },
  'align-items': { stretch: '', center: 'items-center', 'flex-start': 'items-start', 'flex-end': 'items-end', baseline: 'items-baseline' },
  'justify-content': { 'flex-start': '', center: 'justify-center', 'flex-end': 'justify-end', 'space-between': 'justify-between' },
  flex: { '1 1 0': 'flex-1', none: 'flex-none' }, width: { '100%': 'w-full' }, 'text-align': { left: 'text-left', center: 'text-center', right: 'text-right' },
  'align-self': { 'flex-start': 'self-start', center: 'self-center', 'flex-end': 'self-end', stretch: 'self-stretch' }, 'min-height': { '100vh': 'min-h-screen' }, color: { inherit: 'text-inherit' }, background: { transparent: 'bg-transparent' }, border: { 0: 'border-0' }, cursor: { pointer: 'cursor-pointer' }, 'object-fit': { cover: 'object-cover', contain: 'object-contain' },
  'font-weight': { 400: 'font-normal', 500: 'font-medium', 600: 'font-semibold', 700: 'font-bold' },
};
const SHORT = { gap: 'gap', padding: 'p', 'padding-top': 'pt', 'padding-right': 'pr', 'padding-bottom': 'pb', 'padding-left': 'pl', margin: 'm', 'margin-top': 'mt', 'margin-right': 'mr', 'margin-bottom': 'mb', 'margin-left': 'ml', width: 'w', height: 'h', 'min-width': 'min-w', 'max-width': 'max-w', 'border-radius': 'rounded', 'background-color': 'bg', color: 'text', 'font-size': 'text', 'font-weight': 'font', 'line-height': 'leading', 'border-width': 'border', 'border-color': 'border' };
function tailwindName(prop, value) {
  const word = WORDS[prop]?.[value];
  if (word !== undefined) return word;
  const even = prop === 'grid-template-columns' && value.match(/^repeat\((\d+), minmax\(0, 1fr\)\)$/);
  if (even) return `grid-cols-${even[1]}`;
  const px = value.match(/^(\d+(?:\.\d+)?)(?:px)?$/), step = px && (value.endsWith('px') || px[1] === '0') ? Number(px[1]) / 4 : null;
  if (step !== null && STEPS.has(step) && /^(?:gap|p|m|w|h)/.test(SHORT[prop] || '')) return `${SHORT[prop]}-${step}`;
  const inside = value.replace(/,\s+/g, ',').replace(/\s+/g, '_');
  return SHORT[prop] ? `${SHORT[prop]}-[${inside}]` : `[${prop}:${inside}]`;
}

const folderOf = (path) => path.split('/').slice(0, -1);
/** The way from one file of the project to another, such as `../images/boat.png`. */
function wayTo(from, to) { const here = folderOf(from), there = to.split('/'); let same = 0; while (same < here.length && here[same] === there[same]) same += 1; return [...here.slice(same).map(() => '..'), ...there.slice(same)].join('/'); }

/**
 * What the new file has to call the pictures of the page that was copied. The copy knows them by their place in the project, or by the
 * address they had. In an app, files of `public` keep their address and all others are brought in with an import.
 */
function namesFor({ path, format, files, page, states }) {
  const imports = new Map(), root = page?.url && !/^https?:/.test(page.url) ? folderOf(page.url).map((_, i, all) => all.slice(0, i + 1).join('/')).findLast((folder) => files && `${folder}/package.json` in files) : '', top = root ? `${root}/` : '';
  function own(file, download) {
    const inApp = file.startsWith(top) ? file.slice(top.length) : file, open = inApp.match(/^(?:public|static)\/(.+)$/), way = wayTo(path, file);
    if (format === 'html') return encodeURI(way);
    if (open) return `/${encodeURI(open[1])}`;
    const relative = way.startsWith('.') ? way : `./${way}`;
    if (format === 'vue' && !download) return relative;
    if (!imports.has(file)) {
      const word = file.split('/').pop().replace(/\.[^.]*$/, '').toLowerCase().replace(/[^a-z\d]+$/, '').replace(/[^a-z\d]+(.)/g, (_all, char) => char.toUpperCase());
      const name = /^[a-z]/.test(word) ? word : `picture${word}`, taken = [...imports.values()].map((item) => item.name);
      let free = name;
      if (states) taken.push('data', 'state', 'onRetry');
      for (let i = 2; taken.includes(free); i++) free = `${name}${i}`;
      imports.set(file, { name: free, way: relative, download });
    }
    return { code: `${imports.get(file).name}${!download && /(?:^|\/)page\.[jt]sx$/.test(path) ? '.src' : ''}` };
  }
  const local = (() => { try { return new URL(page?.url).origin; } catch { return null; } })();
  /** `file` is a place in the project or a full address. */
  function nameOf(file, download = false) {
    if (!/^[a-z]+:/i.test(file)) return own(file, download);
    const url = new URL(file);
    if (url.origin !== local) return file;
    const place = decodeURI(url.pathname).slice(1);
    return place.startsWith('src/') ? own(top + place) : url.pathname;
  }
  return { nameOf, imports };
}

const OWN_URL = /url\(\s*["']?blob:[^"')]*#rk=([^"')]+)["']?\s*\)/g;
/** A value with the names of pictures in it, as text or as { code }. Svelte takes code in the middle of a text. */
function namedStyle(value, nameOf, isJsx) {
  if (!String(value).includes('#rk=')) return value;
  let isCode = false;
  const text = value.replace(OWN_URL, (_, name) => { const put = nameOf(decodeURI(name)); if (put.code && isJsx) isCode = true; return put.code ? `url(${isJsx ? '$' : ''}{${put.code}})` : `url("${put}")`; });
  return isCode ? { code: `\`${text}\`` } : text;
}

/** Attributes and styles of one element. What has no class of its own can take Tailwind names, because nothing in them can lose against another one. */
function attributes(node, { isJsx, tailwind, nameOf, loudIn = () => [], ruleFor, path, format, dynamic }) {
  const attrs = { ...node.attrs };
  if (node.attachment && nameOf) {
    const local = [...folderOf(path), node.attachment.name].join('/');
    attrs[node.tag === 'a' ? 'href' : 'src'] = nameOf(local, node.tag === 'a');
  }
  let style = nameOf ? Object.fromEntries(Object.entries(node.style).map(([prop, value]) => [prop, namedStyle(value, nameOf, isJsx)])) : node.style;
  const loud = loudIn(node), without = (names) => Object.fromEntries(Object.entries(style).filter(([prop]) => !names.includes(prop))), addClass = (name) => { attrs.class = [attrs.class, name].filter(Boolean).join(' '); };
  const asClasses = (names) => names.map((prop) => { const name = tailwindName(prop, style[prop]); return name && loud.includes(prop) ? loudClass(name, tailwind) : name; }).filter(Boolean).join(' '), hasNoCode = (prop) => !style[prop].code;
  // A class that says !important wins against all others, so these fit beside the classes that a part has.
  const named = !tailwind ? [] : !attrs.class && Object.keys(style).every(hasNoCode) ? Object.keys(style) : loud.filter(hasNoCode);
  if (named.length) { addClass(asClasses(named)); style = without(named); }
  const left = loud.filter((prop) => prop in style);
  // React can't write !important onto a tag, so these styles get a rule of their own.
  if (isJsx && left.length) { addClass(ruleFor(left.map((prop) => `${prop}: ${style[prop].code?.slice(1, -1) || style[prop]} !important`).join('; '))); style = without(left); }
  if (attrs['data-rk-file']) attrs.src = nameOf ? nameOf(attrs['data-rk-file']) : attrs['data-rk-file'];
  const parts = [];
  if (dynamic && node.tag === 'button' && node.attrs['data-rk-retry'] === 'true') parts.push('onClick={onRetry}');
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('data-rk') || (value === '' && name === 'class')) continue;
    if (value?.code) { parts.push(format === 'vue' ? `:${name}="${value.code}"` : `${name}={${value.code}}`); continue; }
    if (!isJsx) { parts.push(FLAGS.has(name) ? name : `${name}="${literal(String(value), format).replace(/"/g, '&quot;')}"`); continue; }
    if (node.tag === 'option' && name === 'selected') continue;
    const jsxName = node.tag === 'input' && name === 'value' && !/^(?:submit|button|reset|radio|checkbox)$/.test(attrs.type) ? 'defaultValue' : name === 'checked' ? 'defaultChecked' : NAMES[name] || (/^(?:aria|data)-/.test(name) ? name : camel(name));
    parts.push(FLAGS.has(name) ? jsxName : /["\\\n&]/.test(value) ? `${jsxName}={${JSON.stringify(String(value))}}` : `${jsxName}="${value}"`);
  }
  if (Object.keys(style).length) parts.push(isJsx ? `style={{ ${Object.entries(style).map(([prop, value]) => `${prop.startsWith('--') ? `'${prop}'` : camel(prop)}: ${value.code || `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`}`).join(', ')} }}` : `style="${styleText(style, (prop) => left.includes(prop)).replace(/"/g, "'")}"`);
  return parts.length ? ` ${parts.join(' ')}` : '';
}

// Labels and attributes are literal text, including template delimiters in a user's component.
function literal(text, format) {
  const html = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return format === 'vue' || format === 'svelte' ? html.replace(/{/g, '&#123;').replace(/}/g, '&#125;') : html;
}

function words(text, { isJsx, format }) {
  const plain = text.replace(/\s+/g, ' ');
  if (!isJsx) return literal(plain, format);
  return /[{}<>&]/.test(plain) ? `{${JSON.stringify(plain)}}` : plain;
}

/** An element as lines of code. Short ones stay on one line. */
export function writeElement(node, options, indent = '') {
  if (typeof node === 'string') return `${indent}${words(node, options).trim()}`;
  if (options.binding && (node.each || node.condition)) {
    const content = writeElement({ ...node, each: null, condition: null }, options, indent + '  ');
    const test = node.condition ? node.condition + ' && ' : '';
    const expression = test + '(\n' + content + '\n' + indent + ')';
    const wrapped = node.each ? '(' + node.each + ' ?? []).map((item, index) => ' + expression + ')' : expression;
    return indent + '{' + wrapped + '}';
  }
  const open = `<${node.tag}${attributes(node, options)}`, children = node.children.filter((child) => typeof child !== 'string' || child.trim());
  if (options.binding && node.boundText) return indent + open + '>{' + node.boundText + '}</' + node.tag + '>';
  if (VOID.has(node.tag)) return `${indent}${open}${options.isJsx ? ' />' : '>'}`;
  if (!children.length) return `${indent}${open}${options.isJsx ? ' />' : `></${node.tag}>`}`;
  const key = node.attrs['data-rk-prop'];
  if (options.dynamic && dataField(key) && children.length === 1 && typeof children[0] === 'string') {
    return `${indent}${open}>{data?.[${JSON.stringify(key)}] ?? ${JSON.stringify(children[0])}}</${node.tag}>`;
  }
  const inline = node.children.map((child) => (typeof child === 'string' ? words(child, options) : writeElement(child, options))).join('').trim();
  const line = `${indent}${open}>${inline}</${node.tag}>`;
  if (children.every((child) => typeof child === 'string') || (!inline.includes('\n') && line.length <= ONE_LINE && !children.every((child) => typeof child !== 'string' && child.children.length))) return line;
  if (children.some((child) => typeof child === 'string') && !inline.includes('\n')) return line;
  // A space between words and an element gets lost at the end of a line in JSX, so it is written out.
  const space = (child, at) => (options.isJsx && typeof child === 'string' ? [at > 0 && /^\s/.test(child) ? "{' '}" : '', at < children.length - 1 && /\s$/.test(child) ? "{' '}" : ''] : ['', '']);
  const lines = children.map((child, at) => { const [before, after] = space(child, at); return typeof child === 'string' ? `${indent}  ${before}${words(child, options).trim()}${after}` : writeElement(child, options, `${indent}  `); });
  return `${indent}${open}>\n${lines.join('\n')}\n${indent}</${node.tag}>`;
}

const PAGES = /^(?:.*\/)?(?:pages|views|screens|routes)\/[^/]+\.(?:jsx|tsx|vue|svelte)$/i, NEXT = /^((?:.*\/)?app)\/(?:.*\/)?page\.([jt]sx)$/;
export const componentName = (title) => { const name = title.normalize('NFKD').replace(/[^\w\s-]/g, '').split(/[\s_-]+/).filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(''); return /^[A-Z]/.test(name) ? name : `Page${name}`; };
export const slugOf = (title) => title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s-]+/g, '-') || 'new-page';

/** Where the new page belongs and in which language: { path, format }. `example` is a file the copied page came from. */
export function placeFor(files, page, title, sources = []) {
  // A folder can hold several apps. The new page belongs into the one that its parts came from.
  const home = /^https?:/.test(page.url) ? '' : page.url.slice(0, page.url.lastIndexOf('/') + 1), all = Object.keys(files || {}).filter((path) => !/(?:^|\/)\./.test(path)), near = all.filter((path) => path.startsWith(home)), paths = near.length ? near : all;
  if (page.source !== 'bookmark' && !page.isApp) return { path: `${page.url.includes('/') ? `${page.url.slice(0, page.url.lastIndexOf('/'))}/` : ''}${slugOf(title)}.html`, format: 'html' };
  const next = paths.map((path) => path.match(NEXT)).find(Boolean);
  if (next) return { path: `${next[1]}/${slugOf(title)}/page.${next[2]}`, format: 'jsx' };
  const count = (pattern) => sources.filter((path) => pattern.test(path)).length || paths.filter((path) => pattern.test(path)).length;
  const ending = [['tsx', count(/\.tsx$/)], ['jsx', count(/\.jsx$/)], ['vue', count(/\.vue$/)], ['svelte', count(/\.svelte$/)]].sort((a, b) => b[1] - a[1])[0], kind = ending[1] ? ending[0] : 'jsx';
  const folder = paths.find((path) => PAGES.test(path) && path.endsWith(kind)) || paths.find((path) => path.endsWith(`.${kind}`)) || 'src/x';
  return { path: `${folder.includes('/') ? `${folder.slice(0, folder.lastIndexOf('/'))}/` : ''}${componentName(title)}.${kind}`, format: kind === 'vue' || kind === 'svelte' ? kind : 'jsx' };
}

/** The parts to write. The box around the page is left out when it has no look of its own, and so is a main part with nothing in it. */
function partsOf(tree) {
  const main = mainOf(tree), used = main?.children.filter((child) => typeof child === 'string' || !child.isAuto || child.children.length), parts = tree.children.flatMap((child) => (child !== main ? [child] : used.length ? [{ ...main, children: used }] : []));
  return Object.keys(tree.style).length ? [{ ...tree, children: parts }] : parts;
}

/**
 * The whole file. A plain HTML page keeps the head of the page its parts came from, so that it finds the same styles. `tailwind` is the version
 * that the project uses, or 0. `loudIn(node)` names the styles that only win with !important.
 */
export function writePage({ tree, title, path, format, tailwind, loudIn, files, page, states, binding }) {
  const { css } = pageExtras(tree);
  const styles = css ? `\n<style>\n${css}\n</style>\n` : '';
  const rules = new Map(), ruleFor = (text) => { if (!rules.has(text)) rules.set(text, `${slugOf(title)}-${rules.size + 1}`); return rules.get(text); };
  const { nameOf, imports } = namesFor({ path, format, files, page, states }), options = { path, format, isJsx: format === 'jsx', tailwind, nameOf, loudIn, ruleFor, binding }, parts = partsOf(tree), write = (indent) => parts.map((part) => writeElement(part, options, indent)).join('\n');
  // Bundlers can resolve a file URL without trying to parse a binary download as a JS module.
  const declarations = (indent) => [...imports.values()].map(({ name, way, download }) => download
    ? `${indent}const ${name} = new URL(${JSON.stringify(way)}, import.meta.url).href;\n`
    : `${indent}import ${name} from '${way}';\n`).join('');
  if (format === 'jsx' && states) {
    const branches = PAGE_STATES.map((state) => {
      rules.clear();
      const layout = states[state];
      const content = partsOf(layout).map((part) => writeElement(part, { ...options, dynamic: true }, '          '));
      const sheet = [pageExtras(layout).css, ...[...rules].map(([text, name]) => `.${name}:not(#_) { ${text}; }`)].filter(Boolean).join('\n');
      if (sheet) content.unshift(`          <style>{${JSON.stringify(sheet)}}</style>`);
      return [`    case "${state}":`, '      return (', '        <>', ...content, '        </>', '      );'].join('\n');
    });
    return `${declarations('')}export default function ${componentName(title)}({ state = "success", data = {}, onRetry }) {
  switch (state) {
${branches.join('\n')}
    default:
      return null;
  }
}
`;
  }
  if (format === 'jsx') {
    const lines = write(parts.length === 1 && !binding ? '    ' : '      ');
    // `:not(#_)` makes a rule count more than all rules that only name classes.
    const sheet = rules.size ? `      <style>{\`\n        /* The project marks these with !important, so this page has to as well. */\n${[...rules].map(([text, name]) => `        .${name}:not(#_) { ${text}; }`).join('\n')}\n      \`}</style>\n` : '';
    const rulesText = sheet + (css ? `      <style>{${JSON.stringify(css)}}</style>\n` : '');
    const body = parts.length > 1 || binding ? `    <>\n${rulesText}${lines}\n    </>` : rulesText ? `    <>\n${rulesText}${lines.replace(/^/gm, '  ')}\n    </>` : lines, brought = declarations('');
    if (binding) return brought + binding.types + 'export default function ' + componentName(title) + '(' + binding.signature + ') {\n  return (\n' + body + '\n  );\n}\n';
    return `${brought}${brought && '\n'}export default function ${path.endsWith('/page.jsx') || path.endsWith('/page.tsx') ? `${componentName(title)}Page` : componentName(title)}() {\n  return (\n${body}\n  );\n}\n`;
  }
  if (format === 'vue' || format === 'svelte') {
    const vue = format === 'vue', body = write(vue ? '  ' : ''), brought = declarations('  ');
    const script = brought && `<script${vue ? ' setup' : ''}>\n${brought}</script>\n\n`;
    if (vue) return script + `<template>\n${body}\n</template>\n` + styles;
    return script + body + '\n' + (css ? `\n<style>\n:global {\n${css}\n}\n</style>\n` : '');
  }
  const source = textOf(files, page.url) || '', safe = title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const head = source.match(/<head[^>]*>[^]*?<\/head>/i)?.[0].replace(/<title[^>]*>[^<]*<\/title>/i, () => `<title>${safe}</title>`) || `<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${safe}</title>\n</head>`;
  const tags = startTags(source), openTag = (name) => { const tag = tags.find((item) => item.name === name); return tag ? source.slice(tag.start, tag.end) : `<${name}>`; };
  const styled = css ? head.replace(/<\/head>/i, () => styles + '</head>') : head;
  return `<!doctype html>\n${openTag('html')}\n${styled}\n${openTag('body')}\n${write('  ')}\n</body>\n</html>\n`;
}
