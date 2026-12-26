import { shortenPath, shortNumber } from './svgPath.js';

// Makes a drawing smaller without changing how it looks: leaves out what editors wrote for themselves, and shortens
// paths and numbers. It works on the text, tag by tag, and leaves everything alone that it does not know.

const TAG = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>[]|\[[\s\S]*?\])*>|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[a-z][\w:.-]*(?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*\s*\/?>/gi, ATTRIBUTE = /([^\s=>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const NEEDED = /w3\.org\/(?:2000\/svg|1999\/xlink|1999\/xhtml|XML)/, NUMBERS = new Set(['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'width', 'height', 'stroke-width', 'stroke-dashoffset', 'points', 'transform', 'gradientTransform', 'patternTransform', 'stroke-dasharray']);
const USELESS = new Set(['version', 'enable-background', 'baseProfile', 'data-name', 'contentScriptType', 'contentStyleType']);

/** Enough digits for a drawing of this size: the finest step is far below what a screen can show. */
export const digitsFor = (size) => Math.min(5, Math.max(0, Math.ceil(Math.log10(2400 / (size || 24)))));

export function sizeOf(svg) {
  const head = /<svg\b[^>]*>/i.exec(svg)?.[0] || '', [, , width, height] = /viewBox\s*=\s*["']([^"']+)/i.exec(head)?.[1].trim().split(/[\s,]+/).map(Number) || [], own = (name) => parseFloat(new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)`, 'i').exec(head)?.[1]);
  return { width: width || own('width') || 300, height: height || own('height') || 150 };
}

// Shares of something (percent, gradients, clips that go from 0 to 1) are small numbers that move a lot.
const FINE_TAG = /^(?:linearGradient|radialGradient|pattern|filter|mask|clipPath)$/, SHARE_DIGITS = 4;
const shortNumbers = (value, digits) => value.replace(/-?(?:\d+\.\d+|\.\d+)(?:e[+-]?\d+)?(%?)/gi, (text, percent) => `${shortNumber(parseFloat(text), percent ? Math.max(2, digits) : digits)}${percent}`);
/** How much a drawing blows up its own parts. Those need more digits than the picture as a whole. */
function largestScale(text) {
  let most = 1;
  for (const [, name, list] of text.matchAll(/\b(scale|matrix)\(([^)]*)\)/g)) { const values = list.trim().split(/[\s,]+/).map(Number); most = Math.max(most, ...(name === 'scale' ? values : values.slice(0, 4)).map(Math.abs).filter(Number.isFinite)); }
  const [whole, ...inner] = [...text.matchAll(/viewBox\s*=\s*["']([^"']+)/gi)].map(([, box]) => Math.max(...box.trim().split(/[\s,]+/).slice(2).map(Number))).filter((size) => size > 0);
  return Math.max(most, ...inner.map((size) => whole / size));
}
/** Old Illustrator files keep addresses in a list at the top. Without that list the names must be written out. */
const fillNames = (text) => { const names = new Map([...text.matchAll(/<!ENTITY\s+([\w.-]+)\s+(?:"([^"]*)"|'([^']*)')\s*>/g)].map(([, name, a, b]) => [name, a ?? b])); return names.size ? text.replace(/&([\w.-]+);/g, (whole, name) => names.get(name) ?? whole) : text; };
const shortColor = (value) => value.replace(/#([\da-f])\1([\da-f])\2([\da-f])\3\b/gi, '#$1$2$3');

function shortTag(tag, digits, isWaste, hasWords) {
  const [, name] = /^<([\w:.-]+)/.exec(tag), isClosed = /\/>$/.test(tag), list = [];
  for (const [, key, double, single] of tag.slice(name.length + 1).matchAll(ATTRIBUTE)) {
    let value = double ?? single;
    if (USELESS.has(key) || (key === 'xml:space' && !hasWords) || isWaste(key) || (key.startsWith('xmlns:') && isWaste(`${key.slice(6)}:`))) continue;
    if (key === 'd') value = shortenPath(value, digits); else if (NUMBERS.has(key)) value = shortNumbers(value.trim().replace(/\s+/g, ' '), /transform/i.test(key) || FINE_TAG.test(name) ? Math.max(SHARE_DIGITS, digits + 2) : digits); else if (/^(?:fill|stroke|stop-color|color|style|flood-color)$/.test(key)) value = shortColor(value.trim());
    if (key === 'style' && !value) continue;
    list.push(`${key}="${value.replace(/"/g, '&quot;')}"`);
  }
  return `<${name}${list.length ? ` ${list.join(' ')}` : ''}${isClosed ? '/' : ''}>`;
}

export function shrinkSvg(source, wanted = digitsFor(Math.max(...Object.values(sizeOf(source))))) {
  if (!/<svg\b/i.test(source)) throw new Error('This file has no drawing in it.');
  const text = fillNames(source), hasWords = /<text\b/i.test(text), digits = Math.min(7, /objectBoundingBox/.test(text) ? Math.max(SHARE_DIGITS, wanted) : wanted + Math.ceil(Math.log10(largestScale(text))));
  // Editors mark their own things with a short name in front. What it stands for says whether browsers need it.
  const waste = new Set([...text.matchAll(/\sxmlns:([\w.-]+)\s*=\s*["']([^"']*)/g)].filter(([, , address]) => !NEEDED.test(address)).map(([, name]) => name)), isWaste = (name) => waste.has(/^([\w.-]+):/.exec(name)?.[1]);
  let out = '', from = 0, skipped = null, kept = 0;
  for (const match of text.matchAll(TAG)) {
    const [tag] = match, between = text.slice(from, match.index), name = /^<\/?([\w:.-]+)/.exec(tag)?.[1] || '', isEnd = tag.startsWith('</'), isClosed = /\/>$/.test(tag);
    from = match.index + tag.length;
    if (skipped) { if (name === skipped.name && !isClosed) skipped.depth += isEnd ? -1 : 1; if (!skipped.depth) skipped = null; continue; }
    // Spaces count inside of words and styles.
    out += kept ? between : between.trim();
    if (tag.startsWith('<![CDATA[')) { out += tag; continue; }
    if (!name || tag.startsWith('<?') || tag.startsWith('<!')) continue;
    if (name === 'metadata' || isWaste(name)) { if (!isEnd && !isClosed) skipped = { name, depth: 1 }; continue; }
    if (/^(?:text|style|script|foreignObject)$/.test(name) && !isClosed) kept += isEnd ? -1 : 1;
    out += isEnd ? `</${name}>` : shortTag(tag, digits, isWaste, hasWords);
  }
  // Groups and lists with nothing in them, also those that held only such groups.
  for (let before = ''; before !== out;) { before = out; out = out.replace(/<(g|defs)(?: (?!id=)[^<>]*)?(?:\/>|><\/\1>)/g, ''); }
  return out.replace(/(<(?!svg)([\w:.-]+)(?: [^<>]*[^/])?)><\/\2>/g, (whole, start, name) => (/^(?:text|style|script|title|desc)$/.test(name) ? whole : `${start}/>`));
}

const camel = (name) => (name === 'class' ? 'className' : /^(?:aria|data)-/.test(name) ? name : name === 'xlink:href' ? 'href' : name.replace(/[-:]([a-z])/g, (_, letter) => letter.toUpperCase()));
export const componentName = (file) => { const name = file.replace(/\.[^.]+$/, '').replace(/[^a-z\d]+(.)?/gi, (_, letter = '') => letter.toUpperCase()).replace(/^./, (letter) => letter.toUpperCase()); return /^[A-Z]/.test(name) ? name : `Icon${name}`; };

/** The drawing as a React component. Sizes and Tailwind classes can be given from outside. */
export function asComponent(svg, file) {
  const name = componentName(file), code = svg.replace(/<style[\s\S]*?<\/style>/g, (style) => style.replace(/^(<style[^>]*>)([\s\S]*)(<\/style>)$/, (_, open, css, close) => `${open}{${JSON.stringify(css.replace(/<!\[CDATA\[|\]\]>/g, ''))}}${close}`)).replace(/\s([\w:-]+)="([^"]*)"/g, (whole, key, value) => {
    if (key.startsWith('xmlns:')) return '';
    if (key === 'style') return ` style={{ ${value.split(';').map((part) => part.split(/:(.*)/)).filter(([prop, rule]) => prop.trim() && rule).map(([prop, rule]) => `${/^--/.test(prop.trim()) ? JSON.stringify(prop.trim()) : camel(prop.trim())}: ${JSON.stringify(rule.trim())}`).join(', ')} }}`;
    return ` ${camel(key)}="${value}"`;
  });
  return `export function ${name}(props) {\n  return (\n    ${code.replace(/^<svg([^>]*)>/, '<svg$1 {...props}>')}\n  );\n}\n`;
}
