import { ICONS, STATES } from './catalog.js';
import { lines, settings, stateLabels, tabEntries } from './design.js';

// Only the definitions below create elements, attributes and events. Editor content is always a text node or a value.
const el = (tag, part, children = [], attrs = {}) => ({ tag, part, children: [children].flat().filter((item) => item != null), attrs });
const span = (part, children, attrs) => el('span', part, children, attrs);
const bind = (key) => ({ key });
const blocked = { disabled: bind('blocked') };
const fieldProps = { ...blocked, name: bind('name'), onChange: 'onChange' };
const press = { ...blocked, type: 'button', onClick: 'action' };
const decorative = { 'aria-hidden': 'true' };
const icon = (name) => ICONS[name] ? el('svg', 'glyph', el('path', '', [], { d: ICONS[name] }),
  { ...decorative, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }) : null;
const repeat = (n) => Array.from({ length: n }, () => el('i', '', [], decorative));
const detail = () => span('detail', bind('detail'));
const cta = (name) => el('button', 'cta', [bind('action'), icon(name)], press);

function caption(design) {
  return span('caption', [
    span('default-label', bind('label')),
    ...stateLabels(design).map((state) => span(`${state}-label`, design.overrides[state].label)),
  ]);
}

function card({ variant, base: b }, label) {
  const art = span('art', null, decorative);
  const action = cta(b.icon);
  if (variant === 'metric') return el('article', '', [
    detail(), label,
    el('svg', 'chart', el('path', '', [], { d: 'M0 58 24 56 53 29 69 36 95 20 125 50 149 42 177 21 195 32 224 8 251 17 274 3', stroke: 'currentColor', strokeWidth: 3, fill: 'none' }), { ...decorative, viewBox: '0 0 275 64' }),
    action,
  ]);
  return el('article', '', [
    b.art && art, variant === 'feature' ? span('tile', icon(b.icon)) : null,
    label, detail(), variant === 'feature' ? cta('Arrow') : action,
  ]);
}

function field({ variant, base: b }, label) {
  const input = el('input', 'field', [], { type: b.inputType, placeholder: bind('detail'), 'aria-invalid': bind('invalid'), ...fieldProps });
  const floating = variant === 'floating';
  return el('label', '', [
    floating ? null : label,
    span('field-wrap', [icon(b.icon), variant === 'prefix' ? span('prefix', bind('action')) : null, input, floating ? label : null]),
  ]);
}

function tabs({ base }, label) {
  const entries = tabEntries(base.items);
  return el('section', '', [
    label,
    el('div', 'tab-list', entries.map(({ name }, i) => el('button', 'tab', name, {
      role: 'tab', type: 'button', id: bind(`tab${i}`), 'aria-selected': bind(`selected${i}`), 'aria-controls': bind(`panel${i}`),
      tabIndex: bind(`index${i}`), onClick: `select${i}`, onKeyDown: 'navigate', ...blocked,
    })), { role: 'tablist', 'aria-label': bind('label') }),
    ...entries.map(({ body }, i) => el('div', 'panel', body, { role: 'tabpanel', id: bind(`panel${i}`), 'aria-labelledby': bind(`tab${i}`), tabIndex: 0, hidden: bind(`hidden${i}`) })),
  ]);
}

function pricing({ variant, base: b }, label) {
  const price = span('price', [el('strong', '', b.price), detail()]);
  const features = el('ul', 'features', lines(b.items).map((line) => el('li', '', [icon('Check'), line])));
  return el('article', '', [
    span('plan', [icon(b.icon), label, b.ribbon != null ? span('ribbon', b.ribbon) : null]), price,
    ...(variant === 'compact' ? [cta(), features] : [features, cta()]),
  ]);
}

const builders = {
  button: ({ base: b, variant }, label) => el('button', '', variant === 'gradient' || variant === 'split'
    ? [label, span('trailing', icon(b.icon))] : [icon(b.icon), label], press),
  card,
  input: field,
  toggle: ({ base: b, variant }, label) => el('label', '', [
    el('input', 'choice', [], { type: 'checkbox', role: 'switch', defaultChecked: b.checked, ...fieldProps }),
    span('track', [span('knob', icon(b.icon)), variant === 'words' ? span('mark') : null], decorative), label,
  ]),
  loader: ({ variant }, label) => el('div', '', [
    span('animation', repeat(({ spinner: 1, dots: 3, bars: 5, orbit: 2, shimmer: 3 })[variant]), decorative), label,
  ], { role: 'status' }),
  badge: ({ variant, base: b }, label) => span('', [
    variant === 'status' ? span('dot', null, decorative) : icon(b.icon), label, b.action != null ? span('count', bind('action')) : null,
  ]),
  tooltip: ({ base: b }, label) => el('div', '', [
    el('button', 'trigger', [icon(b.icon), label], { type: 'button', 'aria-describedby': bind('tipId'), onKeyDown: 'escape', onFocus: 'show', onPointerEnter: 'show', ...blocked }),
    span('bubble', [bind('detail'), b.action != null ? el('kbd', '', bind('action')) : null], { role: 'tooltip', id: bind('tipId') }),
  ]),
  progress: ({ base: b }, label) => el('div', '', [
    label, span('amount', `${b.value}%`), span('track', span('fill'), decorative),
  ], { role: 'progressbar', 'aria-label': bind('label'), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': b.value }),
  tabs,
  accordion: ({ variant, base: b }, label) => el('details', '', [
    el('summary', 'summary', [
      b.action != null ? span('number', bind('action')) : icon(b.icon), label, icon(variant === 'plus' ? 'Plus' : 'Chevron'),
    ]), detail(),
  ], { open: b.expanded }),
  pricing,
  toast: ({ base: b }, label) => el('div', '', [
    b.icon ? span('tile', icon(b.icon)) : null, span('message', [label, detail()]),
    b.action != null ? cta() : null,
    el('button', 'dismiss', icon('Close'), { type: 'button', 'aria-label': 'Dismiss', onClick: 'dismiss', ...blocked }),
    b.seconds > 0 ? span('timer', null, decorative) : null,
  ], { role: 'status' }),
};

export function structure(design) {
  const root = builders[design.type](design, caption(design));
  const seen = new Set();
  for (const state of STATES) {
    const motion = settings(design, state).motionEffect;
    if (motion?.kind === 'flip' && !seen.has(motion)) {
      root.attrs['data-back-' + state] = motion.back;
      seen.add(motion);
    }
  }
  root.attrs = {
    ...root.attrs, 'data-state': bind('state'), 'aria-busy': bind('busy'), 'aria-disabled': bind('blocked'),
    ...(design.type === 'accordion' && { inert: bind('blocked') }),
  };
  return root;
}
