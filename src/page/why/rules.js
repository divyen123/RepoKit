import { byStrength, reasonFor, specificity, splitList } from '../../core/page/cascade.js';
import { loudClass } from '../../core/page/classes.js';
import { applyChange, layerOrder, tailwindIn } from '../changes.js';
import { idOf, isHtml, isShown, nameOf, styleOf } from '../frame.js';
import { activeRules, classOfRule, matches, whoSets } from '../rules.js';
import { changeOf, link } from './shared.js';

// Which style rule wins, why the others lost, and how a rule that should win can.

const SHORT = [[/^(padding|margin)-(?:top|right|bottom|left)$/, '$1'], [/^border-(?:top|right|bottom|left)-(width|color|style)$/, 'border-$1'], [/^border-(?:top|bottom)-(?:left|right)-radius$/, 'border-radius'], [/^(?:row|column)-gap$/, 'gap'], [/^overflow-[xy]$/, 'overflow'], [/^background-(?!color|image)[\w-]+$/, 'background'], [/^border-image.*$/, ''], [/^font-(?!size$|weight$|family$|style$)[\w-]+$/, ''], [/^(?:text-wrap-mode|white-space-collapse)$/, 'white-space'], [/^(?:-webkit-|text-decoration-(?!line)|transition-|animation-).*$/, '']];
const shortOf = (prop) => SHORT.reduce((name, [pattern, put]) => name.replace(pattern, put), prop);
const exactFor = (el, selector) => splitList(selector).filter((part) => matches(el, part)).map(specificity).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0] || [0, 0, 0];

/** All rules of the page with their order, looked up by the classes of an element. */
export function readRules(doc) {
  const rules = activeRules(doc).map((item, index) => ({ type: 'rule', ...item, index }));
  return { rules, order: layerOrder(doc), byClass: Map.groupBy(rules.filter((item) => /^\.(?:\\.|[\w-])+$/.test(item.own)), (item) => item.own.replace(/\\/g, '').slice(1)) };
}

/** Everything that wants to set `prop`, the winner first: [{ value, own, layer, sheet, at, isWinner, reason }]. */
export function explainProperty(el, prop, { rules, order }) {
  const { list, winner } = whoSets(el, prop, rules);
  if (!winner) return [];
  const rated = list.map((item) => ({ ...item, exact: item.type === 'rule' ? exactFor(el, item.selector) : [0, 0, 0] })), [first, ...rest] = rated;
  return [{ ...first, isWinner: true, reason: null }, ...rest.sort((a, b) => byStrength(order)(b, a)).map((item) => ({ ...item, isWinner: false, reason: reasonFor(first, item) }))];
}

/** The properties of an element that more than one rule wants to set, with the ones it has most rules for first. */
export function contested(el, { rules }) {
  const count = new Map();
  for (const item of [...rules.filter((rule) => matches(el, rule.selector)), ...(el.style?.length ? [{ rule: { style: el.style } }] : [])]) for (const name of new Set([...item.rule.style].filter((prop) => !prop.startsWith('--')).map(shortOf))) if (name) count.set(name, (count.get(name) || 0) + 1);
  return [...count].map(([prop, sets]) => ({ prop, sets })).sort((a, b) => b.sets - a.sets || a.prop.localeCompare(b.prop));
}

