import { real } from './real.js';

// Time for the page. It runs faster while a page opens, so entrances and loading screens are over sooner, and stops while it is copied.

let speed = 1, base = real.now(), shown = real.now();
const due = new Map();
let next = 1;
/** `opened` is when the page was written. */
export const clock = { isStill: false, opened: 0 };
export const now = () => (real.now() - base) * speed + shown;
export function setSpeed(next) { shown = now(); base = real.now(); speed = next; }

const keys = new Map();
/** Whether the page has set itself something to do within its next seconds, such as taking its loading screen away. */
export const isWaiting = () => { const last = clock.opened + LONG; for (const at of due.values()) if (at < last) return true; return false; };
/** Loading screens and entrances take a few seconds. A slider that waits longer than this has nothing to do with opening. */
const LONG = 9000;

export function installClock() {
  const started = real.Date.now() - real.now();
  performance.now = now;
  window.Date = class extends real.Date { constructor(...parts) { if (parts.length) super(...parts); else super(started + now()); } static now() { return Math.round(started + now()); } };
  const run = (work, rest) => { if (typeof work === 'function') work(...rest); else new Function(work)(); };
  // While the page stands still, what is due waits.
  const later = (work, rest) => { if (clock.isStill) real.setTimeout(() => later(work, rest), 50); else run(work, rest); };
  window.setTimeout = (work, wait = 0, ...rest) => {
    const key = next++;
    if (wait < 8000) due.set(key, now() + wait);
    const id = real.setTimeout(() => { due.delete(key); later(work, rest); }, wait / speed);
    keys.set(id, key);
    return id;
  };
  const { clearTimeout } = window;
  window.clearTimeout = (id) => { due.delete(keys.get(id)); clearTimeout(id); };
  window.setInterval = (work, wait = 0, ...rest) => real.setInterval(() => { if (!clock.isStill) run(work, rest); }, Math.max(wait / speed, 4));
  window.requestAnimationFrame = (work) => real.frame(function draw() { if (clock.isStill) real.setTimeout(() => real.frame(draw), 50); else work(now()); });
}

/** Lets every animation that has an end jump to it. */
export function finishAnimations() {
  for (const animation of document.getAnimations?.() || []) { try { if (animation.effect.getComputedTiming().endTime !== Infinity) animation.finish(); } catch { /* it has no end */ } }
}
