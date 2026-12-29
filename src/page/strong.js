import { byId } from './frame.js';
import { activeRules } from './rules.js';

// Some projects mark their styles with !important. What a new part says about itself loses against them, unless it says so too.

const known = new WeakMap(); // document -> { property: the selectors of all rules that insist on it }
function insisting(doc) {
  if (known.has(doc)) return known.get(doc);
  const all = {}, probe = doc.createDocumentFragment(), isValid = (selector) => { try { probe.querySelector(selector); return true; } catch { return false; } };
  for (const { rule: { style }, selector } of activeRules(doc, true)) if (style.cssText.includes('!important')) for (const prop of style) if (style.getPropertyPriority(prop)) (all[prop] ??= new Set()).add(selector);
  const joined = Object.fromEntries(Object.entries(all).map(([prop, selectors]) => [prop, [...selectors].filter(isValid).join(',')]));
  known.set(doc, joined);
  return joined;
}

/** The styles of a part that the page would overrule, on any screen: a list of property names. */
export function overruled(doc, node) {
  const el = byId(doc, node.id), rules = insisting(doc), sample = doc.createElement('i').style;
  // A short name such as `padding` stands for four properties, and a rule can insist on one of them.
  const namesOf = (prop, value) => { sample.cssText = ''; sample.setProperty(prop, value); return [...sample]; };
  return !el ? [] : Object.entries(node.style).filter(([prop, value]) => namesOf(prop, value).some((name) => rules[name] && el.matches(rules[name]))).map(([prop]) => prop);
}
