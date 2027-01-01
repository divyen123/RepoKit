import { getElementContext } from 'react-grab/primitives';
import { failedOf } from '../core/helper/report.js';
import { nameOf, selectorOf, styleOf } from '../page/frame.js';
import { drawPage } from '../page/picture.js';
import { lastErrors } from './errors.js';
import { testSelector } from './record.js';
import { fileOf, linesOf } from './sources.js';

const round = (value) => Math.round(value * 10) / 10;
const WANTED = { display: 'block', position: 'static', overflow: 'visible', 'z-index': 'auto', gap: 'normal', 'align-items': 'normal', 'justify-content': 'normal', 'flex-shrink': '1', 'white-space': 'normal', 'text-overflow': 'clip', transform: 'none', opacity: '1' };

/** The marks that Vue, Svelte, Astro and inspector plugins leave on elements: { file, line, component } or null. */
function markOf(el) {
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    const { __svelte_meta: svelte, __vueParentComponent: vue, dataset } = node, text = dataset?.vInspector || dataset?.sourceLoc || (dataset?.astroSourceFile && `${dataset.astroSourceFile}:${dataset.astroSourceLoc || ''}`);
    if (svelte?.loc) return { file: svelte.loc.file, line: svelte.loc.line };
    if (text) { const [, file, line] = /^(.*?)(?::(\d+))?(?::\d+)?$/.exec(text); return { file, line: Number(line) || null, component: dataset.component || vue?.type?.__name || '' }; }
    if (vue?.type?.__file) return { file: vue.type.__file, line: null, component: vue.type.__name || vue.type.name || '' };
  }
  return null;
}
const isOwnCode = (file) => file && !/node_modules/.test(file);

async function sourceOf(el) {
  const mark = markOf(el);
  if (mark) return { ...mark, file: fileOf(mark.file.replace(/\\/g, '/').replace(/^.*\/(?=(?:src|app|pages|components)\/)/, '')), parents: [] };
  try {
    const { filePath, lineNumber, componentName, stack, fiber } = await getElementContext(el), list = (stack || []).filter(({ fileName }) => isOwnCode(fileName)).map(({ fileName, lineNumber: line, functionName }) => ({ name: functionName || '', file: fileOf(fileName), line: line || null }));
    const own = isOwnCode(filePath) ? { file: fileOf(filePath), line: lineNumber } : list[0] || (await linesOf(fiber?._debugStack?.stack))[0] || {};
    return { file: own.file || '', line: own.line || null, component: componentName || '', parents: list.filter(({ file, line }) => file !== own.file || line !== own.line).slice(0, 3) };
  } catch { return { parents: [] }; }
}

function boxOf(el) {
  const css = styleOf(el), { left, top, width, height } = el.getBoundingClientRect(), four = (name, end = '') => ['top', 'right', 'bottom', 'left'].map((side) => round(parseFloat(css.getPropertyValue(`${name}-${side}${end}`)) || 0));
  const styles = Object.entries(WANTED).map(([name, usual]) => [name, css.getPropertyValue(name), usual]).filter(([, value, usual]) => value && value !== usual && !(value === 'inline' && usual === 'block')).map(([name, value]) => [name, value]);
  return { x: Math.round(left), y: Math.round(top), width: round(width), height: round(height), padding: four('padding'), border: four('border', '-width'), margin: four('margin'), styles: [...styles, ['font', `${css.fontSize}/${css.lineHeight} ${css.fontFamily.split(',')[0]}`], ['color', css.color]] };
}
const usesTailwind = () => [...document.styleSheets].some((sheet) => { try { return [...sheet.cssRules].some((rule) => rule.constructor.name === 'CSSLayerBlockRule' && rule.name === 'utilities'); } catch { return false; } });

/** What else the red box touches, the biggest parts first. */
function coveredBy(area, el) {
  const over = (box) => Math.max(0, Math.min(box.right, area.x + area.width) - Math.max(box.left, area.x)) * Math.max(0, Math.min(box.bottom, area.y + area.height) - Math.max(box.top, area.y));
  const list = [...document.body.querySelectorAll('button, a, input, img, h1, h2, h3, h4, p, li, label, td, span')].filter((other) => !other.contains(el) && !el.contains(other) && !other.closest('[data-rk-own]')).map((other) => ({ name: nameOf(other), size: over(other.getBoundingClientRect()) }));
  return [...new Set(list.filter(({ size }) => size > 60).sort((a, b) => b.size - a.size).map(({ name }) => name))].slice(0, 3);
}

/** The screen with the red box, as far as the browser lets a page draw itself. */
async function pictureOf(area, box) {
  const canvas = await drawPage(document, { top: window.scrollY, height: window.innerHeight }), wide = window.innerWidth, tall = window.innerHeight, frame = area || box, room = 90;
  const left = Math.max(0, frame.x - room), top = Math.max(0, frame.y - room), width = Math.min(wide - left, frame.width + room * 2), height = Math.min(tall - top, frame.height + room * 2), out = document.createElement('canvas'), ink = out.getContext('2d');
  out.width = width; out.height = height;
  ink.drawImage(canvas, left, top, width, height, 0, 0, width, height);
  ink.strokeStyle = '#d11a42'; ink.lineWidth = 3; ink.strokeRect(frame.x - left, frame.y - top, frame.width, frame.height);
  return out.toDataURL('image/png');
}

/** Everything a coding agent needs to know about this part. */
export async function reportOn(el, area, requests) {
  const box = boxOf(el), [source, errors, picture] = await Promise.all([sourceOf(el), lastErrors(5), pictureOf(area, box).catch(() => null)]);
  const copy = el.cloneNode(true);
  copy.querySelectorAll('[data-rk-own], script, style').forEach((part) => part.remove());
  for (const input of [copy, ...copy.querySelectorAll('input')]) if (input.type === 'password') input.removeAttribute('value');
  return {
    name: nameOf(el), tag: el.localName, ...source, selector: selectorOf(el), testSelector: testSelector(el), html: copy.outerHTML.slice(0, 1200),
    page: { url: location.protocol === 'about:' ? '/' : `${location.pathname}${location.search}${/^#\/?\w/.test(location.hash) ? location.hash : ''}`, width: window.innerWidth, height: window.innerHeight, isDark: matchMedia('(prefers-color-scheme: dark)').matches },
    box, area: area && { ...area, names: coveredBy(area, el) }, classes: el.getAttribute('class') || '', parentClasses: el.parentElement?.getAttribute('class') || '', isTailwind: usesTailwind(),
    errors, requests: failedOf(requests).map(({ question, ...sent }) => sent), picture, // eslint-disable-line no-unused-vars
  };
}
