import { byId, idOf, nameOf } from '../frame.js';
import { explainAnchor, findAnchored } from './anchor.js';
import { closestLayout, explainLayoutItem, explainOverflow, isLayout, overflowingLayouts } from './layout.js';
import { contested, findLosers, readRules } from './rules.js';
import { explainLayer, findLayered } from './stacking.js';
import { explainSticky, findSticky } from './sticky.js';
import { geometryCauses } from './geometry.js';

/** Everything on the page that is written in the code but does not happen. `place` is { setWidth, width, pace }. */
export async function findCauses(doc, place) {
  const found = [];
  for (const el of findSticky(doc)) { await place.pace(); found.push(await explainSticky(el)); }
  for (const el of findLayered(doc)) { await place.pace(); const cause = await explainLayer(el); if (cause) found.push(cause); }
  await place.pace();
  found.push(...findLosers(doc, readRules(doc)));
  for (const parent of overflowingLayouts(doc)) {
    await place.pace();
    const cause = await explainOverflow(parent, place.pace);
    if (cause) found.push(cause);
  }
  for (const el of findAnchored(doc)) { await place.pace(); found.push(await explainAnchor(el, place)); }
  found.push(...await geometryCauses(doc, place.pace));
  return found.filter(({ isFine }) => !isFine);
}

/** What can be said about one element, or about the nearest part around it: { causes, properties }. */
export async function explainPart(doc, id, place) {
  const el = byId(doc, id), causes = [];
  if (!el) return { causes, properties: [] };
  const up = (list) => { for (let node = el; node; node = node.parentElement) if (list.includes(node)) return node; return null; };
  const sticky = up(findSticky(doc)), layered = up(findLayered(doc)), anchored = up(findAnchored(doc)), add = (node, cause) => { if (cause) causes.push(node === el ? cause : { ...cause, around: nameOf(node) }); };
  if (sticky) add(sticky, await explainSticky(sticky));
  if (layered) add(layered, await explainLayer(layered, true)); else add(el, await explainLayer(el, false));
  if (anchored) add(anchored, await explainAnchor(anchored, place));
  await place.pace();
  const item = closestLayout(el);
  if (item) add(item, await explainLayoutItem(item, place.pace));
  if (isLayout(el)) add(el, await explainOverflow(el, place.pace));
  const known = readRules(doc);
  causes.push(...await geometryCauses(doc, place.pace, id));
  causes.push(...findLosers(doc, known, Infinity).filter((cause) => cause.places.includes(idOf(el))).map((cause) => ({ ...cause, target: idOf(el) })));
  return { causes, properties: contested(el, known) };
}
