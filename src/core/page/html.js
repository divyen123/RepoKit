import { lineAt, linkedFile, textOf } from './files.js';

const RAW = /^(?:script|style|textarea|title)$/, UNSEEN = /^(?:html|head|meta|link|title|script|style|base|noscript)$/;

/** Every start tag of an HTML text with the place of its attributes, so they can be edited where they stand. */
export function startTags(html) {
  const tags = [], scan = /<!--[^]*?-->|<!\w[^>]*>|<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  for (let found; (found = scan.exec(html));) {
    if (!found[1]) continue;
    const name = found[1].toLowerCase(), start = found.index, end = scan.lastIndex, inner = start + 1 + found[1].length;
    const attrs = [];
    for (const attr of found[2].matchAll(/([^\s=/>"']+)(?:\s*=\s*("([^"]*)"|'([^']*)'|[^\s>"']+))?/g)) {
      const from = inner + attr.index, to = from + attr[0].length;
      attrs.push({ name: attr[1].toLowerCase(), value: attr[3] ?? attr[4] ?? attr[2] ?? '', start: from, end: to });
    }
    tags.push({ name, start, end, nameEnd: inner, attrs });
    if (RAW.test(name)) { const close = html.toLowerCase().indexOf(`</${name}`, end); if (close < 0) break; scan.lastIndex = close; }
  }
  return tags;
}

/** Writes the place in the file onto every tag, so a part of the page can be traced back to its line. */
export function markHtml(html, path) {
  let out = '', last = 0;
  for (const tag of startTags(html)) {
    if (UNSEEN.test(tag.name)) continue;
    const { line, column } = lineAt(html, tag.start);
    out += `${html.slice(last, tag.nameEnd)} data-rk-src="${path.replace(/"/g, '&quot;')}:${line}:${column}"`;
    last = tag.nameEnd;
  }
  return out + html.slice(last);
}

const asData = (svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** Pictures that are text (SVG) can come along. Others were never read, so they stay empty. */
function inlineUrls(css, files, from) {
  return css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (whole, quote, href) => {
    const path = /\.svg(?:[?#]|$)/i.test(href) && linkedFile(files, from, href);
    return path ? `url("${asData(textOf(files, path))}")` : whole;
  });
}

function inlineCss(files, path, seen = new Set()) {
  if (seen.has(path)) return '';
  seen.add(path);
  const css = inlineUrls(textOf(files, path), files, path);
  return css.replace(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)["']?\s*\)?\s*([^;]*);/g, (whole, href, rest) => {
    const next = linkedFile(files, path, href);
    if (!next) return '';
    const inner = inlineCss(files, next, seen), layer = rest.match(/^layer(?:\(([^)]*)\))?\s*/), media = rest.slice(layer?.[0].length || 0).trim();
    const layered = layer ? `@layer ${layer[1] || ''}{${inner}}` : inner;
    return media ? `@media ${media}{${layered}}` : layered;
  });
}

/** The pages that a project has as plain HTML files, the likely start page first. */
export function htmlPages(files) {
  const depth = (path) => path.split('/').length;
  return Object.keys(files || {}).filter((path) => /\.html?$/i.test(path)).sort((a, b) => depth(a) - depth(b) || Number(/index\.html?$/i.test(b)) - Number(/index\.html?$/i.test(a)) || a.localeCompare(b));
}

/**
 * Builds one self-contained page from an HTML file and the stylesheets it links to.
 * `missing` lists what could not be read, `isScripted` says that a script draws the page, so there is nothing to see yet.
 */
export function readHtmlPage(files, path) {
  const source = textOf(files, path), missing = [], cuts = [];
  const marked = markHtml(source, path);
  for (const tag of startTags(marked)) {
    const attr = (name) => tag.attrs.find((item) => item.name === name)?.value;
    if (tag.name === 'link' && /\bstylesheet\b/i.test(attr('rel') || '')) {
      const css = linkedFile(files, path, attr('href')), media = attr('media');
      if (css) cuts.push([tag.start, tag.end, `<style data-rk-sheet="${css}"${media ? ` media="${media}"` : ''}>${inlineCss(files, css).replace(/<\/style/gi, '<\\/style')}</style>`]);
      else missing.push(attr('href') || '');
    }
    if (tag.name === 'style') cuts.push([tag.nameEnd, tag.nameEnd, ` data-rk-sheet="${path}"`]);
    if (tag.name === 'img') {
      const src = tag.attrs.find((item) => item.name === 'src'), svg = src && /\.svg(?:[?#]|$)/i.test(src.value) && linkedFile(files, path, src.value);
      if (svg) cuts.push([src.start, src.end, `src="${asData(textOf(files, svg))}"`]);
      else if (src && !src.value.startsWith('data:')) missing.push(src.value);
    }
  }
  const html = cuts.sort((a, b) => b[0] - a[0]).reduce((text, [from, to, put]) => text.slice(0, from) + put + text.slice(to), marked);
  const seen = html.replace(/<(script|style|noscript|head)\b[^]*?<\/\1>/gi, '').replace(/<!--[^]*?-->/g, '').replace(/<[^>]*>/g, '').trim();
  return { html, missing: [...new Set(missing)], isScripted: !seen && /<script/i.test(source), title: source.match(/<title[^>]*>([^<]*)/i)?.[1].trim() || path };
}
