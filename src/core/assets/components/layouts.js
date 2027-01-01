import { indicator } from './indicators.js';

const wide = '& { width: 330px; }';
const cta = `& .cta { display: inline-flex; gap: 8px; align-items: center; justify-content: center; padding: .7em 1em; background: var(--accent); color: var(--cta-ink); border-radius: calc(var(--radius) * .7); }
& .cta:not(:disabled):hover { filter: brightness(1.12); }
& .cta:not(:disabled):active { transform: scale(.96); }`;
const tile = '& .tile { display: grid; place-items: center; width: 2.7em; height: 2.7em; color: var(--accent); border-radius: 28%; background: color-mix(in srgb, var(--accent) 13%, transparent); }';
const art = {
  Peaks: 'linear-gradient(147deg, transparent 60%, #133a53 60%), linear-gradient(34deg, #31587a 40%, transparent 40%), radial-gradient(circle at 68% 36%, #fff0b2 0 10%, transparent 10.5%), linear-gradient(#f9aa9d, #fce8c6)',
  Orbit: 'radial-gradient(circle at 62% 42%, #fff4dc 0 17%, transparent 18%), radial-gradient(circle at 24% 80%, #2db6b0 0 39%, transparent 40%), linear-gradient(135deg, #ffbd9f, #674ac3)',
  Bloom: 'radial-gradient(ellipse at 20% 65%, #ffc28e, transparent 45%), radial-gradient(ellipse at 60% 30%, #ee568b, transparent 55%), linear-gradient(145deg, #db98fe, #5131cc 75%)',
};

function card(v, b) {
  return `${wide}
${cta}
& .caption { font-size: 1.35em; letter-spacing: -.03em; }
& .cta { margin-top: 6px; }
${b.art ? `& .art { height: 116px; background: ${art[b.art]}; border-radius: calc(var(--radius) * .65); }` : ''}
${({
    cover: '& .cta { justify-self: start; }',
    profile: '& { text-align: center; justify-items: center; }\n& .art { width: 78px; height: 78px; border-radius: 50%; }',
    metric: '& .chart { width: 100%; color: var(--accent); }\n& .caption { font-size: 2.25em; }',
    feature: tile + '\n& .cta { color: var(--accent); padding: 0; background: transparent; justify-self: start; }',
    poster: '& { grid-template-columns: 1fr auto; }\n& .art { grid-column: 1 / -1; }\n& .cta { grid-area: 2 / 2 / 4; }',
  })[v]}`;
}

