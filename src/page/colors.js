import { styleOf } from './frame.js';

// The real colours of a page. Browsers give them back in many notations, and a canvas turns every one of them into red, green and blue.

const known = new Map();
let brush = null;
/** { rgb, alpha } of any colour. */
function read(color) {
  if (known.has(color)) return known.get(color);
  brush ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  brush.clearRect(0, 0, 1, 1); brush.fillStyle = 'rgb(0 0 0 / 0)'; brush.fillStyle = color; brush.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = brush.getImageData(0, 0, 1, 1).data, found = { rgb: [red, green, blue], alpha: alpha / 255 };
  known.set(color, found);
  return found;
}
const over = ({ rgb, alpha }, below) => rgb.map((value, i) => Math.round(value * alpha + below[i] * (1 - alpha)));
const COLOR = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|#[\da-f]{3,8}/gi;

/** The layers of a background, the top one first. A comma between brackets does not end one. */
function layersOf(image) {
  const layers = [''];
  let depth = 0;
  for (const char of image) { depth += { '(': 1, ')': -1 }[char] || 0; if (char === ',' && !depth) layers.push(''); else layers[layers.length - 1] += char; }
  return layers;
}
/** A gradient counts as the middle of its colours, and one that only draws thin lines not at all. */
function middleOf(layer) {
  const colors = (layer.match(COLOR) || []).map(read), alpha = colors.reduce((sum, color) => sum + color.alpha, 0), isThin = colors.some((color) => !color.alpha) && /(?:^|\D)[0-3](?:\.\d+)?px/.test(layer);
  return !alpha || isThin ? { rgb: [0, 0, 0], alpha: 0 } : { rgb: [0, 1, 2].map((i) => colors.reduce((sum, color) => sum + color.rgb[i] * color.alpha, 0) / alpha), alpha: alpha / colors.length };
}
/** The background that an element has of its own, or null. */
function ownPaper(css) {
  if (/text/.test(css.backgroundClip)) return null;
  const image = css.backgroundImage, sheets = [...(/gradient/.test(image) && !/url\(/.test(image) ? layersOf(image).map(middleOf) : []), read(css.backgroundColor)].filter(({ alpha }) => alpha > 0.02);
  return sheets.length ? sheets.reduceRight((below, { rgb, alpha }) => { const all = alpha + below.alpha * (1 - alpha); return { rgb: rgb.map((value, i) => (value * alpha + below.rgb[i] * below.alpha * (1 - alpha)) / all), alpha: all }; }) : null;
}
/** The colour behind the words of an element, with everything around it. Null over a picture, which has many. */
export function paperOf(el) {
  if (!el || el.nodeType !== 1) return [255, 255, 255];
  const css = styleOf(el), own = ownPaper(css);
  if (own?.alpha > 0.97) return own.rgb.map(Math.round);
  if (/url\(/.test(css.backgroundImage)) return null;
  const below = paperOf(el.parentElement);
  return below && (own ? over(own, below) : below);
}
/** Whether an element brings its own background along. */
export const hasPaper = (el) => (ownPaper(styleOf(el))?.alpha || 0) > 0.6;

/** The colour that words in an element take when they have none of their own. */
export const toneOf = (el) => read(styleOf(el).color).rgb;
/** How strong an element is, with everything around it that is half see-through. */
const strengthOf = (el) => (el ? Number(styleOf(el).opacity) * strengthOf(el.parentElement) : 1);
/** The colour in which people see the first words in an element, or null when there are none or they are filled with a picture. */
export function inkOf(el) {
  const words = [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim());
  if (words) {
    const { rgb, alpha } = read(styleOf(el).color), seen = alpha * strengthOf(el), paper = seen < 0.97 && paperOf(el);
    return alpha <= 0.15 ? null : paper ? over({ rgb, alpha: seen }, paper) : rgb;
  }
  for (const child of el.children) { const found = child.localName !== 'svg' && inkOf(child); if (found) return found; }
  return null;
}
/** Words without a colour, because something else draws them on this page. Nobody would see them on another one. */
export function isUnseen(el) {
  if (!el.textContent.trim() || inkOf(el)) return false;
  for (const item of [el, ...el.querySelectorAll('*'), el.parentElement]) { const css = item && styleOf(item); if (css && (/text/.test(css.backgroundClip) || (parseFloat(css.webkitTextStrokeWidth) > 0 && read(css.webkitTextStrokeColor).alpha > 0.15) || css.textShadow !== 'none')) return false; }
  return true;
}
