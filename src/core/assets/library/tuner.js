import { CURVES, DEFAULT_GRADIENT, SHADERS } from '../tuner.js';
import { initialSurface } from '../surfaces.js';
import { SCENES } from '../scenes/catalog.js';
import { MOTION_PRESETS } from '../motion/timeline.js';

export const DEFAULT_CURVE = { points: CURVES[0][1], duration: 500 };

export function initialTool(kind, id) {
  switch (kind) {
    case 'curve': return DEFAULT_CURVE;
    case 'gradient': return DEFAULT_GRADIENT;
    case 'motion': return MOTION_PRESETS[0];
    case 'shader': return SHADERS.find((shader) => shader.id === id);
    case 'scene': return SCENES.find((scene) => scene.id === id)?.initial;
    default: return initialSurface(kind);
  }
}

// Shaders and interactive scenes have individual drafts. Save only the visible preset.
export function tunerPreset(tools, tab = tools.tab, id) {
  const kind = tab === 'shader' && !id && tools.interactive ? 'scene' : tab;
  if (kind === 'scene' || kind === 'shader') {
    const group = tools[kind];
    const key = id || group.id || (kind === 'scene' ? SCENES : SHADERS)[0].id;
    const value = group.drafts[key] || initialTool(kind, key);
    return { kind, value };
  }
  return { kind, value: tools[tab] || initialTool(tab) };
}

export function openTool(tools, { kind, value }) {
  if (kind === 'scene' || kind === 'shader') {
    const { id } = value;
    return {
      ...tools, tab: 'shader', interactive: kind === 'scene',
      [kind]: { id, drafts: { ...tools[kind].drafts, [id]: value } },
    };
  }
  return { ...tools, tab: kind, [kind]: value };
}

export const defaultTools = { tab: 'curve', curve: DEFAULT_CURVE, gradient: DEFAULT_GRADIENT,
  shader: { drafts: {} }, scene: { drafts: {} }, interactive: false };
