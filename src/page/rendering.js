import { countFindings, landmarks } from '../core/page/rendering.js';
import { asideOf } from './aside.js';
import { scanPage } from './overflow.js';

export function measureRendering(win, withLayout = false) {
  const doc = win.document, root = doc.documentElement;
  const styles = [...doc.querySelectorAll('style,link[rel~="stylesheet"]')].filter((el) =>
    !el.disabled && !el.closest('[data-rk-own]') && (!el.media || win.matchMedia(el.media).matches));
  let failedStyles = 0, unreadable = 0;
  for (const el of styles) {
    if (!el.sheet) { failedStyles++; continue; }
    try { void el.sheet.cssRules.length; } catch { unreadable++; }
  }
  const images = [...doc.images].filter((el) => !el.closest('[data-rk-own]') && (el.currentSrc || el.hasAttribute('src') || el.srcset));
  const fonts = [...doc.fonts], orders = new Map(), parts = [];
  let controls = 0;
  for (const el of doc.body.querySelectorAll(landmarks.join(','))) {
    if (el.closest('[data-rk-own]')) continue;
    const box = el.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0 || el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) continue;
    const tag = el.localName, order = (orders.get(tag) || 0) + 1;
    orders.set(tag, order);
    if (['button', 'input', 'select', 'textarea'].includes(tag)) controls++;
    if (parts.length < 80) parts.push({ tag, order, x: Math.round(box.left + win.scrollX), y: Math.round(box.top + win.scrollY),
      w: Math.round(box.width), h: Math.round(box.height) });
  }
  const emptyRoots = [...doc.querySelectorAll('#root, #app, #__next, #__nuxt, [data-reactroot]')].filter((el) =>
    !el.textContent.trim() && !el.querySelector('img,video,canvas,svg,button,input,iframe')).length;
  const moving = (doc.getAnimations?.() || []).filter((anim) => anim.playState === 'running' &&
    !anim.effect?.target?.closest?.('[data-rk-own]') && anim.effect?.getComputedTiming().iterations !== Infinity).length;
  const resources = win.performance.getEntriesByType('resource').filter((entry) =>
    ['css', 'img', 'script', 'link'].includes(entry.initiatorType) && entry.responseStatus >= 400).length;
  return {
    width: win.innerWidth, height: win.innerHeight, available: root.clientWidth,
    pageWidth: root.scrollWidth, pageHeight: root.scrollHeight, styles: styles.length, failedStyles, unreadable,
    images: images.length, failedImages: images.filter((img) => img.complete && !img.naturalWidth).length,
    pendingImages: images.filter((img) => !img.complete).length,
    fonts: fonts.length, failedFonts: fonts.filter((font) => font.status === 'error').length,
    pendingFonts: fonts.filter((font) => font.status === 'loading').length,
    shadow: [...doc.body.querySelectorAll('*')].filter((el) => el.shadowRoot && !el.closest('[data-rk-own]')).length,
    controls, emptyRoots, parts, moving, resources,
    findings: withLayout ? countFindings(scanPage(win, { sampleScroll: false, isTouch: false }, asideOf(win)).found) : null,
  };
}

// Coalesce a render burst, but keep reporting even if an app updates continuously.
export function watchRendering(doc, notify, interactive = false, mutations = true) {
  const win = doc.defaultView;
  if (!win) return undefined;
  const fonts = doc.fonts;
  let timer, deadline, stopped = false;
  const flush = () => {
    clearTimeout(timer); clearTimeout(deadline); deadline = undefined;
    if (!stopped && doc.defaultView && doc.body) notify();
  };
  function queue(event) {
    if (stopped || event?.target?.closest?.('[data-rk-own]')) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 180);
    deadline ??= setTimeout(flush, 1200);
  }
  const events = ['load', 'error', 'animationend', 'animationcancel', 'transitionend', 'transitioncancel',
    ...(interactive ? ['click', 'input', 'change', 'submit', 'scroll'] : [])];
  for (const type of events) doc.addEventListener(type, queue, true);
  win.addEventListener('resize', queue);
  fonts.addEventListener('loadingdone', queue);
  fonts.addEventListener('loadingerror', queue);
  const observer = mutations && new win.MutationObserver((entries) => {
    if (entries.some(({ target }) => !target.closest?.('[data-rk-own]'))) queue();
  });
  if (mutations) observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
  const size = new win.ResizeObserver(() => queue());
  size.observe(doc.documentElement);
  // A module change can remove a frame before React runs the effect cleanup.
  // Stop measuring while the frame still owns its window and font set.
  function leaving(event) {
    if (!event.persisted) stop();
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer); clearTimeout(deadline);
    if (observer) observer.disconnect();
    size.disconnect();
    for (const type of events) doc.removeEventListener(type, queue, true);
    win.removeEventListener('pagehide', leaving);
    win.removeEventListener('resize', queue);
    fonts.removeEventListener('loadingdone', queue);
    fonts.removeEventListener('loadingerror', queue);
  }
  win.addEventListener('pagehide', leaving);
  queue();
  return stop;
}