const layouts = {
  button: (v) => `& { justify-content: center; padding-inline: calc(var(--pad) * 1.6); cursor: pointer; line-height: 1.35; letter-spacing: -.015em; }
& .trailing { display: inline-flex; align-items: center; }
${({
    gradient: '& .trailing { transition: translate var(--duration); }\n&:enabled:hover .trailing, &[data-state="hover"] .trailing { translate: 3px; }',
    split: '& .trailing { border-left: 1px solid currentColor; padding-left: .8em; margin-left: .3em; }',
    raised: '& { border-bottom-width: calc(var(--border) + 4px); }',
    outline: '& .glyph { color: var(--accent); }',
    pill: '& .glyph { fill: currentColor; }',
  })[v]}`,
  card,
  input: (v) => `${wide}
& { gap: 5px; cursor: text; }
& .field-wrap { display: flex; gap: .65em; align-items: center; position: relative; min-width: 0; }
& .field { width: 100%; min-width: 0; padding-block: .12em; font-weight: 400; outline: none; }
& .field::placeholder { color: currentColor; opacity: .56; }
& .glyph { color: var(--accent); }
& .caption { font-size: .85em; }
&:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
${({
    outlined: '',
    search: '& .caption { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); }',
    floating: '& .field { padding-top: 1.1em; }\n& .field::placeholder { opacity: 0; }\n& .field:focus::placeholder { opacity: .55; }\n& .caption { position: absolute; top: 0; color: var(--accent); transition: transform var(--duration); transform-origin: left; }\n& .field:placeholder-shown:not(:focus) + .caption { transform: translateY(.68em) scale(1.17); }',
    underline: '& { border-width: 0 0 calc(var(--border) + 1px); border-color: var(--accent); }',
    prefix: '& .prefix { border-right: 1px solid var(--line); padding-right: .6em; color: var(--accent); }',
  })[v]}`,
  toggle: (v) => `& { display: inline-flex; cursor: pointer; }
& .choice { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; }
& .track { position: relative; flex: none; width: ${v === 'words' ? 66 : 46}px; height: 26px; background: #798399; border-radius: ${v === 'square' ? '5px' : '20px'}; transition: background var(--duration); }
& .knob { display: grid; place-items: center; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: ${v === 'square' ? '3px' : '50%'}; color: #192136; background: white; box-shadow: 0 1px 4px #0003; transition: translate var(--duration); }
& .knob .glyph { width: 14px; height: 14px; }
& .choice:checked + .track { background: var(--accent); }
& .choice:checked + .track .knob { translate: ${v === 'words' ? 40 : 20}px; }
& .choice:focus-visible + .track { outline: 2px solid var(--accent); outline-offset: 3px; }
${v === 'thin' ? '& .track { height: 12px; }\n& .knob { top: -4px; }' : ''}
${v === 'words' ? '& .mark::before { content: "OFF"; color: white; font-size: 11px; position: absolute; left: 30px; top: 5px; }\n& .choice:checked + .track .mark::before { content: "ON"; left: 10px; }' : ''}`,
  badge: (v) => `& { padding-inline: calc(var(--pad) * 1.6); justify-content: center; gap: .5em; }
${({
    status: '& .dot { width: .6em; height: .6em; background: var(--accent); border-radius: 50%; box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 13%, transparent); }',
    tag: '& .glyph { fill: var(--accent); }',
    solid: '& { text-transform: uppercase; letter-spacing: .09em; }',
    count: '& .count { border-radius: 1em; color: var(--cta-ink); background: var(--accent); padding: .05em .5em; font-size: .9em; }',
    outline: '& .glyph { border: 1px solid; border-radius: 50%; }',
  })[v]}`,

  tooltip: (v, b) => {
    const horizontal = b.side === 'Left' || b.side === 'Right';
    const side = { Top: 'bottom: calc(100% + 10px);', Bottom: 'top: calc(100% + 10px);', Left: 'right: calc(100% + 10px);', Right: 'left: calc(100% + 10px);' }[b.side];
    const arrow = { Top: 'top: 100%; left: 50%;', Bottom: 'top: 0; left: 50%;', Left: 'top: 50%; left: 100%;', Right: 'top: 50%; left: 0;' }[b.side];
    return `& { display: inline-grid; justify-items: center; z-index: 1; padding: 0; background: transparent; border: 0; box-shadow: none; }
& .trigger { display: flex; gap: 6px; align-items: center; padding: .6em .9em; background: #fff; color: #1a2340; border-radius: 8px; border: 1px solid #c7cfe1; }
& .bubble { position: absolute; ${side} display: flex; align-items: center; gap: .6em; width: max-content; max-width: ${horizontal ? 'min(110px, 28vw)' : 'min(230px, 76vw)'}; padding: var(--pad); border-radius: var(--radius); background: var(--bg); color: var(--ink); box-shadow: var(--shadow); border: var(--border) solid var(--line); opacity: 0; visibility: hidden; transition: opacity var(--duration); }
& .bubble::before { content: ""; position: absolute; ${arrow} width: 9px; height: 9px; background: var(--bg); transform: translate(-50%, -50%) rotate(45deg); }
&:not([data-silent]):is(:hover,:focus-within,[data-state]:not([data-state="default"])) .bubble { visibility: visible; opacity: 1; }
${horizontal ? `@media (max-width: 540px) {
  & .bubble { inset: auto auto calc(100% + 10px); max-width: min(230px, 76vw); }
  & .bubble::before { top: 100%; left: 50%; }
}` : ''}
${v === 'key' ? '& kbd { padding: .1em .4em; border-radius: 4px; border: 1px solid var(--line); }' : ''}
${v === 'rich' ? '& .bubble { border-top: 4px solid var(--accent); }' : ''}`;
  },
  tabs: (v) => `& { width: 360px; gap: 12px; }
& .tab-list { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
& .tab { flex: auto; padding: .5em .7em; border-radius: calc(var(--radius) * .55); font-size: .93em; }
& .tab[aria-selected="true"] { background: var(--accent); color: var(--cta-ink); }
& .panel { padding: .6em 0; font-size: .94em; font-weight: 400; }
${({
    segment: '& .tab-list { background: #64748b1a; padding: 4px; border-radius: 10px; }',
    underline: '& .tab-list { border-bottom: 1px solid var(--line); }\n& .tab[aria-selected="true"] { box-shadow: inset 0 -2px var(--accent); color: var(--accent); background: transparent; }',
    pills: '& .tab { border: 1px solid var(--line); border-radius: 40px; }',
    boxed: '& .tab-list { border: 1px solid var(--line); padding: 3px; border-radius: 7px; }\n& .tab { border-radius: 4px; }',
    rail: '& { grid-template-columns: auto 1fr; }\n& .caption { grid-column: 1 / -1; }\n& .tab-list { flex-direction: column; }',
  })[v]}`,
  accordion: (v) => `& { display: block; width: 360px; }
& .summary { display: flex; align-items: center; gap: 10px; list-style: none; }
& .summary::-webkit-details-marker { display: none; }
& .summary .glyph, & .number { color: var(--accent); }
& .summary .glyph:last-child { margin-left: auto; transition: rotate var(--duration); }
&[open] .glyph:last-child { rotate: ${v === 'plus' ? 45 : 180}deg; }
& .detail { margin-top: 12px; line-height: 1.6; }
${v === 'line' ? '& { border-width: 0 0 var(--border); }' : ''}
${v === 'help' ? '& .detail { border-left: 2px solid var(--accent); padding-left: 10px; }' : ''}`,
  pricing: (v) => `${wide}
${cta}
& { gap: 16px; }
& .plan, & .price, & li { display: flex; align-items: center; gap: 8px; }
& .plan { font-size: 1.2em; }
& .ribbon { margin-left: auto; color: var(--cta-ink); background: var(--accent); font-size: .7em; padding: 4px 8px; border-radius: 20px; }
& .price strong { font-size: 2.35em; letter-spacing: -.04em; }
& .features { display: grid; padding: 0; margin: 0; list-style: none; gap: 8px; font-size: .95em; font-weight: 400; }
& .glyph { color: var(--accent); }
${v === 'pass' ? '& .price { border-bottom: 2px dashed var(--line); padding-bottom: 12px; }' : ''}
${v === 'compact' ? '& { gap: 10px; }\n& .features { font-size: .85em; gap: 4px; }' : ''}`,
  toast: (v, b, name) => `${tile}
${cta}
& { display: flex; width: 390px; gap: 12px; overflow: hidden; }
& .tile { flex: none; }
& .message { flex: 1; min-width: 0; }
& .dismiss { padding: 4px; display: inline-flex; flex: none; }
& .timer { position: absolute; inset: auto 0 0; height: 3px; background: var(--accent); transform-origin: left; animation: ${name}-timer ${b.seconds}s linear forwards; }
&[aria-disabled="true"] .timer { display: none; }
@keyframes ${name}-timer { to { scale: 0 1; } }
${v === 'banner' ? '& { border-left: 5px solid var(--accent); }' : ''}
${v === 'warning' ? '& .tile { border: 1px solid var(--accent); }' : ''}`,
};

export function layout(type, variant, base, name) {
  return (layouts[type] || indicator)(variant, base, name);
}
