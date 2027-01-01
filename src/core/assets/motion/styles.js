import { lanes } from './timeline.js';

const triggers = {
  enter: '',
  hover: ':is(:hover, :focus-visible, [data-state="hover"]):not([aria-disabled="true"])',
  click: '[data-play]:not([aria-disabled="true"])',
  pointer: '[data-pull]:not([aria-disabled="true"])',
  scroll: '[data-in-view]',
  exit: '[data-exiting="true"]',
};

function frameCss(frame, pointer, turnProperty, fade) {
  const { x, y, scale, rotate, turn, opacity } = frame;
  const position = pointer ? `calc(var(--pull-x, 1) * ${x}px) calc(var(--pull-y, 1) * ${y}px)` : `${x}px ${y}px`;
  const depth = turnProperty ? ` ${turnProperty}: ${turn}deg; transform: perspective(850px) rotateY(${turn}deg) var(--transform, scale(1));` : '';
  const alpha = fade ? ` opacity: calc(var(--opacity, 1) * ${opacity / 100});` : '';
  return `  ${frame.at}% { translate: ${position}; scale: ${scale / 100}; rotate: ${rotate}deg;${alpha}${depth} }`;
}

export function motionCss(motion, target, name, { preview = false, component = false, back = 'data-back' } = {}) {
  const { trigger, frames, duration, delay, loop, repeat, stagger, points } = motion;
  const angle = frames.some((f) => f.turn !== 0) ? `--${name}-angle` : null;
  const fade = frames.some((f) => f.opacity !== 100);
  const keyframes = frames.map((frame) => frameCss(frame, trigger === 'pointer', angle, fade)).join('\n');
  const selector = target + (preview ? '[data-seeking]' : triggers[trigger]);
  const count = loop ? 'infinite' : repeat + 1;
  const timing = `${duration}ms cubic-bezier(${points.join(', ')})`;
  const rules = [];
  if (motion.kind === 'flip' && angle) {
    // Opacity and backdrop filters flatten preserve-3d. Switch the visible face at the edge instead.
    rules.push(`@property ${angle} {
  syntax: "<angle>";
  initial-value: 0deg;
  inherits: true;
}
${target}::before {
  content: attr(${back});
  position: absolute;
  z-index: 2;
  inset: 0;
  display: grid;
  place-items: center;
  padding: .25em;
  text-align: center;
  overflow: hidden;
  overflow-wrap: anywhere;
  pointer-events: none;
  background: #202449;
  color: white;
  border-radius: inherit;
  opacity: 0;
  opacity: clamp(0, -100 * cos(var(${angle}, 0deg)), 1);
  transform: rotateY(180deg);
}`);
  }
  const rows = lanes(motion);
  for (let i = 0; i < rows; i++) {
    const lane = rows === 1 ? '' : i === rows - 1 ? ' > :nth-child(n+3)' : ` > :nth-child(${i + 1})`;
    const start = `${delay + i * stagger}ms`;
    const offset = preview ? `calc(${start} - var(--seek, 0ms))` : start;
    // Keep existing state animations and transform-based hover styles intact.
    const base = component && rows === 1 ? 'var(--motion, none), ' : '';
    const animation = `${base}${name} ${timing} ${offset} ${count} both${preview ? ' paused' : ''}`;
    rules.push(`${selector}${lane} { animation: ${animation}; }`);
  }
  const body = rules.join('\n');
  const guarded = preview ? body : `@media (prefers-reduced-motion: no-preference) {\n${body.split('\n').map((s) => '  ' + s).join('\n')}\n}`;
  return `@keyframes ${name} {\n${keyframes}\n}\n${guarded}`;
}
