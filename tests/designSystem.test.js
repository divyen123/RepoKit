import { parse } from '@babel/parser';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRESETS } from '../src/core/assets/components/catalog.js';
import { designFor, updateDesign } from '../src/core/assets/components/design.js';
import { generateTokens, THEMES } from '../src/core/assets/tokens/theme.js';
import { createSystem, importSystem, systemJSON, systemName, variantStyles } from '../src/core/assets/system/system.js';
import { systemFiles } from '../src/core/assets/system/package.js';
import { MAX_FILE_BYTES } from '../src/core/ignoreRules.js';

const example = () => createSystem(THEMES[0], 'light', {});
const variant = { name: 'checkout', size: 'compact', appearance: 'raised' };

test('every preset exports an editable typed component with stories, documentation and executable tests', () => {
  const system = example(), files = systemFiles(system);
  assert.deepEqual(importSystem(files['design-system.json']).system, system);
  const names = system.entries.map(({ design }) => systemName(design));
  assert.equal(new Set(names).size, 60);
  for (const name of names) {
    const folder = 'components/' + name + '/';
    assert.ok(files['index.ts'].includes('export { ' + name + ', type ' + name + 'Props }'));
    assert.ok(files[folder + 'index.tsx'].includes('export interface ' + name + 'Props'));
    assert.ok(files[folder + 'README.md'].includes('<' + name));
    assert.match(files['stories/' + name + '.stories.tsx'], /state: 'disabled'/);
    assert.ok(files['tests/interactions.mjs'].includes('["' + name + '",'));
  }
  for (const [filename, text] of Object.entries(files)) {
    if (/\.(tsx?|jsx|mjs)$/.test(filename)) parse(text, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
  }
  const manifest = JSON.parse(files['package.json']);
  assert.equal(manifest.scripts.test, 'node tests/interactions.mjs');
  assert.equal(manifest.scripts['build-storybook'], 'storybook build');
});

test('a subset preserves the draft, manual state overrides, shared theme and named variants across devices', () => {
  const draft = updateDesign(designFor(PRESETS[0]), 'success', { label: 'Paid <3', accent: '#173a65' });
  const theme = { ...THEMES[1], space: 6, font: 'Mono', prefix: 'studio' };
  const system = createSystem(theme, 'dark', { [draft.id]: draft });
  system.name = 'shop-kit';
  system.entries.forEach((entry, i) => { entry.included = i === 0; });
  Object.assign(system.entries[0], { hidden: ['label'], state: 'success', variants: [variant] });
  const files = systemFiles(system);
  const saved = importSystem(files['design-system.json']).system;
  assert.deepEqual(saved.entries, [system.entries[0]]);
  assert.deepEqual(systemFiles(saved), files);
  assert.deepEqual(saved.theme, theme);
  assert.equal(saved.mode, 'dark');
  assert.equal(files['components/OutlineButton/index.tsx'], undefined);
  assert.match(files['components/GradientButton/index.tsx'], /"checkout": \{\s*"size": "compact"/);
  assert.match(files['components/GradientButton/index.tsx'], /state = 'success'/);
  assert.match(files['components/GradientButton/index.tsx'], /label=\{undefined\}/);
  assert.match(files['components/GradientButton/View.tsx'], /#173a65/);
  assert.match(files['stories/GradientButton.stories.tsx'], /variant: 'checkout'/);
  assert.match(files['tokens/studio-tokens.css'], /--studio-space-md:/);
  assert.ok(files['tokens/studio-tokens.css'].includes(':root, [data-theme="dark"]'));
  assert.ok(files['tokens/studio-tailwind.css'].includes(':root, [data-theme="dark"]'));
  assert.equal(files['themes/variants.css'].trim(), variantStyles('rk-library-shop-kit', generateTokens(theme)));
  assert.equal(draft.tokens, undefined);
});

test('reject malformed, ambiguous or oversized design systems before preview or export', () => {
  const seed = example();
  seed.entries = seed.entries.slice(0, 1);
  for (const change of [
    (s) => { s.version = 2; }, (s) => { s.name = '../etc'; }, (s) => { s.mode = 'sepia'; },
    (s) => { s.theme.size = 300; }, (s) => { s.entries.push(s.entries[0]); },
    (_, e) => { e.hidden = ['label', 'label']; }, (_, e) => { e.hidden = ['onAction']; },
    (_, e) => { e.design.id = 'unlisted'; }, (_, e) => { e.design.base.motion = 'constructor'; },
    (_, e) => { e.design.base.background = 'url(https://invalid.example/)'; },
    (_, e) => { e.design.overrides.error = { unknown: 1 }; },
    (_, e) => { e.variants = [variant, variant]; }, (_, e) => { e.variants = [{ ...variant, name: 'default' }]; },
    (_, e) => { e.variants = [{ ...variant, name: "a'b" }]; }, (_, e) => { e.included = false; },
  ]) {
    const system = structuredClone(seed);
    change(system, system.entries[0]);
    assert.ok(importSystem(JSON.stringify(system)).error);
    assert.throws(() => systemJSON(system));
  }
  assert.ok(importSystem('{').error);
  assert.match(importSystem('é'.repeat(MAX_FILE_BYTES)).error, /500 KB/);
});