/** The smallest change with which `loser` decides `prop`: a class, a more exact selector, or !important as the last way out. */
export function letWin(el, prop, loser, winner, order) {
  const doc = el.ownerDocument, tailwind = tailwindIn(doc), own = loser.type === 'rule' && classOfRule(el, loser.own), rival = winner.type === 'rule' && classOfRule(el, winner.own), options = [];
  const base = { target: idOf(el), label: nameOf(el), was: styleOf(el).getPropertyValue(prop), src: el.dataset.rkSrc || '', count: 1 };
  const rule = { ...base, kind: 'rule', selector: loser.own, sheet: loser.sheet, at: loser.at || '' }, isPlain = (selector) => !/[,&]/.test(selector);
  if (own && tailwind && /(?:^|\.)utilities$/.test(loser.layer)) {
    if (rival && /(?:^|\.)utilities$/.test(winner.layer) && [...winner.rule.style].every((name) => [...loser.rule.style].includes(name))) options.push({ ...base, kind: 'class', prop: '', value: loser.value, drop: [rival], add: [] });
    options.push({ ...base, kind: 'class', prop, value: loser.value, drop: [own], add: [loudClass(own, tailwind)] });
  } else if (loser.type === 'rule') {
    if (own && isPlain(loser.own) && !winner.important) options.push(...[rival && isPlain(winner.own) ? `.${CSS.escape(rival)}${loser.own}` : null, `${loser.own}${loser.own}`].filter(Boolean).map((next) => ({ ...rule, prop: 'selector', value: next, was: loser.own, isRename: true })));
    options.push({ ...rule, prop, value: loser.value, important: true });
  }
  for (const change of options) {
    const undo = applyChange(doc, change), next = explainProperty(el, prop, { ...readRules(doc), order })[0];
    undo();
    if (next && next.value === loser.value && (change.isRename ? next.own === change.value : true) && next.own !== winner.own) return { changes: [change], moved: 0 };
  }
  // What the losing rule wants can still be set on the element itself.
  const last = changeOf(doc, el, prop, loser.value);
  return last ? { changes: [last], moved: 0 } : null;
}

/** Values made of var() are only kept under the name they were written with, such as `border`. */
const valueIn = ({ rule: { style } }, prop) => style.getPropertyValue(prop) || style.getPropertyValue(shortOf(prop)) || style.getPropertyValue(prop.split('-')[0]);

/** Classes that are written on a tag but change nothing there, because another rule wins every time. */
export function findLosers(doc, known, most = 12) {
  const { order, byClass, rules } = known, better = byStrength(order), found = new Map(), byProp = new Map(), isPlain = (item) => !item.at && !/:(?!is|where|not)/.test(item.own);
  for (const item of rules) for (const prop of item.rule.style) { if (!byProp.has(prop)) byProp.set(prop, []); byProp.get(prop).push(item); }
  for (const el of doc.body.querySelectorAll('[class]')) {
    if (!isHtml(el) || !isShown(el)) continue;
    for (const name of el.classList) {
      const mine = byClass.get(name)?.filter(isPlain) || [], props = [...new Set(mine.flatMap((item) => [...item.rule.style]))].filter((prop) => !prop.startsWith('--') && !/^(?:border-image|background-(?:position|size|repeat|origin|clip|attachment))/.test(prop));
      if (!props.length || mine.length > 4) continue;
      let rival = null, isDead = true;
      for (const prop of props) {
        const own = mine.findLast((item) => [...item.rule.style].includes(prop)), all = byProp.get(prop).filter((item) => item === own || matches(el, item.selector)).map((item) => ({ ...item, important: item.rule.style.getPropertyPriority(prop) === 'important', exact: exactFor(el, item.selector) })).sort(better), top = all.at(-1);
        if (el.style.getPropertyValue(prop) || top.index === own.index || top.at || !isPlain(top) || valueIn(top, prop) === valueIn(own, prop)) { isDead = false; break; }
        rival ||= { prop: shortOf(prop) || prop, own, top };
      }
      if (!isDead) continue;
      const key = `${name} ${rival.top.own}`;
      if (found.has(key)) found.get(key).places.push(idOf(el)); else if (found.size < most) found.set(key, { el, name, rival, places: [idOf(el)] });
    }
  }
  return [...found.values()].flatMap(({ el, name, rival, places }) => {
    const [winner, ...rest] = explainProperty(el, rival.prop, known), loser = rest.find((item) => item.own === rival.own.own);
    if (!winner || !loser) return [];
    return [{ id: `rule ${name} ${winner.own || 'inline'}`, kind: 'rule', target: idOf(el), culprit: null, isFine: false, places, prop: rival.prop, title: `The class ${name} does nothing`, story: `It sets ${rival.prop}: ${loser.value}, but ${winner.own || 'the style on the tag'} wins with ${winner.value}. ${loser.reason.text}`, chain: [link(el, `class="${el.getAttribute('class').slice(0, 60)}"`, 'target')], fight: [winner, ...rest], fix: letWin(el, rival.prop, loser, winner, order) }];
  });
}
