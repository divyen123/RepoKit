import { shorthands } from '../core/page/cssSource.js';
import { styleOf } from './frame.js';

// Which style rule decides how something looks. The browser does not tell, so each candidate is tried out.

/** Every style rule that applies at this size, in order: { rule, selector, own, layer, sheet, at }. `anySize` adds those of other screens. */
export function activeRules(doc, anySize = false) {
  const view = doc.defaultView, flat = [], applies = (query) => (anySize ? !/\bprint\b/.test(query) : view.matchMedia(query).matches);
  const walk = (rules, context) => {
    for (const rule of rules) {
      if (rule instanceof view.CSSLayerBlockRule) walk(rule.cssRules, { ...context, layer: context.layer ? `${context.layer}.${rule.name}` : rule.name || '(no name)' });
      else if (rule instanceof view.CSSMediaRule) { if (applies(rule.conditionText)) walk(rule.cssRules, { ...context, at: `@media ${rule.conditionText}` }); }
      else if (rule instanceof view.CSSSupportsRule) { if (view.CSS.supports(rule.conditionText)) walk(rule.cssRules, context); }
      else if (rule instanceof view.CSSStyleRule) {
        const selector = !context.parent ? rule.selectorText : rule.selectorText.includes('&') ? rule.selectorText.replaceAll('&', `:is(${context.parent})`) : `:is(${context.parent}) ${rule.selectorText}`;
        flat.push({ rule, selector, own: rule.selectorText, layer: context.layer, sheet: context.sheet, at: context.at });
        if (rule.cssRules?.length) walk(rule.cssRules, { ...context, parent: selector });
      } else if (rule.cssRules && !(view.CSSKeyframesRule && rule instanceof view.CSSKeyframesRule)) walk(rule.cssRules, context); // @container, @scope and the like
    }
  };
  for (const sheet of [...doc.styleSheets]) {
    const owner = sheet.ownerNode;
    if (owner?.hasAttribute('data-rk-own') || (sheet.media.mediaText && !applies(sheet.media.mediaText))) continue;
    walk(sheet.cssRules, { layer: '', parent: '', at: '', sheet: owner?.dataset.rkSheet || '' });
  }
  return flat;
}

export const matches = (el, selector) => { try { return el.matches(selector); } catch { return false; } };

/** The names under which a rule can set `prop`: itself, and shorter forms such as `padding`. */
const namesFor = (prop) => [prop, ...shorthands(prop)];
const hasValue = (style, prop) => style.getPropertyValue(prop) !== '' || namesFor(prop).some((name) => style.getPropertyValue(name) !== '');
const strength = (style, prop) => (namesFor(prop).some((name) => style.getPropertyPriority(name) === 'important') ? 'important' : '');

const TESTS = [['color|background-color|border-.*color|outline-color', 'rgb(1, 2, 3)'], ['font-weight', '137'], ['opacity', '0.137'], ['z-index', '1379'], ['line-height|.*', '137px']];
const testValue = (prop) => TESTS.find(([pattern]) => new RegExp(`^(?:${pattern})$`).test(prop))[1];
const long = (prop) => ({ 'border-radius': 'border-top-left-radius', 'border-width': 'border-top-width', 'border-color': 'border-top-color', padding: 'padding-top', margin: 'margin-top', gap: 'row-gap', overflow: 'overflow-x' })[prop] || prop;

/**
 * Everything that sets `prop` on an element, the winner first: { type: 'inline' | 'rule', value, ...rule }.
 * The winner is found by giving each rule another value and looking whether the element reacts.
 */
export function whoSets(el, prop, rules = activeRules(el.ownerDocument), test = testValue(prop)) {
  const found = rules.filter((item) => hasValue(item.rule.style, prop) && matches(el, item.selector)).reverse()
    .map((item) => ({ type: 'rule', ...item, value: item.rule.style.getPropertyValue(prop) || namesFor(prop).map((name) => item.rule.style.getPropertyValue(name)).find(Boolean), important: Boolean(strength(item.rule.style, prop)) }));
  if (el.style && hasValue(el.style, prop)) found.unshift({ type: 'inline', value: el.style.getPropertyValue(prop), important: Boolean(strength(el.style, prop)), rule: { style: el.style } });
  const read = () => styleOf(el).getPropertyValue(long(prop));
  const now = read();
  const reactsTo = (change) => found.findIndex(({ rule }) => {
    const before = rule.style.cssText;
    change(rule.style);
    const reacts = read() !== now;
    rule.style.cssText = before;
    return reacts;
  });
  let winner = reactsTo((style) => style.setProperty(prop, test, strength(style, prop)));
  // Some properties take words only, so the test value means nothing to them.
  if (winner < 0) winner = reactsTo((style) => style.removeProperty(prop));
  if (winner > 0) found.unshift(...found.splice(winner, 1));
  return { list: found, winner: winner < 0 ? null : found[0] };
}

/** The class of the element that a rule belongs to, when the rule is nothing but that class. */
export function classOfRule(el, own) {
  const name = own.replace(/\\/g, '');
  return [...el.classList].find((item) => name === `.${item}`) || null;
}

/** How many elements of the page a rule reaches. */
export const reach = (doc, selector) => { try { return doc.querySelectorAll(selector.replace(/::?(?:hover|focus(?:-visible|-within)?|active)\b/g, '')).length; } catch { return 1; } };

