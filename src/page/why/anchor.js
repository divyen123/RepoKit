import { scanWidths } from '../../core/page/widths.js';
import { idOf, isShown, nameOf, styleOf } from '../frame.js';
import { activeRules, matches } from '../rules.js';
import { callOf, firstThatWorks, link } from './shared.js';

// Where a part that is tied to another one (CSS anchor positioning) runs out of the window, and what would stop that.

const read = (el, prop) => styleOf(el).getPropertyValue(prop).trim();
const usesAnchor = (el, rules) => /^--/.test(read(el, 'position-anchor')) || rules.some((item) => /anchor(?:-size)?\(/.test(item.rule.style.cssText) && matches(el, item.selector));
export function findAnchored(doc) {
  const rules = activeRules(doc).filter((item) => /anchor/.test(item.rule.style.cssText));
  return rules.length ? [...doc.body.querySelectorAll('*')].filter((el) => /absolute|fixed/.test(styleOf(el).position) && isShown(el) && usesAnchor(el, rules)) : [];
}
const anchorsOf = (doc) => new Map([...doc.body.querySelectorAll('*')].flatMap((el) => { const names = read(el, 'anchor-name'); return names && names !== 'none' ? names.split(',').map((name) => [name.trim(), el]) : []; }));

const FALLBACKS = ['flip-inline', 'flip-block', 'flip-inline, flip-block, flip-block flip-inline'].map((value) => [['position-try-fallbacks', value]]);
const AREAS = ['bottom', 'top'].map((side) => [['position-try-fallbacks', `flip-inline, flip-block, ${side} span-left, ${side} span-right, ${side}`]]);

/** `setWidth` changes the size of the window that the page is in. */
export async function explainAnchor(el, { setWidth, width, pace }) {
  const doc = el.ownerDocument, name = nameOf(el), wanted = read(el, 'position-anchor'), anchors = anchorsOf(doc), anchor = anchors.get(wanted) || (/^--/.test(wanted) ? null : [...anchors.values()][0]);
  const base = { id: `anchor ${idOf(el)}`, kind: 'anchor', target: idOf(el), culprit: null, fix: null, isFine: false }, tie = `position-anchor: ${wanted}`;
  if (!anchor) {
    const others = [...anchors.keys()], fix = others.length === 1 ? await firstThatWorks(doc, el, [[[el, 'position-anchor', others[0]]]], () => read(el, 'position-anchor') === others[0]) : null;
    return { ...base, title: 'It is tied to nothing', culprit: idOf(el), fix, story: `No part of the page has anchor-name: ${wanted}, so ${name} lies where it would without it.${others.length ? ` There is ${others.join(', ')}.` : ''}`, chain: [link(el, tie, 'culprit')] };
  }
  const sizes = scanWidths().filter((_, i) => i % 3 === 0 || i < 4);
  const outside = async (isQuick) => {
    const list = [];
    for (const size of sizes) {
      await pace(); setWidth(size);
      const box = el.getBoundingClientRect(), right = box.right - doc.documentElement.clientWidth;
      if (isShown(el) && isShown(anchor) && box.width && (right > 1 || box.left < -1)) { list.push({ size, by: Math.round(Math.max(right, -box.left)) }); if (isQuick) break; }
    }
    setWidth(width);
    return list;
  };
  const bad = await outside(false), chain = (role) => [link(anchor, `anchor-name: ${wanted}`, 'anchor'), link(el, `${read(el, 'position-area') && read(el, 'position-area') !== 'none' ? `position-area: ${read(el, 'position-area')}` : tie}`, role)];
  if (!bad.length) return { ...base, isFine: true, title: 'It fits on every screen', story: `${name} stays inside of the window beside ${callOf(anchor)}, from 320 to 1600px.`, chain: chain('target') };
  const worst = bad.reduce((a, b) => (b.by > a.by ? b : a)), has = read(el, 'position-try-fallbacks');
  const fix = await firstThatWorks(doc, el, [...FALLBACKS, ...AREAS].map((option) => option.map(([prop, value]) => [el, prop, value])), async () => (await outside(true)).length === 0);
  return { ...base, title: 'It runs out of the window', culprit: idOf(el), width: worst.size, fix, chain: chain('culprit'), story: `${name} is tied to ${callOf(anchor)}. On ${bad.length === 1 ? `a ${bad[0].size}px screen` : `screens between ${bad[0].size} and ${bad.at(-1).size}px`} up to ${worst.by}px of it can’t be seen, ${has && has !== 'none' ? 'and its other places don’t fit either' : 'and it has no other place to go to'}.` };
}
