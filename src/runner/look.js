import { clock, finishAnimations, isWaiting, now } from './clock.js';
import { busy, frame, pause, real } from './real.js';

// Many pages show a part only once people scroll to it. The browser's own IntersectionObserver goes by what is visible of RepoKit's
// window, so the page gets one that goes by the page alone.

const watchers = new Set();
/**
 * `isWatched`: a script wants to know when the window gets another size, so it may arrange the page anew on other screens.
 * `hearsScroll`: a script wants to know when people scroll. `isWide`: for a moment, all of the page counts as visible.
 */
export const screen = { isWatched: false, hearsScroll: false, isWide: false };
const lengthOf = (text, size) => (text.endsWith('%') ? (parseFloat(text) / 100) * size : parseFloat(text) || 0);
class Watcher {
  constructor(callback, { root = null, rootMargin = '0px', threshold = 0 } = {}) { Object.assign(this, { callback, root, rootMargin, thresholds: [threshold].flat(), targets: new Map(), queue: [] }); }
  observe(target) { if (!this.targets.has(target)) this.targets.set(target, null); watchers.add(this); }
  unobserve(target) { this.targets.delete(target); }
  disconnect() { this.targets.clear(); watchers.delete(this); }
  takeRecords() { return this.queue.splice(0); }
  check() {
    const around = this.root?.getBoundingClientRect?.() || { top: 0, left: 0, bottom: innerHeight, right: innerWidth }, margin = this.rootMargin.trim().split(/\s+/);
    const [top, right = top, bottom = top, left = right] = margin, high = around.bottom - around.top, wide = around.right - around.left;
    const area = screen.isWide && !this.root ? { top: -Infinity, bottom: Infinity, left: -Infinity, right: Infinity } : { top: around.top - lengthOf(top, high), bottom: around.bottom + lengthOf(bottom, high), left: around.left - lengthOf(left, wide), right: around.right + lengthOf(right, wide) };
    for (const [target, before] of this.targets) {
      if (!target.isConnected && before === null) continue;
      const box = target.getBoundingClientRect(), x0 = Math.max(box.left, area.left), x1 = Math.min(box.right, area.right), y0 = Math.max(box.top, area.top), y1 = Math.min(box.bottom, area.bottom), isIn = target.isConnected && x1 >= x0 && y1 >= y0 && (box.width + box.height > 0 || target.getClientRects().length > 0);
      const share = !isIn ? 0 : box.width * box.height ? ((x1 - x0) * (y1 - y0)) / (box.width * box.height) : 1, step = isIn ? 1 + this.thresholds.filter((one) => share >= one).length : 0;
      if (step === before) continue;
      this.targets.set(target, step);
      this.queue.push({ target, isIntersecting: isIn && share >= Math.min(...this.thresholds), intersectionRatio: share, boundingClientRect: box, intersectionRect: isIn ? new DOMRect(x0, y0, x1 - x0, y1 - y0) : new DOMRect(), rootBounds: new DOMRect(around.left, around.top, wide, high), time: performance.now() });
    }
    if (this.queue.length) this.callback(this.takeRecords(), this);
  }
}
const checkAll = () => { for (const watcher of [...watchers]) { try { watcher.check(); } catch (error) { reportError(error); } } };
export function installWatchers() {
  window.IntersectionObserver = Watcher;
  const watched = (work) => function (...rest) { screen.isWatched = true; return work.apply(this, rest); }, listen = window.addEventListener, { observe } = ResizeObserver.prototype;
  const heard = (type) => { if (type === 'resize' || type === 'orientationchange') screen.isWatched = true; if (type === 'scroll' || type === 'wheel') screen.hearsScroll = true; };
  window.addEventListener = (type, ...rest) => { heard(type); return listen.call(window, type, ...rest); };
  document.addEventListener = (type, ...rest) => { heard(type); return listen.call(document, type, ...rest); };
  window.matchMedia = watched(window.matchMedia.bind(window));
  ResizeObserver.prototype.observe = watched(observe);
  const again = () => { checkAll(); real.setTimeout(() => real.frame(again), 40); };
  real.frame(again);
}

