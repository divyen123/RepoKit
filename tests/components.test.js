import { parse } from '@babel/parser';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PRESETS, STATES, TYPES } from '../src/core/assets/components/catalog.js';
import { bindings, componentName, designFor, resetState, scopeFor, settings, tabEntries, updateDesign } from '../src/core/assets/components/design.js';
import { componentCss } from '../src/core/assets/components/effects.js';
import { componentExport, FORMATS } from '../src/core/assets/components/export.js';
import { markup } from '../src/core/assets/components/markup.js';

const first = () => designFor(PRESETS[0]);
const stateful = (design) => STATES.reduce((draft, state, i) =>
  updateDesign(draft, state, { label: `Custom ${state}`, radius: i + 3 }), design);

describe('Asset Workbench component designs', () => {
  it('offers five different variants of each of 12 types with unique export names', () => {
    assert.equal(PRESETS.length, 60);
    assert.equal(new Set(PRESETS.map(componentName)).size, 60);
    assert.equal(Object.keys(TYPES).length, 12);
    for (const type of Object.keys(TYPES)) {
      const variants = PRESETS.filter((p) => p.type === type);
      assert.equal(new Set(variants.map((p) => p.variant)).size, 5, type);
      assert.equal(new Set(variants.map((p) => componentCss(designFor(p), 'same'))).size, 5, type);
    }
  });

  it('inherits later base edits while keeping isolated state edits and resets', () => {
    const original = first();
    const hover = updateDesign(original, 'hover', { foreground: '#111111', label: 'Hover text' });
    const active = updateDesign(hover, 'active', { radius: 30 });
    const edited = updateDesign(active, 'default', { background: '#abcdef', label: 'Save' });
    assert.equal(settings(edited, 'hover').label, 'Hover text');
    assert.equal(settings(edited, 'hover').background, '#abcdef');
    assert.equal(settings(edited, 'active').label, 'Save');
    assert.equal(settings(edited, 'active').radius, 30);
    const reset = resetState(edited, 'hover');
    assert.equal(settings(reset, 'hover').label, 'Save');
    assert.equal(settings(reset, 'active').radius, 30);
    assert.equal(settings(edited, 'hover').label, 'Hover text');
    assert.notEqual(scopeFor(original), scopeFor(edited));
    assert.deepEqual(first(), original);
    assert.deepEqual(original.overrides, {});
  });

  it('supports a tab list with custom panels, limits and an editable empty fallback', () => {
    assert.deepEqual(tabEntries('\n One | First | extra \n Two \n'), [{ name: 'One', body: 'First | extra' }, { name: 'Two', body: 'Two' }]);
    assert.equal(tabEntries('One\n'.repeat(10)).length, 8);
    assert.equal(tabEntries('').length, 1);
    const tabs = designFor(PRESETS.find((p) => p.type === 'tabs'));
    const values = bindings(tabs, 'loading', 'id', 1);
    assert.equal(values.panel1, 'id-panel-1');
    assert.equal(values.hidden1, false);
    assert.equal(values.index0, -1);
    assert.equal(values.selected1, true);
    assert.equal(values.blocked, true);
    assert.equal(values.busy, true);
  });
});

describe('Component exports', () => {
  it('retains all eight state labels and styles for each preset in every code format', () => {
    assert.deepEqual(STATES, ['default', 'hover', 'active', 'focus', 'disabled', 'loading', 'error', 'success']);
    assert.deepEqual(FORMATS, ['React', 'TypeScript', 'Tailwind', 'Vue', 'HTML', 'CSS']);
    for (const preset of PRESETS) {
      const design = stateful(designFor(preset)), scope = scopeFor(design);
      const css = componentCss(design);
      assert.match(css, /prefers-reduced-motion: reduce/);
      assert.match(css, /:focus-visible/);
      assert.doesNotMatch(css, /\b(?:undefined|NaN)\b/);
      for (const [i, state] of STATES.entries()) {
        assert.ok(css.includes(`[data-state="${state}"]`), state);
        assert.ok(css.includes(`--radius: ${i + 3}px;`));
      }
      const html = markup(design, scope, 'HTML');
      assert.equal(html.split(`class="${scope}"`).length, 2, 'only the root gets the component class');
      for (const format of FORMATS) {
        const { text, file, files } = componentExport(design, format);
        assert.equal(files[format === 'HTML' ? 'index.html' : file], text);
        assert.ok(files['index.html'].includes(html));
        assert.ok(files['README.md'].includes('data-state'));
        assert.ok(text.includes(`.${scope}`));
        if (format === 'CSS') { assert.equal(text, css); continue; }
        for (const state of STATES) assert.ok(text.includes(`Custom ${state}`), file);
        if (format === 'HTML') parse(text.match(/<script>([^]*?)<\/script>/)[1]);
        else if (format === 'Vue') parse(text.match(/<script setup>([^]*?)<\/script>/)[1], { sourceType: 'module' });
        else {
          parse(text, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
          if (format === 'Tailwind') assert.match(text, /relative max-w-full min-w-0/);
        }
      }
    }
  });

  it('quotes editor input as text, including tab panels and state labels', () => {
    const message = '</script><img src=x onerror="alert(1)">{{title}} & "\'';
    const tabs = designFor(PRESETS.find((p) => p.type === 'tabs'));
    const edited = updateDesign(updateDesign(tabs, 'default', { label: message, items: 'Test | ' + message }), 'error', { label: message });
    for (const format of FORMATS) {
      const { text } = componentExport(edited, format);
      assert.doesNotMatch(text, /<img|<\/script><img/);
      if (format === 'HTML') assert.ok(text.includes('&lt;/script&gt;&lt;img'));
      else if (format !== 'CSS') assert.ok(text.includes('\\u003c/script\\u003e'));
    }
  });

  it('exports control values, callbacks, and instance-specific ids', () => {
    const component = (type, patch = {}) => updateDesign(designFor(PRESETS.find((p) => p.type === type)), 'default', patch);
    assert.match(componentExport(component('progress', { value: 24 }), 'HTML').text, /aria-valuenow="24"/);
    assert.match(componentExport(component('toggle', { fieldName: 'alerts' }), 'React').text, /name = "alerts"/);
    assert.match(componentExport(component('input'), 'TypeScript').text, /ChangeEventHandler<HTMLInputElement>/);
    assert.match(componentExport(component('button'), 'Vue').text, /emit\('action', \$event\)/);
    assert.match(componentExport(component('tabs'), 'React').text, /const uid = useId\(\)/);
    assert.match(componentExport(component('tooltip'), 'Vue').text, /const uid = useId\(\)/);
  });
});
