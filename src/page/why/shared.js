import { applyChange, waysToChange } from '../changes.js';
import { idOf, isHtml, nameOf, styleOf } from '../frame.js';

/** The shortest name people know from their code. */
export const callOf = (el) => (el.localName === 'body' ? 'the page' : el.classList.length ? `.${el.classList[0]}` : el.id ? `#${el.id}` : `<${el.localName}>`);
export const link = (el, note = '', role = '') => ({ id: idOf(el), name: nameOf(el), call: callOf(el), note, role });

export function placesOf(doc) {
  return [...doc.body.querySelectorAll('*')].filter(isHtml).map((el) => { const { left, top, width, height } = el.getBoundingClientRect(); return [el, `${Math.round(left)},${Math.round(top)},${Math.round(width)},${Math.round(height)}`]; });
}
/** How many other parts of the page a fix moves. */
export function movedSince(before, el) { return before.filter(([other, was]) => { if (el.contains(other)) return false; const { left, top, width, height } = other.getBoundingClientRect(); return `${Math.round(left)},${Math.round(top)},${Math.round(width)},${Math.round(height)}` !== was; }).length; }

/** The change of one value, written the way the project writes its styles. `isShared` changes the style that similar parts have too. */
export const changeOf = (doc, el, prop, value, isShared = false) => { const ways = waysToChange(doc, idOf(el), prop, value); return (isShared && ways.all) || ways.one; };

/**
 * Tries fixes one after the other and returns the first that works: { changes, moved } or null.
 * `options` are lists of [element, property, value]; `works` looks at the page.
 */
export async function firstThatWorks(doc, el, options, works) {
  for (const option of options) {
    const changes = option.map(([target, prop, value]) => changeOf(doc, target, prop, value)).filter(Boolean);
    if (changes.length !== option.length) continue;
    const before = placesOf(doc), undo = [];
    try {
      for (const change of changes) undo.push(applyChange(doc, change));
      if (await works()) return { changes, moved: movedSince(before, el) };
    } finally {
      undo.reverse().forEach((step) => step());
    }
  }
  return null;
}

export const isFlexChild = (el) => Boolean(el.parentElement) && /flex|grid/.test(styleOf(el.parentElement).display);