const isSeen = (el, least = 0.95) => { const css = getComputedStyle(el); return Number(css.opacity) > least && css.visibility === 'visible' && css.display !== 'none' && !/^inset\((?:0px |0% )*100%/.test(css.clipPath); };
/** Goes to a place on the page and lets it do there what it does when people arrive. */
async function goTo(top, ms = 0) { window.scrollTo({ top, behavior: 'instant' }); await frame(); checkAll(); await frame(); if (ms) await pause(ms); finishAnimations(); }
/** Visits the whole page once. Gives how each part that was hidden before looks when people get to it. */
export async function lookThrough() {
  const seen = new Map(), scroller = document.scrollingElement, high = innerHeight, step = high * 0.75, started = real.now();
  if (!document.body || !scroller || scroller.scrollHeight < high * 1.2) return seen;
  const hidden = [...document.body.querySelectorAll('*')].filter((el) => !isSeen(el));
  if (!hidden.length) return seen;
  const note = (isHere = () => true) => { for (const el of hidden) if (el.isConnected && !seen.has(el) && isSeen(el) && isHere(el.getBoundingClientRect())) seen.set(el, [el.getAttribute('class'), el.getAttribute('style')]); };
  // First as if the window were as high as the page. Most pages show everything then.
  screen.isWide = true;
  checkAll(); await frame(); checkAll(); await pause(140); finishAnimations(); await frame(); note();
  screen.isWide = false;
  // Others go by how far people have scrolled. One jump to the end is enough for what stays, and the rest is visited.
  await goTo(scroller.scrollHeight, 120); note();
  const places = new Set(!screen.hearsScroll ? [] : hidden.flatMap((el) => { const box = !seen.has(el) && el.isConnected && el.getBoundingClientRect(); return box && box.width * box.height ? [Math.floor((box.top + window.scrollY) / step)] : []; }));
  for (const place of [...places].filter((at) => at > 0 && at * step < scroller.scrollHeight).sort((a, b) => a - b)) { if (real.now() - started > 2000) break; await goTo(place * step); note((box) => box.bottom > 0 && box.top < high); }
  // What follows the scrolling slowly needs a moment to come back, and nobody can tell when a drawn background has. One that the first
  // screen covers is not drawn there at all, so it gets a stop below it.
  const isDrawn = document.querySelector('canvas');
  if (isDrawn) await goTo(high * 1.1, 350);
  await goTo(0, isDrawn ? 500 : 80);
  if (screen.hearsScroll && !isDrawn) await quiet(120, 600);
  return seen;
}
const kindOf = (el) => (el.textContent.trim() ? 'words' : el.matches('img, video, canvas') || el.querySelector('img, video, canvas') ? 'picture' : '');
/** Whether something of the same kind lies where this part would be. Cards and slides take turns at one place, and only one can be shown. */
function isTaken(el) {
  const box = el.getBoundingClientRect(), kind = kindOf(el);
  return Boolean(kind) && [...el.parentElement?.children || []].some((other) => {
    if (other === el || other.localName !== el.localName || !isSeen(other) || kindOf(other) !== kind) return false;
    const its = other.getBoundingClientRect(), wide = Math.min(box.right, its.right) - Math.max(box.left, its.left), high = Math.min(box.bottom, its.bottom) - Math.max(box.top, its.top);
    return wide > 0 && high > 0 && wide * high > Math.min(box.width * box.height, its.width * its.height) * 0.5;
  });
}
/** Shows the parts again that hide as soon as people have scrolled past them. */
export function keepSeen(seen) {
  const put = (el, name, value) => { if (value === null) el.removeAttribute(name); else el.setAttribute(name, value); };
  for (const [el, [cls, style]] of seen) {
    // One that is only dimmed is meant to be: the tab next to the open one, for example.
    if (!el.isConnected || isSeen(el, 0.45)) continue;
    const now = [el.getAttribute('class'), el.getAttribute('style')], show = ([names, own]) => { put(el, 'class', names); put(el, 'style', own); };
    show([cls, style]);
    if (isTaken(el)) show(now);
  }
}

/** Bands of words and logos that run by themselves: rows wider than their window that stand somewhere else a moment later. */
export async function rowsThatRun() {
  const rows = [...document.body.querySelectorAll('*')].filter((el) => el.scrollWidth > el.parentElement.clientWidth + 1 && /hidden|clip/.test(getComputedStyle(el.parentElement).overflowX)), leftOf = (el) => el.getBoundingClientRect().left, before = rows.map(leftOf);
  if (rows.length) { await frame(); await pause(50); await frame(); }
  return new Set(rows.filter((el, i) => Math.abs(leftOf(el) - before[i]) > 0.1));
}

const PATIENCE = 15_000;
/**
 * Waits until the page stands: nothing has changed for a moment, no request is on its way, and it plans nothing for the next seconds.
 * `longest` counts from its last answer, because apps load themselves in parts, and that takes longer on a busy computer.
 */
export async function quiet(calm, longest) {
  for (const start = real.now(); real.now() - start < PATIENCE && (busy.requests || real.now() - Math.max(start, busy.answeredAt) < longest); await pause(40)) {
    finishAnimations();
    if (!busy.requests && real.now() - busy.changedAt > calm && now() - clock.opened > 3000 && !isWaiting()) return true;
  }
  return false;
}
