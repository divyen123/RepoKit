import { classFor, loudClass, tailwindOf } from '../core/page/classes.js';
import { byId, nameOf, styleOf } from './frame.js';
import { activeRules, classOfRule, matches, reach, whoSets } from './rules.js';

// Makes a change on the copy, and works out how the same change can be written in the code.

const covers = (prop, name) => name === prop || (prop === 'padding' && name.startsWith('padding-')) || (prop === 'margin' && name.startsWith('margin-')) || (prop === 'gap' && /^(?:row|column)-gap$/.test(name))
  || (prop === 'border-radius' && /^border-.*-radius$/.test(name)) || (prop === 'border-width' && /^border-.*-width$/.test(name)) || (prop === 'border-color' && /^border-.*-color$/.test(name)) || (prop === 'overflow' && /^overflow-[xy]$/.test(name));
const ONE_SIDE = /^(?:padding|margin)-|^(?:row|column)-gap$|^overflow-[xy]$/; // Tailwind always puts these after their short forms

/** Everything the same line of code draws. Changing that line changes all of them. */
export const drawnTogether = (doc, el) => (el.dataset.rkSrc ? [...doc.querySelectorAll(`[data-rk-src="${CSS.escape(el.dataset.rkSrc)}"]`)].filter((other) => other.localName === el.localName) : [el]);
/** The version of Tailwind that a page uses, or 0. */
export const tailwindIn = (doc) => tailwindOf([...doc.querySelectorAll('style[data-rk-sheet]')].map((style) => style.textContent).join('\n'));

/** The order of the page's layers, so that a class added later lands in the right one. */
export function layerOrder(doc) {
  const names = new Set();
  const walk = (rules) => { for (const rule of rules) { if (rule.nameList) rule.nameList.forEach((name) => names.add(name)); else if (rule.constructor.name === 'CSSLayerBlockRule' && rule.name) names.add(rule.name); } };
  for (const sheet of doc.styleSheets) if (!sheet.ownerNode?.hasAttribute('data-rk-own')) walk(sheet.cssRules);
  return [...names];
}

/** Tailwind builds a class only when the code uses it, so a new one has to be added to the copy by hand. */
function classSheet(doc, name, prop, value) {
  const style = doc.createElement('style');
  style.setAttribute('data-rk-own', '');
  style.textContent = `@layer ${[...new Set([...layerOrder(doc), 'utilities'])].join(', ')};@layer utilities{.${CSS.escape(name)}{${prop}:${value}${/^!|!$/.test(name) ? '!important' : ''}}}`;
  // As the first of its layer it wins only if the class also wins in the real page, wherever Tailwind puts it.
  if (ONE_SIDE.test(prop)) doc.head.append(style); else doc.head.prepend(style);
  return style;
}

const undoAll = (steps) => () => { for (const step of steps.reverse()) step(); };

/** Does one change on the copy and returns how to take it back. */
export function applyChange(doc, change) {
  const steps = [], el = byId(doc, change.target);
  if (change.kind === 'rule') {
    const rules = activeRules(doc).filter((item) => item.own === change.selector && item.sheet === change.sheet && (item.at || '') === (change.at || ''));
    const item = rules.findLast(({ rule }) => rule.style.getPropertyValue(change.prop)) || rules.at(change.nth ?? -1);
    if (!item) return undoAll([]);
    if (change.isRename) { const own = item.rule.selectorText; item.rule.selectorText = change.value; return () => { item.rule.selectorText = own; }; }
    const before = item.rule.style.cssText;
    item.rule.style.setProperty(change.prop, change.value, change.important ? 'important' : '');
    return () => { item.rule.style.cssText = before; };
  }
  if (!el) return undoAll([]);
  if (change.kind === 'duplicate') {
    const copy = el.cloneNode(true);
    for (const [i, node] of [copy, ...copy.querySelectorAll('*')].entries()) {
      node.removeAttribute('id');
      node.removeAttribute('data-rk-src');
      node.dataset.rk = i ? change.copy + '-' + i : change.copy;
    }
    copy.dataset.copy = change.copy;
    for (const [prop, value] of Object.entries(change.styles)) copy.style.setProperty(prop, value);
    el.after(copy);
    return () => copy.remove();
  }
  if (change.kind === 'class' && change.prop) for (const name of change.add) { const style = classSheet(doc, name, change.prop, change.value); steps.push(() => style.remove()); }
  for (const twin of change.single ? [el] : drawnTogether(doc, el)) {
    if (change.kind === 'class') {
      const before = twin.getAttribute('class');
      twin.classList.remove(...change.drop); twin.classList.add(...change.add);
      steps.push(() => { if (before === null) twin.removeAttribute('class'); else twin.setAttribute('class', before); });
    } else if (change.kind === 'inline') {
      const before = twin.getAttribute('style');
      twin.style.setProperty(change.prop, change.value, change.important ? 'important' : '');
      steps.push(() => { if (before === null) twin.removeAttribute('style'); else twin.setAttribute('style', before); });
    } else if (change.kind === 'text' && !twin.children.length) {
      const before = twin.textContent;
      twin.textContent = change.value;
      steps.push(() => { twin.textContent = before; });
    }
  }
  return undoAll(steps);
}

