import { parseSource, walk } from '../repository/sourceAnalysis.js';
import { isPlainColor } from './cssSource.js';
import { applyCuts, offsetAt } from './files.js';
import { startTags } from './html.js';

// Finds the tag that draws a part of the page, in HTML or JSX, and writes changes into it.

export const isMarkup = (path) => /\.html?$/i.test(path);
export const isJsx = (path) => /\.[cm]?[jt]sx?$/i.test(path);

const trees = new Map(); // the last few files, because parsing one takes a moment
function jsxTags(text, path) {
  const kept = trees.get(path);
  if (kept?.text === text) return kept.tags;
  const tags = [];
  walk(parseSource(text, path).program, (node) => { if (node.type === 'JSXElement') tags.push(node); });
  trees.set(path, { text, tags });
  if (trees.size > 24) trees.delete(trees.keys().next().value);
  return tags;
}

const nameOfTag = (name) => (name.type === 'JSXMemberExpression' ? `${nameOfTag(name.object)}.${name.property.name}` : name.name?.name ?? name.name);
const camel = (prop) => (prop.startsWith('--') ? prop : prop.replace(/-([a-z])/g, (_, char) => char.toUpperCase()));

/**
 * The tag at a line and column:
 * { type, name, start, end, at, classes: { from, to, value } | null, parts, style, text }. `at` is where a new attribute can go.
 */
export function findTag(source, path, line, column) {
  const offset = offsetAt(source, line, column || 1);
  if (offset < 0) return null;
  if (isMarkup(path)) {
    const tag = startTags(source).find((item) => (column ? item.start === offset : item.start >= offset));
    if (!tag) return null;
    const attr = (name) => tag.attrs.find((item) => item.name === name), classes = attr('class'), style = attr('style');
    const close = source.indexOf('<', tag.end), inner = close < 0 ? '' : source.slice(tag.end, close);
    return {
      type: 'html', name: tag.name, start: tag.start, end: tag.end, at: tag.nameEnd, classes: classes ? { from: classes.start, to: classes.end, value: classes.value } : null,
      style: style ? { from: style.start, to: style.end, value: style.value } : null, isStyleFixed: false,
      text: inner.trim() && source.slice(close, close + 2 + tag.name.length).toLowerCase() === `</${tag.name}` ? { from: tag.end, to: close, value: inner } : null,
    };
  }
  if (!isJsx(path)) return null;
  const tags = jsxTags(source, path), found = tags.find((node) => node.openingElement.start === offset) || (column ? null : tags.find((node) => node.openingElement.loc.start.line === line));
  if (!found) return null;
  const { openingElement: tag, children } = found, attr = (name) => tag.attributes.find((item) => item.name?.name === name), classes = attr('className') || attr('class'), style = attr('style');
  const value = classes?.value, expression = value?.type === 'JSXExpressionContainer' ? value.expression : null, literal = value?.type === 'StringLiteral' ? value : expression?.type === 'StringLiteral' ? expression : null;
  const shown = children.filter((child) => child.type !== 'JSXText' || child.value.trim());
  return {
    type: 'jsx', name: nameOfTag(tag.name), start: tag.start, end: tag.end, at: (tag.typeArguments || tag.typeParameters || tag.name).end, className: classes?.name.name || 'className',
    classes: literal ? { from: literal.start, to: literal.end, value: literal.value } : null,
    // A class with a changing part, such as `btn ${size}`: the fixed pieces can be edited, the changing ones can't.
    parts: expression?.type === 'TemplateLiteral' ? expression.quasis.map((part) => ({ from: part.start, to: part.end, value: part.value.raw })) : null,
    isClassFixed: Boolean(classes && !literal && expression?.type !== 'TemplateLiteral'),
    style: style?.value?.expression?.type === 'ObjectExpression' ? style.value.expression : null, isStyleFixed: Boolean(style && style.value?.expression?.type !== 'ObjectExpression'),
    text: shown.length === 1 && shown[0].type === 'JSXText' ? { from: shown[0].start, to: shown[0].end, value: shown[0].value } : null,
  };
}

const words = (value) => value.split(/\s+/).filter(Boolean);

