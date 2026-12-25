import { curveOf, topOf } from './curve.js';
import { createEstimator, MAX_ROWS } from './estimate.js';
import { findFixes } from './fixes.js';

// What the page shows before anyone tries something out: every route with its curve, and what would help.

/** The settings the page starts with. */
export const START = { share: 0.01, small: [], unseen: 'exist' };

const partsOf = (route, estimate) => [...estimate(route, MAX_ROWS).steps.values()].flatMap((step) => step.parts);
/** Tables that the project does not describe may lack an index, which nobody can see from here. */
const isUnsure = (part) => part.blind && part.maybe > 0;

/**
 * Everything that stays the same while the slider moves and fixes are switched on. The heaviest route at a million
 * rows comes first, and the lanes keep that order. `words` is what the search looks through.
 */
export function overview(model, options = START) {
  const estimate = createEstimator(model, options), end = ({ curve }) => curve.points.at(-1);
  const lanes = model.routes.filter((route) => route.steps.length).map((route) => {
    const parts = partsOf(route, estimate);
    return { route, curve: curveOf(estimate, route), words: [route.method, route.path, route.file, ...new Set(parts.map((part) => part.table))].join(' ').toLowerCase(), isUnsure: parts.some(isUnsure) };
  }).sort((a, b) => end(b).level - end(a).level || end(b).read - end(a).read || a.route.path.localeCompare(b.route.path));
  return { lanes, top: topOf(lanes.map(({ curve }) => curve)), unseen: lanes.filter((lane) => lane.isUnsure).length, fixes: findFixes(model, { ...options, base: estimate }) };
}
