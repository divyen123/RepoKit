import { MAX_ROWS, MIN_ROWS } from './estimate.js';

// Turns estimates into the shapes on the page: places on the slider's scale, and a curve for each route.
// The scale multiplies by ten at every step, so a place runs from 0 (100 rows) to 1 (a million rows).

const DECADES = Math.log10(MAX_ROWS / MIN_ROWS), POINTS = 33, HALVINGS = 8, HIGHEST = 1e9;
const clamp = (value) => Math.max(0, Math.min(1, value));
const exactRows = (place) => MIN_ROWS * 10 ** (DECADES * clamp(place));

/** The number of rows at a place, rounded to two digits so that it stays easy to read. */
export function rowsAt(place) {
  const exact = exactRows(place), unit = 10 ** (Math.floor(Math.log10(exact) + 1e-9) - 1);
  return Math.round(exact / unit) * unit;
}
export const placeOf = (rows) => clamp(Math.log10(rows / MIN_ROWS) / DECADES);

/** The marks of the scale, as on a slide rule: 100, 200, 300 … 900, 1,000, 2,000 … `size` is 2 at every step of ten. */
export const TICKS = Array.from({ length: DECADES * 9 + 1 }, (_, i) => ({ place: (Math.floor(i / 9) + Math.log10((i % 9) + 1)) / DECADES, size: i % 9 === 0 ? 2 : i % 9 === 4 ? 1 : 0 }));

/**
 * How the rows that a route reads grow with its tables. `turns` holds the places where it gets heavier, and
 * `heavyFrom` the table size from which it is heavy, if there is one.
 */
export function curveOf(estimate, route) {
  const measure = (place) => { const { read, level } = estimate.sums(route, exactRows(place)); return { place, read, level }; };
  const points = Array.from({ length: POINTS }, (_, i) => measure(i / (POINTS - 1))), turns = [{ place: 0, level: points[0].level }];
  for (let i = 1; i < points.length; i++) {
    for (let at = points[i - 1]; at.level !== points[i].level;) {
      let low = at.place, next = points[i];
      for (let n = 0; n < HALVINGS; n++) {
        const middle = measure((low + next.place) / 2);
        if (middle.level === at.level) low = middle.place; else next = middle;
      }
      turns.push({ place: next.place, level: next.level });
      at = next;
    }
  }
  const heavy = turns.find((turn) => turn.level === 2);
  return { points, turns, heavyFrom: heavy ? rowsAt(heavy.place) : null };
}

export const isSameCurve = (a, b) => a === b || a.points.every((point, i) => point.level === b.points[i].level && Math.round(point.read) === Math.round(b.points[i].read));

/** The largest row count that lanes have room for. One extreme route may not press all the others flat. */
export const topOf = (curves) => Math.min(HIGHEST, Math.max(MAX_ROWS, ...curves.map(({ points }) => points.at(-1).read)));

/** How high a row count stands in its lane, from 0 to 1. All lanes share one scale, which also multiplies by ten. */
export const heightOf = (read, top) => clamp(Math.log10(1 + read) / Math.log10(1 + top));

/** The height of a drawn curve at any place, so that the dot sits right on the line. */
export function heightAt({ points }, place, top) {
  const at = clamp(place) * (points.length - 1), i = Math.min(points.length - 2, Math.floor(at)), [left, right] = [points[i], points[i + 1]].map(({ read }) => heightOf(read, top));
  return left + (right - left) * (at - i);
}

/** The line of a curve, for a drawing that is 100 wide and 100 high. */
export const linePath = ({ points }, top) => points.map(({ place, read }, i) => `${i ? 'L' : 'M'}${+(place * 100).toFixed(3)} ${+(100 - heightOf(read, top) * 100).toFixed(2)}`).join('');