/** Takes class names out and puts new ones in. Returns cuts, or null when the class is made by code. */
export function editClasses(tag, { drop = [], add = [] }) {
  if (tag.isClassFixed) return null;
  if (tag.parts) {
    const at = tag.parts.length - 1;
    return tag.parts.flatMap((part, i) => {
      const kept = part.value.split(/(\s+)/).filter((piece) => !drop.includes(piece)).join(''), next = i === at && add.length ? `${kept}${/\s$/.test(kept) ? '' : ' '}${add.join(' ')}` : kept;
      return next === part.value ? [] : [[part.from, part.to, next]];
    });
  }
  const next = [...words(tag.classes?.value || '').filter((name) => !drop.includes(name) && !add.includes(name)), ...add].join(' ');
  if (tag.type === 'html') return tag.classes ? [[tag.classes.from, tag.classes.to, `class="${next}"`]] : [[tag.at, tag.at, ` class="${next}"`]];
  return tag.classes ? [[tag.classes.from, tag.classes.to, JSON.stringify(next)]] : [[tag.at, tag.at, ` ${tag.className}="${next}"`]];
}

/** The styles in a style="…". The `;` in a picture's address and in `&quot;` does not end one. */
const stylesIn = (text) => (text.match(/(?:&#?\w+;|"[^"]*"|'[^']*'|\([^()]*\)|[^;])+/g) || []).map((item) => item.trim()).filter(Boolean).map((item) => ({ item, prop: item.split(':')[0].trim().toLowerCase(), value: item.slice(item.indexOf(':') + 1).trim() }));
/** The name a new value goes under: a new colour takes the place of `background: #eee`. */
const nameFor = (prop, valueOf) => (prop === 'background-color' && valueOf(prop) === undefined && isPlainColor(valueOf('background') ?? '') ? 'background' : prop);

/** Sets styles on the tag itself. Returns cuts, or null when its style is made by code. */
export function editStyle(tag, styles) {
  if (tag.isStyleFixed) return null;
  let entries = Object.entries(styles);
  if (tag.type === 'html') {
    const old = stylesIn(tag.style?.value || '');
    entries = entries.map(([prop, value]) => [nameFor(prop, (name) => old.findLast((item) => item.prop === name)?.value), value]);
    const kept = old.filter(({ prop }) => !entries.some(([name]) => name === prop)).map(({ item }) => item);
    const next = [...kept, ...entries.map(([prop, value]) => `${prop}: ${value}`)].join('; ').replace(/"/g, "'");
    return tag.style ? [[tag.style.from, tag.style.to, `style="${next}"`]] : [[tag.at, tag.at, ` style="${next}"`]];
  }
  const quoted = (value) => `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`, key = (prop) => (prop.startsWith('--') ? `'${prop}'` : camel(prop));
  if (!tag.style) return [[tag.at, tag.at, ` style={{ ${entries.map(([prop, value]) => `${key(prop)}: ${quoted(value)}`).join(', ')} }}`]];
  const cuts = [], fresh = [], oldOf = (prop) => tag.style.properties.find((item) => (item.key?.name ?? item.key?.value) === camel(prop));
  for (const [prop, value] of entries) {
    const old = oldOf(nameFor(prop, (name) => { const found = oldOf(name)?.value; return found && (found.type === 'StringLiteral' ? found.value : ''); }));
    if (old) cuts.push([old.value.start, old.value.end, quoted(value)]);
    else fresh.push(`${key(prop)}: ${quoted(value)}`);
  }
  if (fresh.length) {
    const last = tag.style.properties.at(-1), at = last ? last.end : tag.style.start + 1;
    cuts.push([at, at, last ? `, ${fresh.join(', ')}` : ` ${fresh.join(', ')} `]);
  }
  return cuts;
}

/** Replaces the words of a tag that holds nothing else. Returns cuts, or null when the words come from data. */
export function editText(tag, value) {
  if (!tag.text) return null;
  const [, before, , after] = tag.text.value.match(/^(\s*)([^]*?)(\s*)$/);
  const safe = tag.type === 'html' ? value.replace(/&/g, '&amp;').replace(/</g, '&lt;') : /[{}<>&]/.test(value) ? `{${JSON.stringify(value)}}` : value;
  return [[tag.text.from, tag.text.to, `${before}${safe}${after}`]];
}

/** A quick check that the edited code can still be read. */
export function stillReads(text, path) {
  if (!isJsx(path)) return true;
  try { return !parseSource(text, path).errors?.length; } catch { return false; }
}
export { applyCuts };
