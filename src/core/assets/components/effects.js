import { STATES } from './catalog.js';
import { scopeFor, settings, stateLabels } from './design.js';
import { layout } from './layouts.js';
import { borderGlow, glassFilter, shadowCss, surfaceFill, surfaceInk } from '../surfaces.js';
import { borderRules } from '../surfaceCode.js';
import { motionCss } from '../motion/styles.js';
import { linkedValues, reference } from '../tokens/bindings.js';

const pseudo = {
  hover: ':hover:not(:focus-within,:active)',
  focus: ':focus-within:not(:active)',
  active: ':active',
};
const frames = {
  Pulse: '50% { filter: brightness(1.18); }',
  Shake: '25%, 75% { translate: -3px 0; } 50% { translate: 3px 0; }',
  Float: '50% { translate: 0 -6px; }',
};

function variables(b, name, linked) {
  const [r, g, blue] = b.accent.slice(1).match(/../g).map((hex) => Number.parseInt(hex, 16));
  const shadow = b.shadow ? `0 ${Math.ceil(b.shadow / 2)}px ${b.shadow * 1.5}px -${Math.ceil(b.shadow / 3)}px color-mix(in srgb, ${b.accent} 34%, transparent)` : 'none';
  const glow = b.motion === 'Glow' && '0 0 0 4px color-mix(in srgb, var(--accent) 24%, transparent)';
  const custom = b.shadowEffect && shadowCss(b.shadowEffect);
  const outline = borderGlow(b.borderEffect);
  // A zero-depth token resolves to "none", which cannot be combined with a glow.
  const depth = outline && !b.shadow ? '' : linked.shadow || (shadow !== 'none' && shadow);
  const shadows = [glow, outline, custom || (!glow && depth)];
  const start = linked.background || b.background;
  const fill = b.gradient ? `linear-gradient(${b.angle}deg, ${start}, ${linked.end || b.end})` : start;
  const overlay = b.glassEffect || b.backgroundEffect;
  return {
    'cta-ink': linked.cta || ((r * 299 + g * 587 + blue * 114) / 1000 > 145 ? '#101525' : '#ffffff'),
    bg: overlay ? surfaceFill(b.backgroundEffect, b.glassEffect) : fill,
    ink: overlay ? surfaceInk(b) : linked.foreground || b.foreground,
    accent: linked.accent || b.accent, line: linked.border || b.border, border: b.borderWidth + 'px',
    radius: linked.radius || b.radius + 'px', pad: linked.padding || b.padding + 'px',
    size: linked.fontSize || b.fontSize + 'px', weight: b.weight,
    duration: linked.duration || b.duration + 'ms', opacity: b.opacity / 100,
    shadow: shadows.filter(Boolean).join(', ') || 'none',
    transform: `translateY(${b.motion === 'Lift' ? -3 : 0}px) scale(${b.scale / 100 * (b.motion === 'Press' ? 0.95 : 1)})`,
    motion: frames[b.motion] ? `${name}-${b.motion} max(300ms, var(--duration)) ease-in-out ${b.motion === 'Shake' ? '1' : 'infinite'}` : 'none',
  };
}

// Share a rule across states that inherit an effect. An explicit null opts a state out.
function surfaceRules(design, name, key) {
  const groups = new Map();
  for (const state of STATES) {
    const effect = settings(design, state)[key];
    if (!effect) continue;
    if (!groups.has(effect)) groups.set(effect, []);
    groups.get(effect).push(state);
  }
  const tip = design.type === 'tooltip';
  return [...groups].map(([effect, states], i) => {
    const matches = states.flatMap((state) => {
      if (state === 'default') return ['[data-state="default"]:not(:hover,:focus-within,:active)'];
      const explicit = `[data-state="${state}"]`;
      return pseudo[state] ? [explicit, `[data-state="default"]${pseudo[state]}`] : [explicit];
    });
    const when = states.length === STATES.length ? '' : `:is(${matches.join(', ')})`;
    if (key === 'motionEffect') return motionCss(effect, '&' + when, `${name}-sequence-${i}`, { component: true, back: 'data-back-' + states[0] });
    const target = '&' + when + (tip ? ' .bubble' : '');
    if (key === 'glassEffect') {
      const filter = glassFilter(effect);
      return `${target} { -webkit-backdrop-filter: ${filter}; backdrop-filter: ${filter}; }`;
    }
    return borderRules(target, effect, `${name}-${i}`, { positioned: true, component: true });
  }).join('\n');
}

