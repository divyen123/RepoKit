import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// The styles of a module stay on the page after people go to another module. When two modules use the same class name for
// different things, the one opened last changes how the other one looks. That once made pages in UI Check 61px high.

const FRONTEND = /^src\/modules\/(?:frontend|ui-check|page-builder|layout-debugger|overflow-scanner|network-chaos|bug-reporter|asset-workbench)\//;
const SHARED = 'src/modules/frontend/frontend.css', BASE = 'src/index.css';
const files = globSync('src/**/*.css').map((path) => path.replaceAll('\\', '/')).filter((path) => !path.startsWith('src/helper/'));

/** Every selector of a stylesheet with the class names in it. */
function selectorsOf(path) {
  const css = readFileSync(path, 'utf8').replace(/\/\*[^]*?\*\//g, ''), found = [];
  for (const [, before] of css.matchAll(/([^{}]+)\{/g)) {
    const text = before.trim();
    if (!text || text.startsWith('@') || /^(?:from|to|[\d.]+%)/.test(text)) continue;
    for (const selector of text.split(/,(?![^(]*\))/)) found.push({ selector: selector.trim(), classes: [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(([, name]) => name) });
  }
  return found;
}

describe('styles of the modules', () => {
  const styled = new Map(); // class name -> the files that style it
  const all = files.map((path) => ({ path, selectors: selectorsOf(path) }));
  for (const { path, selectors } of all) for (const { classes } of selectors) for (const name of classes) styled.set(name, (styled.get(name) || new Set()).add(path));

  it('are found', () => { assert.ok(files.length > 10); assert.ok(styled.has('rk-desk-sheet')); });

  it('never reach into another module', () => {
    const leaks = [];
    for (const { path, selectors } of all) {
      if (path === BASE) continue;
      // The modules of the Frontend side add to the styles they share, each under a class of its own.
      const isFamily = (other) => other === path || (path === SHARED && FRONTEND.test(other));
      for (const { selector, classes } of selectors) if (!classes.some((name) => [...styled.get(name)].every(isFamily))) leaks.push(`${path}: ${selector}`);
    }
    assert.deepEqual(leaks, []);
  });
});
