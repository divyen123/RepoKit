import { ICONS, MOTIONS, PRESETS } from '../components/catalog.js';
import { componentName, designFor } from '../components/design.js';
import { validComponent, validTheme } from '../library/validate.js';
import { MAX_FILE_BYTES } from '../../ignoreRules.js';

export const sizes = ['compact', 'regular', 'roomy'];
export const appearances = ['original', 'outline', 'flat', 'raised'];
export const systemName = (design) => componentName(design).replace(/View$/, '');
export const textProps = (design) => ['label', 'detail', 'action', 'fieldName'].filter((k) => design.base[k] != null);
export const propName = (key) => key === 'fieldName' ? 'name' : key;
export const validName = (name) => typeof name === 'string' && /^[a-z][a-z0-9-]{0,55}$/.test(name);

const choices = {
  motion: MOTIONS, icon: ['None', ...Object.keys(ICONS)], art: ['Peaks', 'Orbit', 'Bloom'],
  inputType: ['text', 'search', 'email', 'password', 'tel', 'url'], side: ['Top', 'Bottom', 'Left', 'Right'],
};
const ranges = { size: [14, 20], ratio: [1.12, 1.4], space: [2, 7], radius: [0, 24], depth: [0, 18], duration: [100, 600] };

export function createSystem(theme, mode, drafts) {
  return {
    version: 1, name: 'my-design-system', theme, mode,
    entries: PRESETS.map((preset) => ({
      design: drafts[preset.id] || designFor(preset), included: true,
      state: 'default', size: 'regular', appearance: 'original', variants: [], hidden: [],
    })),
  };
}

function safe(value, depth = 0) {
  if (depth > 22) return false;
  if (value && typeof value === 'object') return Object.entries(value).every(([k, v]) =>
    !['__proto__', 'constructor', 'prototype'].includes(k) && safe(v, depth + 1));
  return typeof value !== 'number' || (Number.isFinite(value) && Math.abs(value) < 1e7);
}

function validEntry(entry) {
  const { design, state, size, appearance, variants, hidden, included } = entry;
  const preset = PRESETS.find((p) => p.id === design?.id);
  return preset && design.name === preset.name && typeof included === 'boolean' && validComponent({ design, state })
    && [design.base, ...Object.values(design.overrides)].every((fields) => Object.entries(choices)
      .every(([key, allowed]) => !Object.hasOwn(fields, key) || allowed.includes(fields[key])))
    && (design.manual === undefined || (Object.getPrototypeOf(design.manual) === Object.prototype &&
      Object.entries(design.manual).every(([key, value]) => Object.hasOwn(design.base, key) && value === true)))
    && sizes.includes(size) && appearances.includes(appearance)
    && Array.isArray(hidden) && new Set(hidden).size === hidden.length && hidden.every((key) => textProps(design).includes(key))
    && Array.isArray(variants) && variants.length <= 20 && new Set(variants.map((item) => item.name)).size === variants.length
    && variants.every((v) => validName(v.name) && v.name !== 'default' && sizes.includes(v.size) && appearances.includes(v.appearance));
}

export function importSystem(text) {
  const fail = 'Choose a valid RepoKit design-system.json export.';
  try {
    if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) return { error: 'Design system exceeds 500 KB.' };
    const { version, name, theme, mode, entries } = JSON.parse(text);
    if (version !== 1 || !validName(name) || !safe({ theme, entries }) || !validTheme({ theme, mode }) ||
      !Object.entries(ranges).every(([key, [min, max]]) => theme[key] >= min && theme[key] <= max) ||
      !Array.isArray(entries) || !entries.length || entries.length > PRESETS.length || !entries.some((e) => e.included) ||
      new Set(entries.map((e) => e.design.id)).size !== entries.length || !entries.every(validEntry)) return { error: fail };
    return { system: { version, name, theme, mode, entries } };
  } catch { return { error: fail }; }
}

export function systemJSON(system) {
  const text = JSON.stringify({ ...system, entries: system.entries.filter((entry) => entry.included) });
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw new Error('Select fewer components to keep the editable file under 500 KB.');
  const { error } = importSystem(text);
  if (error) throw new Error('Check the package name, selected components and variant names.');
  return text;
}

// The preview and generated wrappers use the same overrides. The regular appearance retains manual state styling.
export function variantStyles(scope, tokens) {
  const start = '.' + scope;
  const rule = (attribute, value, style) => start + '[data-' + attribute + '="' + value + '"] > [data-state] { ' + style + ' }';
  const ref = (key, fallback) => 'var(--' + tokens.prefix + '-' + key + ', ' + fallback + ')';
  const size = (pad, font) => '--pad: ' + ref('space-' + pad, tokens.common.space[pad]) + ' !important; --size: ' + ref('text-' + font, tokens.common.text[font]) + ' !important;';
  return [
    start + ' { display: contents; }',
    rule('size', 'compact', size('sm', 'sm')),
    rule('size', 'roomy', size('xl', 'lg')),
    rule('appearance', 'outline', '--border: 2px !important; --line: var(--accent) !important; --shadow: none !important;'),
    rule('appearance', 'flat', '--border: 0px !important; --shadow: none !important; --radius: 0px !important;'),
    rule('appearance', 'raised', '--shadow: 0 8px 18px -5px color-mix(in srgb, var(--accent) 40%, transparent) !important;'),
  ].join('\n');
}
