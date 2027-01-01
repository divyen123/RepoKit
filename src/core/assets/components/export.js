import { STATES } from './catalog.js';
import { componentName, hasAction, scopeFor } from './design.js';
import { componentCss } from './effects.js';
import { htmlFile, reactFile, vueFile } from './frameworks.js';
import { markup } from './markup.js';
import { motionTriggers } from '../motion/bindings.js';
import { tokenCss } from '../tokens/export.js';

const extensions = { React: '.jsx', TypeScript: '.tsx', Tailwind: '.tailwind.jsx', Vue: '.vue', HTML: '.html', CSS: '.css' };
export const FORMATS = Object.keys(extensions);

function instructions(format, name, file, scope) {
  switch (format) {
    case 'HTML': return 'Open the file directly. Change data-state on the outer component to switch states.';
    case 'CSS': return `Use with the markup in index.html from the ZIP. Keep the .${scope} class on the root element.`;
    case 'Vue': return `Import ${name} from './${file}' in Vue 3.5+ and use <${name} />. Styles are included.`;
    default: return `Import { ${name} } from './${format === 'TypeScript' ? name : file}' and render <${name} />. Requires React 19${format === 'Tailwind' ? ' and Tailwind CSS with this file in its source paths' : ''}.`;
  }
}

export function componentExport(design, format) {
  const scope = scopeFor(design), name = componentName(design);
  const css = componentCss(design, scope);
  const demo = htmlFile(design, markup(design, scope, 'HTML'), css);
  const file = name + extensions[format];
  let text;
  if (format === 'CSS') text = css;
  else if (format === 'HTML') text = demo;
  else {
    const template = markup(design, scope, format);
    text = format === 'Vue' ? vueFile(design, template, css)
      : reactFile(design, template, format === 'Tailwind' ? componentCss(design, scope, true) : css, format === 'TypeScript');
  }

  const tokens = design.tokens && design.tokens.prefix + '-tokens.css';
  const usage = instructions(format, name, file, scope) + (tokens
    ? ` The ${design.mode} colours are built in. Use ${tokens} from the ZIP and set data-theme="light" or "dark" on a parent to switch themes.` : '');
  const props = ['label', 'detail', 'action'].filter((prop) => design.base[prop] != null);
  const events = design.base.fieldName != null
    ? '\nSet the name prop for forms. Listen for change in HTML or Vue, or pass onChange to React.\n'
    : hasAction(design) ? '\nListen for the action event in HTML or Vue, or pass onAction to React.\n' : '';
  const example = {
    HTML: `document.querySelector('.${scope}').dataset.state = 'loading'`,
    CSS: `document.querySelector('.${scope}').dataset.state = 'loading'`,
    Vue: `<script setup>\nimport ${name} from './${file}'\n</script>\n<template>\n  <${name} state="loading" />\n</template>`,
  }[format] || `import { ${name} } from './${format === 'TypeScript' ? name : file}'\n\nexport default function Example() {\n  return <${name} state="loading" />\n}`;
  const readme = `# ${name}

${usage}

## Try the loading state

${example.split('\n').map((line) => line ? '    ' + line : '').join('\n')}

## Usage

Open index.html for a standalone demo. The demo includes its own CSS and script.
The separate stylesheet contains the same design for use with the HTML markup.
No RepoKit runtime or network requests are required.

The component starts in default. Hover, focus and press work automatically on interactive elements.
Set the state prop in React or Vue, or the data-state attribute in HTML, to any of these values.

${STATES.join(', ')}

Loading and disabled lock controls. In React and Vue, override the text with the ${props.join(', ')} ${props.length > 1 ? 'props' : 'prop'}.
${events}${motionTriggers(design).has('exit') ? '\nFor an exit animation, set exiting to true in React or Vue, or data-exiting="true" in HTML, before removing the element.\n' : ''}`;
  const files = { 'index.html': demo, [name + '.css']: css, 'README.md': readme };
  if (tokens) files[tokens] = tokenCss(design.tokens);
  if (format !== 'HTML' && format !== 'CSS') files[file] = text;
  return { file, text, usage, files };
}