const applied = new WeakMap(); // document -> [{ change, undo }]

/** Brings the copy in line with a list of changes. Only what differs is undone and done again. */
export function syncChanges(doc, changes) {
  const now = applied.get(doc) || [];
  let same = 0;
  while (same < now.length && now[same].change === changes[same]) same++;
  for (const { undo } of now.splice(same).reverse()) undo();
  for (const change of changes.slice(same)) now.push({ change, undo: applyChange(doc, change) });
  applied.set(doc, now);
}

const isOwnSheet = (sheet) => Boolean(sheet) && !/node_modules|^https?:\/\/(?!localhost|127\.)[^/]*(?:cdn|jsdelivr|unpkg|googleapis|cloudflare)/.test(sheet);

/**
 * The ways to give an element a new value: { one, all }. `one` touches only the element's own line of code,
 * `all` changes a shared style rule. Each is a change, with `count` saying how much of the page it reaches.
 */
export function waysToChange(doc, id, prop, value) {
  const el = byId(doc, id);
  if (!el) return {};
  const rules = activeRules(doc), src = el.dataset.rkSrc || '', twins = drawnTogether(doc, el).length;
  const base = { target: id, label: nameOf(el), prop, value, was: styleOf(el).getPropertyValue(prop), src };
  const { winner } = whoSets(el, prop, rules);
  const works = (change) => { const undo = applyChange(doc, change), after = styleOf(el).getPropertyValue(prop); undo(); return { after, ok: after !== base.was || winner?.value === value }; };
  const ways = {};

  const version = tailwindIn(doc);
  if (version) {
    const drop = rules.filter((item) => matches(el, item.selector) && classOfRule(el, item.own) && [...item.rule.style].every((name) => name.startsWith('--tw-') || covers(prop, name))).map((item) => classOfRule(el, item.own));
    const plain = { ...base, kind: 'class', drop: [...new Set(drop)], add: [classFor(prop, value)], count: twins };
    ways.one = works(plain).ok ? plain : { ...plain, add: [loudClass(plain.add[0], version)] };
  } else {
    // Against !important the tag has to say it too, and React has no way to write that there.
    const isLoud = winner?.type === 'rule' && winner.important;
    if (!isLoud || !/\.[cm]?[jt]sx?:/.test(src)) ways.one = { ...base, kind: 'inline', count: twins, ...(isLoud ? { important: true } : {}) };
  }
  if (winner?.type === 'inline') { ways.one = { ...base, kind: 'inline', count: twins }; return ways; }

  // A shared rule: the one that decides now, or else the element's own class rule, which can take one more value.
  const isUtility = (item) => /(?:^|\.)utilities$/.test(item.layer), own = (item) => isOwnSheet(item.sheet) && !isUtility(item) && /[.#[]/.test(item.own);
  const shared = winner ? (own(winner) ? winner : null) : rules.findLast((item) => own(item) && matches(el, item.selector));
  if (shared) {
    const all = { ...base, kind: 'rule', selector: shared.own, sheet: shared.sheet, at: shared.at || '', important: Boolean(winner?.important), count: reach(doc, shared.selector) };
    if (works(all).ok) {
      // A rule that reaches nothing else is the element's own style, so that is the place to change it.
      if ((!ways.one || ways.one.kind === 'inline') && all.count <= twins) ways.one = all; else ways.all = all;
    }
  }
  return ways;
}

/** New words for a part that holds nothing but text. */
export function textChange(doc, id, value) {
  const el = byId(doc, id);
  if (!el || el.children.length || !el.textContent.trim()) return null;
  return { target: id, label: nameOf(el), kind: 'text', prop: '', value, was: el.textContent.trim(), src: el.dataset.rkSrc || '', count: drawnTogether(doc, el).length };
}