function stateRules(design, name) {
  const base = variables(design.base, name, linkedValues(design, 'default', design.base)), labels = stateLabels(design);
  const animations = new Set();
  const rules = STATES.map((state) => {
    const b = settings(design, state), values = variables(b, name, linkedValues(design, state, b));
    if (frames[b.motion]) animations.add(b.motion);
    const selector = state === 'default' ? '&' : `&[data-state="${state}"]` +
      (pseudo[state] ? `,\n&[data-state="default"]${pseudo[state]}` : '');
    const props = Object.entries(values).filter(([key, v]) => state === 'default' || v !== base[key])
      .map(([key, value]) => `  --${key}: ${value};`);
    if (labels.includes(state)) props.push('  --show-default: none;', `  --show-${state}: inline;`);
    if (state === 'loading') props.push('  --spinner: inline-block;');
    return props.length ? `${selector} {\n${props.join('\n')}\n}` : '';
  });
  if (labels.length) rules.push('& .default-label { display: var(--show-default, inline); }',
    ...labels.map((state) => `& .${state}-label { display: var(--show-${state}, none); }`));
  for (const motion of animations) rules.push(`@keyframes ${name}-${motion} { ${frames[motion]} }`);
  return rules.filter(Boolean).join('\n');
}

export function componentCss(design, name = scopeFor(design), tailwind = false, animate = true) {
  const { type, variant } = design;
  const chip = type === 'badge' || type === 'button', basis = chip ? 'inline-flex' : 'grid';
  return `${stateRules(design, name)}
&, & * { box-sizing: border-box; }
& {
  display: ${basis};
${tailwind ? '' : `  position: relative;
  max-width: 100%;
  min-width: 0;
  align-items: center;`}
  gap: 10px;
  margin: 0;
  padding: var(--pad);
  color: var(--ink);
  background: var(--bg);
  border: var(--border) solid var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  font: var(--weight) var(--size)/1.4 ${design.tokens ? reference(design.tokens, 'font-body', design.tokens.common.font.body) : 'system-ui, sans-serif'};
  text-align: left;
  overflow-wrap: anywhere;
  opacity: var(--opacity);
  transform: var(--transform);
  transition: transform var(--duration), box-shadow var(--duration), background-color var(--duration), color var(--duration), opacity var(--duration);
  animation: var(--motion);
}
& [hidden] { display: none !important; }
& button, & input { margin: 0; border: 0; background: transparent; padding: 0; font: inherit; color: inherit; }
& button, & summary { cursor: pointer; }
&:focus-visible, & :focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
&[aria-disabled="true"], &[aria-disabled="true"] * { cursor: not-allowed; }
& .glyph { width: 1.2em; height: 1.2em; flex: none; }
& .caption { min-width: 0; }
& .caption::before {
  content: ""; display: var(--spinner, none); width: .86em; height: .86em;
  margin-right: .45em; border: .12em solid currentColor; border-top-color: transparent;
  border-radius: 50%; animation: ${name}-spin .8s linear infinite;
}
@keyframes ${name}-spin { to { rotate: 360deg; } }
${design.base.detail != null ? '& .detail { display: block; font-size: .93em; font-weight: 400; opacity: .8; }' : ''}
${layout(type, variant, design.base, name)}
${surfaceRules(design, name, 'glassEffect')}
${surfaceRules(design, name, 'borderEffect')}
${animate ? surfaceRules(design, name, 'motionEffect') : ''}
@media (prefers-reduced-motion: reduce) {
  &, & *, & *::before, & *::after { animation: none !important; transition: none !important; }
}`.replaceAll('&', '.' + name).replace(/\n\n+/g, '\n');
}
