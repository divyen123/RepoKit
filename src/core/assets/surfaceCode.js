import { borderGlow, glassFilter, shadowCss, surfaceFill, SURFACES } from './surfaces.js';

export function borderRules(target, b, name, { positioned = false, component = false } = {}) {
  const { mode, width, radius, angle, color, end, speed } = b;
  const animated = mode === 'animated', painted = mode === 'gradient' || animated;
  const edge = painted ? 'none' : `${width}px ${mode === 'dashed' ? 'dashed' : 'solid'} ${color}`;
  const rules = [
    painted && !positioned && 'position: relative;',
    `border: ${edge};`, `border-radius: ${radius}px;`,
    !component && borderGlow(b) && `box-shadow: ${borderGlow(b)};`,
  ].filter(Boolean);
  let css = `${target} {\n  ${rules.join('\n  ')}\n}`;
  if (!painted) return css;

  // A masked ring preserves transparency and doesn't replace the component's background.
  const turn = `${name}-turn`;
  const paint = animated
    ? `conic-gradient(from calc(${angle}deg + var(--${turn}, 0deg)), ${color}, ${end}, ${color} 55%, ${end} 85%, ${color})`
    : `linear-gradient(${angle}deg, ${color}, ${end})`;
  css += `
${target}::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: inherit;
  padding: ${width}px;
  background: ${paint};
  mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  mask-composite: exclude;
}`;
  if (animated) css += `
@property --${turn} {
  syntax: "<angle>";
  inherits: false;
  initial-value: 0deg;
}
@keyframes ${turn} { to { --${turn}: 360deg; } }
@media (prefers-reduced-motion: no-preference) {
  ${target}::after { animation: ${turn} ${speed}s linear infinite; }
}`;
  return css;
}

function declarations(kind, value) {
  if (kind === 'shadow') return { 'box-shadow': shadowCss(value) };
  if (kind === 'background') return { background: surfaceFill(value) };
  return { background: surfaceFill(null, value), '-webkit-backdrop-filter': glassFilter(value), 'backdrop-filter': glassFilter(value) };
}

export function surfaceCss(kind, value, name = `${kind}-surface`) {
  if (kind === 'border') return borderRules('.' + name, value, name);
  const styles = Object.entries(declarations(kind, value)).map(([prop, css]) => `  ${prop}: ${css};`);
  return `.${name} {\n${styles.join('\n')}\n}`;
}

function jsx(kind, value, tailwind) {
  const title = SURFACES[kind] + 'Surface';
  const start = `export function ${title}({ children }) {`;
  if (kind === 'border') {
    const css = borderRules('.border-surface', value, 'border-surface', { positioned: tailwind });
    return `const styles = \`\n${css}\n\`;

${start}
  return (
    <>
      <style>{styles}</style>
      <div className="border-surface${tailwind ? ' relative box-border' : ''}">{children}</div>
    </>
  );
}`;
  }
  const styles = {}, classes = [];
  for (const [prop, css] of Object.entries(declarations(kind, value))) {
    if (tailwind) {
      const key = prop === '-webkit-backdrop-filter' ? 'backdrop-filter' : prop;
      styles['--surface-' + key] = css;
      classes.push(`[${prop}:var(--surface-${key})]`);
    } else {
      styles[prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = css;
    }
  }
  const className = tailwind ? ` className="${classes.join(' ')}"` : '';
  return `const surface = ${JSON.stringify(styles, null, 2)};

${start}
  return <div${className} style={surface}>{children}</div>;
}`;
}

export function surfaceCode(kind, value) {
  return [
    ['CSS', surfaceCss(kind, value)],
    ['Tailwind', jsx(kind, value, true)],
    ['React', jsx(kind, value, false)],
  ];
}
