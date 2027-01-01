import { colorText, inkFor } from '../page/contrast.js';

export const SURFACES = { shadow: 'Shadow', glass: 'Glass', border: 'Border', background: 'Background' };
export const LAYER_LIMIT = 6;

export const shadowLayer = (x = 0, y = 8, blur = 18, spread = -4, opacity = 20, color = '#18234b', inset = false) =>
  ({ x, y, blur, spread, opacity, color, inset });

const glass = (tint, opacity, blur, saturation, noise) => ({ tint, opacity, blur, saturation, noise });
const border = (mode, width, color, end = '#13d1bb', radius = 20) =>
  ({ mode, width, color, end, radius, angle: 120, glow: 18, speed: 4 });
const pattern = (mode, base, color, size, weight, opacity) =>
  ({ mode, base, color, size, weight, opacity, second: '#f796bf', third: '#4bddd4', x: 16, y: 18 });

export const SURFACE_PRESETS = {
  shadow: [
    ['Soft', { layers: [shadowLayer(0, 3, 7, -2, 13), shadowLayer(0, 18, 36, -10, 22)] }],
    ['High', { layers: [shadowLayer(0, 8, 16, -6, 16), shadowLayer(0, 32, 60, -14, 38)] }],
    ['Inset', { layers: [shadowLayer(2, 4, 14, 0, 25, '#2f3760', true)] }],
    ['Offset', { layers: [shadowLayer(6, 6, 0, 0, 100, '#7b64ff'), shadowLayer(12, 12, 0, 0, 100, '#282353')] }],
    ['Halo', { layers: [shadowLayer(-12, 8, 42, -3, 50, '#6655ff'), shadowLayer(15, 4, 42, -5, 55, '#fa68ae')] }],
  ],
  glass: [
    ['Frost', glass('#ffffff', 42, 18, 145, 3)],
    ['Smoke', glass('#12182d', 54, 22, 115, 5)],
    ['Sea glass', glass('#72e5cf', 30, 14, 155, 8)],
    ['Rose', glass('#ffbee0', 44, 9, 135, 5)],
    ['Crystal', glass('#ffffff', 18, 4, 170, 0)],
  ],
  border: [
    ['Solid', border('solid', 3, '#6c56ec')],
    ['Dashed', border('dashed', 2, '#627393')],
    ['Gradient', border('gradient', 4, '#7459ff', '#ff668d')],
    ['Animated', border('animated', 4, '#6454ef', '#35e6d3')],
    ['Glow', border('glow', 2, '#775bff')],
  ],
  background: [
    ['Mesh', pattern('mesh', '#f4e1ff', '#9b8cff', 76, 0, 95)],
    ['Dots', pattern('dots', '#f4f6ff', '#5f5baf', 22, 2, 46)],
    ['Grid', pattern('grid', '#151a31', '#a2bafc', 32, 1, 26)],
    ['Waves', pattern('waves', '#e0faf5', '#069989', 72, 2, 35)],
  ],
};

export function initialSurface(kind) {
  return SURFACE_PRESETS[kind][kind === 'border' ? 2 : 0][1];
}

// Rows are in CSS paint order, front to back. All edits produce new snapshots.
export function editLayers(layers, index, change) {
  if (!layers[index]) return layers;
  if (change === 'add') return layers.length < LAYER_LIMIT ? [...layers, shadowLayer()] : layers;
  if (change === 'remove') return layers.length > 1 ? layers.filter((_, i) => i !== index) : layers;
  if (change === 'up' || change === 'down') {
    const to = index + (change === 'up' ? -1 : 1);
    if (!layers[to]) return layers;
    return layers.with(to, layers[index]).with(index, layers[to]);
  }
  return layers.with(index, { ...layers[index], ...change });
}

const alpha = (hex, percent) => hex + Math.round(255 * percent / 100).toString(16).padStart(2, '0');
const svgTile = (width, height, content) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${content}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};

export function shadowCss({ layers }) {
  return layers.map(({ inset, x, y, blur, spread, color, opacity }) =>
    `${inset ? 'inset ' : ''}${x}px ${y}px ${blur}px ${spread}px ${alpha(color, opacity)}`).join(', ');
}

export function glassFilter({ blur, saturation }) {
  return `blur(${blur}px) saturate(${saturation}%)`;
}

function grain(noise) {
  return svgTile(160, 160, `<filter id="n"><feTurbulence baseFrequency=".82" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#n)" opacity="${noise / 100}"/>`);
}

function patternCss({ mode, base, color, second, third, size, weight, opacity, x, y }, strength) {
  const amount = opacity * strength, ink = alpha(color, amount), paper = alpha(base, 100 * strength);
  const tile = `0 0 / ${size}px ${size}px`;
  if (mode === 'mesh') {
    const spot = (tint, a, b) => `radial-gradient(ellipse at ${a}% ${b}%, ${alpha(tint, amount)}, transparent ${size}%)`;
    return `${spot(color, x, y)}, ${spot(second, 92, 12)}, ${spot(third, 66, 100)}, ${paper}`;
  }
  if (mode === 'dots') return `radial-gradient(circle, ${ink} ${weight}px, transparent ${weight + 0.5}px) ${tile}, ${paper}`;
  if (mode === 'grid') {
    const line = (angle) => `linear-gradient(${angle}deg, ${ink} ${weight}px, transparent ${weight}px) ${tile}`;
    return `${line(0)}, ${line(90)}, ${paper}`;
  }
  const height = size / 2;
  const wave = svgTile(size, height, `<path d="M0 ${height / 2} q${size / 4} -${height * 0.7} ${size / 2} 0 t${size / 2} 0" fill="none" stroke="${ink}" stroke-width="${weight}"/>`);
  return `${wave} 0 0 / ${size}px ${height}px, ${paper}`;
}

export function surfaceFill(background, glass) {
  if (!glass) return patternCss(background, 1);
  const tint = alpha(glass.tint, glass.opacity);
  const noise = glass.noise ? grain(glass.noise) + ', ' : '';
  // Leave the backdrop visible when a translucent tint and a pattern are both selected.
  return noise + (background ? `linear-gradient(${tint}, ${tint}), ${patternCss(background, 0.48)}` : tint);
}

export function borderGlow(b) {
  return b?.mode === 'glow' ? `0 0 ${b.glow}px ${alpha(b.color, 70)}` : '';
}

const rgb = (hex) => hex.slice(1).match(/../g).map((pair) => Number.parseInt(pair, 16));
// Estimate the fill behind the label. A transparent surface may sit over any page.
export function surfaceInk({ foreground, backgroundEffect, glassEffect, matchText }) {
  if (matchText === false || !(backgroundEffect || glassEffect)) return foreground;
  const paper = rgb(backgroundEffect?.base || glassEffect.tint);
  if (backgroundEffect && glassEffect) {
    const tint = rgb(glassEffect.tint);
    for (let i = 0; i < 3; i++) paper[i] += (tint[i] - paper[i]) * glassEffect.opacity / 100;
  }
  return colorText(inkFor(paper, [rgb(foreground)]));
}
