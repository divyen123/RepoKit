// Finds one style rule in the text of a CSS or SCSS file, so a single value can be changed where it stands.

/** Browsers write selectors in their own way (`a>b` becomes `a > b`), so both sides are brought to one form. */
export function plainSelector(selector) {
  return selector.replace(/\/\*[^]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([>+~,()])\s*/g, '$1').replace(/\[\s*([^\]=~|^$*]+?)\s*([~|^$*]?=)\s*["']?([^\]"']*)["']?\s*\]/g, '[$1$2"$3"]')
    .replace(/(^|[^:]):(before|after|first-line|first-letter)\b/g, '$1::$2').replace(/::?(?:from|to)\b/g, '').trim();
}

/** All rules of a file: { selector, own, at, head, from, to, declarations: [{ prop, value, important, from, to }] }. */
export function cssRules(text) {
  const rules = [], open = [];
  let start = 0, i = 0;
  const finish = (end) => {
    const body = open.at(-1), piece = text.slice(start, end), colon = piece.indexOf(':');
    if (!body?.rule || colon < 0) return;
    const lead = piece.match(/^(?:\s|\/\*[^]*?\*\/|\/\/[^\n]*\n)*/)[0].length, prop = piece.slice(lead, piece.indexOf(':', lead)).trim().toLowerCase();
    if (!/^-{0,2}[a-z][\w-]*$/.test(prop)) return;
    const from = start + lead, value = text.slice(start + piece.indexOf(':', lead) + 1, end);
    body.rule.declarations.push({ prop, value: value.replace(/!\s*important\s*$/i, '').trim(), important: /!\s*important\s*$/i.test(value), from, to: from + text.slice(from, end).trimEnd().length });
  };
  while (i < text.length) {
    const char = text[i];
    if (char === '/' && text[i + 1] === '*') { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 2; continue; }
    if (char === '/' && text[i + 1] === '/' && text[i - 1] !== ':') { const end = text.indexOf('\n', i); i = end < 0 ? text.length : end; continue; }
    if (char === '"' || char === "'") { i++; while (i < text.length && text[i] !== char) i += text[i] === '\\' ? 2 : 1; i++; continue; }
    if (char === '(') { let depth = 1; i++; while (i < text.length && depth) { if (text[i] === '(') depth++; else if (text[i] === ')') depth--; i++; } continue; }
    if (char === ';') { finish(i); start = ++i; continue; }
    if (char === '{') {
      const own = text.slice(start, i).replace(/\/\*[^]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim(), parent = open.findLast((item) => item.rule)?.rule;
      const at = open.filter((item) => item.at).map((item) => item.at);
      if (own.startsWith('@')) open.push({ at: own.replace(/\s+/g, ' ') });
      else {
        const selector = !parent ? own : own.includes('&') ? own.replaceAll('&', parent.selector) : `${parent.selector} ${own}`;
        const lead = text.slice(start, i).match(/^(?:\s|\/\*[^]*?\*\/|\/\/[^\n]*\n)*/)[0].length, head = [start + lead, start + text.slice(start, i).trimEnd().length];
        const rule = { selector, own, at, head, from: i + 1, to: i + 1, declarations: [] };
        rules.push(rule); open.push({ rule });
      }
      start = ++i; continue;
    }
    if (char === '}') { finish(i); const closed = open.pop(); if (closed?.rule) closed.rule.to = i; start = ++i; continue; }
    i++;
  }
  return rules;
}

const SIDES = /^(padding|margin|inset)-(top|right|bottom|left)$/;
/** Shorter names that set this property too, such as `padding` for `padding-left`. */
export function shorthands(prop) {
  if (SIDES.test(prop)) return [prop.split('-')[0]];
  if (prop === 'background-color') return ['background'];
  if (/^(row|column)-gap$/.test(prop)) return ['gap'];
  if (/^border-(width|color|style)$/.test(prop)) return ['border'];
  if (/^font-(size|weight|family)$/.test(prop) || prop === 'line-height') return ['font'];
  if (/^overflow-[xy]$/.test(prop)) return ['overflow'];
  return [];
}

/** True for `#eee`, `red` or `rgb(…)`. A `background` that says only this can simply get the new colour. */
export const isPlainColor = (value) => /^(?!(?:inherit|initial|unset|revert)$)(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\([^()]*\))$/i.test(value);

/** The change that gives `selector` a new value, or with `isRename` a new name: [from, to, text], or null when the file has no such rule. */
export function editRule(text, { selector, prop, value, important = false, at = '', isRename = false }) {
  const wanted = plainSelector(selector), rules = cssRules(text);
  const named = rules.filter((rule) => plainSelector(rule.selector) === wanted || plainSelector(rule.own) === wanted);
  if (!named.length) return null;
  // The same selector can stand inside and outside of @media.
  const bare = (query) => query.replace(/[\s()]/g, '').toLowerCase(), inPlace = named.filter((rule) => (at ? rule.at.some((item) => bare(item) === bare(at)) : !rule.at.some((item) => item.startsWith('@media')))), same = inPlace.length ? inPlace : named;
  if (isRename) { const { head } = same.at(-1); return [head[0], head[1], value]; }
  const sets = same.filter((rule) => rule.declarations.some((item) => item.prop === prop || shorthands(prop).includes(item.prop)));
  const rule = sets.at(-1) || same.at(-1), put = `${prop}: ${value}${important ? ' !important' : ''}`;
  const exact = rule.declarations.findLast((item) => item.prop === prop), short = rule.declarations.findLast((item) => shorthands(prop).includes(item.prop));
  if (exact && (!short || short.from < exact.from)) return [exact.from, exact.to, exact.important ? `${prop}: ${value} !important` : put];
  if (short && prop === 'background-color' && isPlainColor(short.value)) return [short.from, short.to, `background: ${value}${short.important || important ? ' !important' : ''}`];
  const last = rule.declarations.at(-1);
  if (!last) return [rule.from, rule.from, ` ${put};`];
  // On a line of its own when the rule is written that way.
  const lead = text.slice(text.lastIndexOf('\n', last.from) + 1, last.from), newline = /^\s*$/.test(lead) ? `${text.slice(0, last.from).endsWith(`\r\n${lead}`) ? '\r\n' : '\n'}${lead}` : ' ';
  const isClosed = text[last.to + text.slice(last.to).search(/\S/)] === ';', end = isClosed ? text.indexOf(';', last.to) + 1 : last.to;
  return [end, end, `${isClosed ? '' : ';'}${newline}${put}${isClosed ? ';' : ''}`];
}
