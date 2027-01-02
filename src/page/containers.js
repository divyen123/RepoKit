import { widthTransitions } from '../core/page/containerWidths.js';
import { byId, idOf, selectorOf } from './frame.js';

function canSize(el) {
  return el && el !== el.ownerDocument.documentElement && el.getBoundingClientRect().width &&
    el.matches('body, main, header, footer, section, article, div, nav, aside, form, fieldset, ul, ol, li, figure, details, dialog, blockquote, h1, h2, h3, p, button, a, span') &&
    !['contents', 'inline', 'none'].includes(el.ownerDocument.defaultView.getComputedStyle(el).display);
}

export function containersFor(doc, picked) {
  if (!doc?.defaultView) return [];
  const found = new Set();
  for (let el = byId(doc, picked); el; el = el.parentElement) if (canSize(el)) found.add(el);
  for (const el of doc.body.querySelectorAll('*')) {
    if (doc.defaultView.getComputedStyle(el).containerType !== 'normal' && canSize(el)) found.add(el);
    if (found.size >= 100) break;
  }
  if (!found.size) for (const el of doc.body.querySelectorAll('main,section,article,nav,header,footer,div')) {
    if (canSize(el)) found.add(el);
    if (found.size >= 20) break;
  }
  if (!found.size) found.add(doc.body);
  return [...found].map((el) => ({ id: idOf(el), selector: selectorOf(el) }));
}

function measure(el) {
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return Math.max(0, Math.round(el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)));
}

// Delegate query expressions, including em units and chained ranges, to the page copy's own CSS engine.
function conditions(el, style) {
  if (!/(inline-size|^size)/.test(style.containerType)) return [];
  const doc = el.ownerDocument, win = doc.defaultView, found = new Set();
  function visit(rules) {
    for (const rule of rules) {
      if (found.size >= 60) break;
      if (rule instanceof win.CSSContainerRule) {
        const condition = rule.conditionText;
        if (!condition || /[{};@]/.test(condition) || !/(width|inline-size)/i.test(condition)) continue;
        const name = condition.split('(')[0].trim();
        if (!name || name === 'not' || style.containerName.split(/\s+/).includes(name)) found.add(condition);
      } else if (rule.cssRules && !(rule instanceof win.CSSMediaRule && !win.matchMedia(rule.conditionText).matches) &&
        !(rule instanceof win.CSSSupportsRule && !win.CSS.supports(rule.conditionText))) visit(rule.cssRules);
    }
  }
  if (!win.CSSContainerRule) return [];
  for (const sheet of doc.styleSheets) {
    if (sheet.disabled || (sheet.media?.mediaText && !win.matchMedia(sheet.media.mediaText).matches)) continue;
    try { visit(sheet.cssRules); } catch { /* inaccessible stylesheet */ }
  }
  const list = [...found];
  if (!list.length) return [];
  const probe = doc.createElement('span'), css = doc.createElement('style');
  probe.hidden = true;
  probe.setAttribute('data-rk-query-probe', '');
  css.textContent = list.map((rule, i) => `@container ${rule} { [data-rk-query-probe] { --rk-match-${i}: 1 !important } }`).join('\n');
  try {
    doc.head.append(css); el.append(probe);
    const reading = win.getComputedStyle(probe);
    return list.map((rule, i) => ({ rule, matches: reading.getPropertyValue('--rk-match-' + i).trim() === '1' }));
  } finally { probe.remove(); css.remove(); }
}

function setWidth(el, width) {
  const set = (prop, value) => el.style.setProperty(prop, value, 'important');
  set('box-sizing', 'content-box'); set('width', width + 'px'); set('min-width', width + 'px'); set('max-width', width + 'px');
}
const restore = (el, original) => original === null ? el.removeAttribute('style') : el.setAttribute('style', original);

export function previewContainer(doc, id, width, report) {
  const el = byId(doc, id);
  if (!el || !doc.defaultView) return undefined;
  const original = el.getAttribute('style');
  if (width !== null) setWidth(el, width);
  const style = doc.defaultView.getComputedStyle(el);
  const overflow = Math.max(0, el.scrollWidth - el.clientWidth);
  let reason = '';
  if (overflow) {
    const box = el.getBoundingClientRect();
    const child = [...el.children].find((node) => {
      const rect = node.getBoundingClientRect();
      return rect.right > box.right + 0.5 || rect.left < box.left - 0.5 || node.scrollWidth > node.clientWidth + 1;
    });
    const cause = child ? doc.defaultView.getComputedStyle(child) : style;
    const detail = cause.whiteSpace === 'nowrap' ? 'Text cannot wrap.' : style.display.includes('flex') && style.flexWrap === 'nowrap'
      ? 'The flex row cannot wrap.' : `Check min-width (${cause.minWidth}) and long content.`;
    reason = `${child ? selectorOf(child) : selectorOf(el)} · ${detail}`;
  }
  const box = el.getBoundingClientRect(), viewport = doc.documentElement.clientWidth;
  const left = Math.max(0, Math.round(-box.left)), right = Math.max(0, Math.round(box.right - viewport));
  report({ width: measure(el), overflow, reason, viewport, left, right, testing: width !== null,
    type: style.containerType, name: style.containerName, queries: conditions(el, style) });
  return () => restore(el, original);
}

export function scanContainer(doc, id) {
  const el = byId(doc, id);
  if (!el) return [];
  const original = el.getAttribute('style');
  try {
    return widthTransitions((width) => { setWidth(el, width); return el.scrollWidth > el.clientWidth; });
  } finally { restore(el, original); }
}
