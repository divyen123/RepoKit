function progress(v, b) {
  const track = 'color-mix(in srgb, var(--accent) 16%, transparent)';
  if (v === 'ring') return `& { justify-items: center; }
& .amount, & .track { grid-area: 1 / 1; }
& .amount { font-size: 1.4em; }
& .track { width: 116px; aspect-ratio: 1; border-radius: 50%; background: conic-gradient(var(--accent) ${b.value}%, ${track} 0); mask: radial-gradient(closest-side, transparent calc(100% - ${b.thickness}px), black 0); }`;
  return `& { width: 330px; grid-template-columns: 1fr auto; }
& .amount { font-variant-numeric: tabular-nums; color: var(--accent); }
& .track { grid-column: 1 / -1; height: ${b.thickness}px; background: ${track}; border-radius: 50px; overflow: hidden; }
& .fill { display: block; height: 100%; width: ${b.value}%; background: var(--accent); }
${({
    stripes: '& .fill { background-image: repeating-linear-gradient(120deg, #fff5 0 6px, transparent 6px 12px); }',
    segments: '& .track { border-radius: 3px; mask: repeating-linear-gradient(90deg, black 0 calc(10% - 4px), transparent calc(10% - 4px) 10%); }',
    meter: '& .track { border-radius: 4px; }\n& .fill { background: linear-gradient(90deg, #27b599, #e7bc55, var(--accent)); }',
  })[v] || ''}`;
}

export function indicator(v, b, name) {
  if (b.value != null) return progress(v, b);
  const spin = `animation: ${name}-spin var(--duration) linear infinite;`;
  const dance = `animation: ${name}-dance var(--duration) ease-in-out infinite alternate;`;
  return `& { justify-items: center; gap: 14px; min-width: 132px; }
& .animation { display: flex; gap: 5px; align-items: center; }
& i { display: block; background: var(--accent); }
${({
    spinner: `& i { width: 36px; height: 36px; background: transparent; border: 4px solid var(--accent); border-right-color: transparent; border-radius: 50%; ${spin} }`,
    dots: `& i { width: 11px; height: 11px; border-radius: 50%; ${dance} }
@keyframes ${name}-dance { to { translate: 0 -8px; opacity: .35; } }`,
    bars: `& i { width: 6px; height: 36px; border-radius: 10px; ${dance} }
@keyframes ${name}-dance { to { scale: 1 .25; } }`,
    shimmer: `& .animation { display: grid; grid-template-columns: auto 1fr; gap: 8px; }
& i { height: 12px; width: 120px; border-radius: 6px; opacity: .2; ${dance} }
& i:first-child { grid-row: 1 / 3; width: 40px; height: 40px; border-radius: 50%; }
& i:last-child { width: 82px; }
@keyframes ${name}-dance { to { opacity: .55; } }`,
    orbit: `& .animation { display: grid; place-items: center; width: 44px; height: 44px; border: 1px solid var(--accent); border-radius: 50%; ${spin} }
& i { width: 14px; height: 14px; border-radius: 50%; }
& i:last-child { position: absolute; left: -5px; width: 9px; height: 9px; }`,
  })[v]}
& i:nth-child(2n) { animation-delay: calc(-.4 * var(--duration)); }
& i:nth-child(3n) { animation-delay: calc(-.8 * var(--duration)); }`;
}
