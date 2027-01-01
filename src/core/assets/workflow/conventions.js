import { textOf } from '../../page/files.js';

// Only literal style values are eligible. Ignore computed declarations, scripts and any imports.
const labels = { brand: 'Brand colour', radius: 'Corner radius', space: 'Spacing unit', size: 'Base size', duration: 'Duration' };
const keys = {
  '--brand': 'brand', '--primary': 'brand', '--accent': 'brand', '--brand-color': 'brand',
  '--color-brand': 'brand', '--color-primary': 'brand', '--color-accent': 'brand', '--color-brand-500': 'brand',
  '--radius': 'radius', '--radius-md': 'radius', '--border-radius': 'radius', 'border-radius': 'radius',
  '--space': 'space', '--spacing': 'space', '--space-unit': 'space', '--spacing-unit': 'space',
  '--font-size-base': 'size', '--text-base': 'size', 'font-size': 'size',
  '--duration': 'duration', '--duration-md': 'duration', 'transition-duration': 'duration',
  'background-color': 'brand', background: 'brand',
};
const limits = { radius: [0, 24], space: [2, 7], size: [14, 20], duration: [100, 600] };

function literal(key, value) {
  if (key === 'brand') {
    if (/^#[0-9a-f]{6}$/.test(value)) return value;
    if (/^#[0-9a-f]{3}$/.test(value)) return '#' + [...value.slice(1)].map((c) => c + c).join('');
    return null;
  }
  const match = /^(\d*\.?\d+)(rem|px|ms|s)$/.exec(value);
  if (!match || (key === 'duration') !== match[2].endsWith('s')) return null;
  const n = Number(match[1]) * ({ rem: 16, px: 1, ms: 1, s: 1000 })[match[2]];
  const [min, max] = limits[key];
  return n >= min && n <= max && n % (key === 'duration' ? 50 : 1) === 0 ? n : null;
}

export function projectStyles(files) {
  const candidates = new Map();
  let remaining = 2_000_000;
  for (const path of Object.keys(files || {})) {
    if (!remaining) break;
    if (!/\.(?:css|scss|less)$/i.test(path) || /(?:\.min\.css$|(?:^|\/)(?:dist|build|node_modules|vendor)\/)/i.test(path)) continue;
    const raw = textOf(files, path);
    if (typeof raw !== 'string') continue;
    const css = raw.slice(0, remaining).replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '');
    remaining -= Math.min(raw.length, remaining);
    for (const [, prop, text] of css.matchAll(/(?:^|[;{])\s*([-\w]+)\s*:\s*([^;{}]+)(?=[;}])/g)) {
      if (!Object.hasOwn(keys, prop)) continue;
      const key = keys[prop], value = literal(key, text.trim().toLowerCase());
      if (value == null) continue;
      const priority = prop.startsWith('--') ? 2 : 1;
      if (key === 'brand' && priority === 1 && /^#(..)\1\1$/.test(value)) continue;
      const id = [key, priority, value].join(' ');
      const item = candidates.get(id) || { key, value, priority, label: labels[key], path, prop, count: 0 };
      item.count++;
      candidates.set(id, item);
    }
  }
  const ranked = [...candidates.values()].sort((a, b) => b.priority - a.priority || b.count - a.count);
  return Object.keys(labels).map((key) => ranked.find((item) => item.key === key)).filter(Boolean);
}
