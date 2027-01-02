import { PRESETS, STATES } from '../components/catalog.js';
import { MAX_FRAMES, MOTION_PRESETS, TRIGGERS } from '../motion/timeline.js';
import { FONTS, MODES, ROLES, THEMES } from '../tokens/theme.js';
import { GRADIENTS, SPACES } from '../tuner.js';
import { LAYER_LIMIT, SURFACES, SURFACE_PRESETS } from '../surfaces.js';
import { initialTool } from './tuner.js';
import { KINDS } from './items.js';

const hex = (v) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);
const object = (v) => !!v && Object.getPrototypeOf(v) === Object.prototype;
const text = (v) => typeof v === 'string' && v.length <= 600;
const array = (v, min, max, valid) => Array.isArray(v) && v.length >= min && v.length <= max && Array.from(v).every(valid);
const curve = (v) => array(v, 4, 4, Number.isFinite);

// Check stored values against their built-in preset before passing them to a renderer or editor.
function matches(value, model) {
  if (typeof model === 'number') return Number.isFinite(value);
  if (typeof model === 'boolean') return typeof value === 'boolean';
  if (typeof model === 'string') return model.startsWith('#') ? hex(value) : text(value);
  if (Array.isArray(model)) return array(value, 1, 12, (entry) => matches(entry, model[0]));
  return object(value) && Object.keys(model).every((key) => matches(value[key], model[key]));
}

function tool(kind, value) {
  if (!object(value) || value.theme || value.design) return false;
  if (kind === 'motion') {
    const model = MOTION_PRESETS.find((item) => item.kind === value.kind);
    return !!model && matches(value, model) && curve(value.points) && Object.hasOwn(TRIGGERS, value.trigger)
      && value.frames.length <= MAX_FRAMES && value.frames[0].at === 0 && value.frames.at(-1).at === 100
      && value.frames.every((frame, i) => !i || frame.at > value.frames[i - 1].at);
  }
  const model = initialTool(kind, value.id);
  if (!model || !matches(value, model)) return false;
  if (kind === 'curve') return curve(value.points);
  if (kind === 'gradient') return GRADIENTS.includes(value.kind) && SPACES.some(([id]) => value.space === id)
    && value.stops.length >= 2 && value.stops.length <= 8;
  if (kind === 'shadow') return value.layers.length <= LAYER_LIMIT;
  if (kind === 'background' || kind === 'border') return SURFACE_PRESETS[kind].some(([, v]) => v.mode === value.mode);
  return true;
}

function theme({ theme, mode }) {
  return MODES.includes(mode) && matches(theme, THEMES[0]) && THEMES.some((t) => t.name === theme.name)
    && Object.hasOwn(FONTS, theme.font) && MODES.every((key) => Object.entries(theme[key])
      .every(([role, fill]) => Object.hasOwn(ROLES, role) && hex(fill)));
}

export { component as validComponent, theme as validTheme };

function component(value) {
  const { design, state } = value;
  const preset = PRESETS.find((item) => item.id === design?.id);
  if (!preset || !STATES.includes(state) || design.type !== preset.type || design.variant !== preset.variant
    || !matches(design, preset) || !object(design.overrides) || design.tokens || design.mode) return false;
  if ((value.theme || value.mode) && !theme(value)) return false;
  const effects = ['motion', ...Object.keys(SURFACES)];
  const valid = (fields) => object(fields) && Object.entries(fields).every(([key, v]) => {
    if (key === 'matchText') return typeof v === 'boolean';
    if (key.endsWith('Effect')) {
      const kind = key.slice(0, -6);
      return effects.includes(kind) && (v === null || tool(kind, v));
    }
    return Object.hasOwn(preset.base, key) && matches(v, preset.base[key]);
  });
  return valid(design.base) && Object.entries(design.overrides).every(([key, v]) => STATES.includes(key) && valid(v));
}

export function validItem(item) {
  if (!object(item) || item.version !== 1 || !Number.isSafeInteger(item.revision) || !Number.isFinite(item.updated)
    || Math.abs(item.updated) > 8.64e15 || typeof item.favourite !== 'boolean'
    || !text(item.id) || !/^[\da-f-]{36}$/i.test(item.id) || !text(item.name) || !item.name.trim() || !text(item.collection)
    || !text(item.kind) || !Object.hasOwn(KINDS, item.kind) || !object(item.value)) return false;
  if (item.kind === 'tokens') return !item.value.design && theme(item.value);
  if (item.kind === 'component') return component(item.value);
  return tool(item.kind, item.value);
}
