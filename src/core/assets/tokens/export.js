import { flatten } from './theme.js';

function declarations(prefix, values) {
  return Object.entries(flatten(values)).map(([name, value]) => `  --${prefix}-${name}: ${value};`).join('\n');
}

export function tokenCss({ prefix, common, light, dark, defaultMode = 'light' }) {
  return `/* Set data-theme to "light" or "dark" on the page or a container. */
:root {
${declarations(prefix, common)}
}

${defaultMode === 'dark' ? '' : ':root, '}[data-theme="light"] {
${declarations(prefix, light)}
}

${defaultMode === 'dark' ? ':root, ' : ''}[data-theme="dark"] {
${declarations(prefix, dark)}
}
`;
}

// Tailwind 4's inline aliases resolve the nearest themed ancestor, including nested themes.
export function tailwindTheme(tokens) {
  const { prefix, common, light } = tokens;
  const namespaces = {
    brand: 'color-' + prefix + '-brand', color: 'color-' + prefix, text: 'text-' + prefix,
    font: 'font-' + prefix, space: 'spacing-' + prefix, radius: 'radius-' + prefix,
    shadow: 'shadow-' + prefix, duration: 'transition-duration-' + prefix,
  };
  const aliases = Object.entries({ ...common, ...light }).flatMap(([group, values]) =>
    Object.keys(values).map((step) =>
      `  --${namespaces[group]}-${step}: var(--${prefix}-${group}-${step});`));
  return `/* Import this file after Tailwind CSS v4. */
${tokenCss(tokens)}
@theme inline {
${aliases.join('\n')}
}
`;
}

export function tokenExports(tokens) {
  const { prefix, common, light, dark } = tokens;
  return [
    { format: 'CSS', file: prefix + '-tokens.css', text: tokenCss(tokens),
      usage: `Use var(--${prefix}-color-primary) in your CSS. Set data-theme="dark" on any container for dark colours.` },
    { format: 'Tailwind', file: prefix + '-tailwind.css', text: tailwindTheme(tokens),
      usage: `Import after Tailwind CSS v4. Try bg-${prefix}-primary text-${prefix}-on-primary p-${prefix}-md rounded-${prefix}-md.` },
    { format: 'JSON', file: prefix + '-tokens.json', text: JSON.stringify({ prefix, common, light, dark }, null, 2) + '\n',
      usage: 'Combine common with light or dark. Sizes and durations include CSS units.' },
  ];
}

export function tokenFiles(tokens) {
  const formats = tokenExports(tokens);
  const files = Object.fromEntries(formats.map(({ file, text }) => [file, text]));
  files['README.md'] = `# Design tokens

${formats.map(({ file, usage }) => '## ' + file + '\n\n' + usage).join('\n\n')}

The CSS and Tailwind files each contain both modes. Choose one stylesheet.
The brand ramp runs from 50 to 950. Shared scales run from xs to xl.
`;
  return files;
}
