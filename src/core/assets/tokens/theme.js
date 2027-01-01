import { colorText, contrast } from '../../page/contrast.js';

export const MODES = ['light', 'dark'];
export const FONTS = {
  Sans: 'system-ui, sans-serif',
  Serif: 'Georgia, serif',
  Mono: 'ui-monospace, monospace',
  Rounded: 'ui-rounded, system-ui, sans-serif',
};
export const ROLES = {
  primary: 'Primary', 'on-primary': 'On primary', page: 'Page', surface: 'Surface',
  text: 'Text', muted: 'Muted', border: 'Border', success: 'Success', error: 'Error',
};
export const THEMES = [
  ['Iris', '#6446df', 'Sans', 16, 1.2, 4, 12, 12, 200],
  ['Harbour', '#006dad', 'Sans', 15, 1.25, 4, 6, 8, 150],
  ['Grove', '#087a60', 'Rounded', 16, 1.22, 5, 18, 10, 250],
  ['Clay', '#ae4230', 'Serif', 17, 1.25, 5, 4, 6, 300],
  ['Graphite', '#374358', 'Mono', 14, 1.16, 3, 2, 0, 100],
].map(([name, brand, font, size, ratio, space, radius, depth, duration]) => ({
  name, brand, font, size, ratio, space, radius, depth, duration, prefix: 'kit', light: {}, dark: {},
}));

export function tokenPrefix(value) {
  const name = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '').slice(0, 28).replace(/-+$/, '') || 'kit';
  // Avoid aliases that point back at themselves in Tailwind's namespaces.
  return ['color', 'font', 'text', 'radius', 'shadow'].includes(name) ? 'kit-' + name : name;
}

const rgb = (hex) => hex.slice(1).match(/../g).map((channel) => Number.parseInt(channel, 16));
export const ratioOf = (a, b) => contrast(rgb(a), rgb(b));
const mix = (a, b, amount) => {
  const end = rgb(b);
  return colorText(rgb(a).map((n, i) => n + amount * (end[i] - n)));
};
const ink = (fill) => ratioOf(fill, '#ffffff') > ratioOf(fill, '#000000') ? '#ffffff' : '#000000';
const light = (hex, amount) => mix(hex, '#ffffff', amount);
const dark = (hex, amount) => mix(hex, '#000000', amount);

// Leave the seed exact at 500. Semantic colours can be adjusted independently for either theme.
export function palette(seed) {
  return {
    50: light(seed, 0.95), 100: light(seed, 0.89), 200: light(seed, 0.75), 300: light(seed, 0.56),
    400: light(seed, 0.29), 500: seed, 600: dark(seed, 0.15), 700: dark(seed, 0.3),
    800: dark(seed, 0.47), 900: dark(seed, 0.62), 950: dark(seed, 0.79),
  };
}

export function colours(theme, mode) {
  const seed = theme.brand, night = mode === 'dark';
  const roles = night ? {
    primary: light(seed, 0.52), page: mix('#101219', seed, 0.045), surface: mix('#1c1f28', seed, 0.065),
    text: '#f5f6fb', muted: '#b1b6c7', border: mix('#383e4b', seed, 0.08), success: '#51dba3', error: '#ff8e9d',
  } : {
    primary: seed, page: light(seed, 0.956), surface: '#ffffff', text: mix('#151827', seed, 0.09),
    muted: '#565e73', border: mix('#e1e5ec', seed, 0.06), success: '#067653', error: '#c6294b',
  };
  const values = { ...roles, ...theme[mode] };
  const onPrimary = values['on-primary'] || ink(values.primary);
  return {
    ...values, 'on-primary': onPrimary,
    'primary-end': onPrimary === '#000000' ? light(values.primary, 0.24) : dark(values.primary, 0.22),
    'on-error': ink(values.error), 'on-success': ink(values.success),
  };
}

export const SCALE = ['xs', 'sm', 'md', 'lg', 'xl'];
const scale = (factors, value) => Object.fromEntries(SCALE.map((step, i) => [step, value(factors[i])]));
const px = (n) => Math.round(n) + 'px';

export function elevation(depth, mode) {
  if (!depth) return 'none';
  const alpha = mode === 'light' ? 0.15 : 0.46;
  return `0 ${px(depth / 2)} ${px(depth * 1.5)} ${px(-depth / 3)} rgb(9 14 34 / ${alpha})`;
}

export function generateTokens(theme) {
  const { font, size, ratio, space, radius, depth, duration } = theme;
  const common = {
    brand: palette(theme.brand),
    font: { body: FONTS[font] },
    text: scale([-2, -1, 0, 1, 2], (step) => px(Math.max(10, size * ratio ** step))),
    space: scale([1, 2, 3, 5, 8], (n) => px(space * n)),
    radius: scale([0.25, 0.5, 1, 1.5, 2], (n) => px(radius * n)),
    duration: scale([0.5, 0.75, 1, 1.5, 2.5], (n) => Math.round(duration * n) + 'ms'),
  };
  const depths = scale([0.25, 0.5, 1, 1.5, 2], (n) => Math.round(depth * n));
  const modes = Object.fromEntries(MODES.map((mode) => [mode, {
    color: colours(theme, mode),
    shadow: Object.fromEntries(SCALE.map((step) => [step, elevation(depths[step], mode)])),
  }]));
  return { prefix: tokenPrefix(theme.prefix), common, ...modes, depths };
}

// Keep token references identical in CSS, component bindings and the token inspector.
export function flatten(groups) {
  return Object.fromEntries(Object.entries(groups).flatMap(([group, tokens]) =>
    Object.entries(tokens).map(([name, value]) => [group + '-' + name, value])));
}
