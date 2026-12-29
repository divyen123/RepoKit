import { compile } from 'tailwindcss';
import all from 'tailwindcss/index.css?raw';
import preflight from 'tailwindcss/preflight.css?raw';
import theme from 'tailwindcss/theme.css?raw';
import utilities from 'tailwindcss/utilities.css?raw';

// Tailwind 4 inside the frame of a page. The plugins and settings of a project are code, so they may only run in there.

const SHEETS = { tailwindcss: all, 'tailwindcss/index': all, 'tailwindcss/index.css': all };
for (const [name, css] of Object.entries({ preflight, theme, utilities })) SHEETS[`tailwindcss/${name}`] = SHEETS[`tailwindcss/${name}.css`] = css;

window.__rk_tailwind = (words, modules) => async (css) => {
  const compiler = await compile(css, {
    base: '/', from: '/page.css',
    loadStylesheet: async (id, base) => { if (id in SHEETS) return { path: id, base, content: SHEETS[id] }; throw new Error(`${id} was not found`); },
    loadModule: async (id, base) => { const own = modules[id]; if (!own) throw new Error(`${id} was not found`); return { path: id, base, module: own.__esModule ? own.default : own }; },
  });
  return compiler.build(words);
};
