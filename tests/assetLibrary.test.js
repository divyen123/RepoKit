import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PRESETS, STATES } from '../src/core/assets/components/catalog.js';
import { designFor, updateDesign } from '../src/core/assets/components/design.js';
import { componentExport } from '../src/core/assets/components/export.js';
import { THEMES } from '../src/core/assets/tokens/theme.js';
import { SURFACE_PRESETS } from '../src/core/assets/surfaces.js';
import { MOTION_PRESETS } from '../src/core/assets/motion/timeline.js';
import { SCENES } from '../src/core/assets/scenes/catalog.js';
import { SHADERS } from '../src/core/assets/tuner.js';
import { changeItem, collectionsOf, filterItems, itemDetails, presetName, replacementNotice, sampleDesign,
  slot, snapshot, uniqueName } from '../src/core/assets/library/items.js';
import { defaultTools, openTool, tunerPreset } from '../src/core/assets/library/tuner.js';
import { validItem } from '../src/core/assets/library/validate.js';
import { libraryFiles } from '../src/core/assets/library/export.js';

const first = designFor(PRESETS[0]);
const theme = { ...THEMES[2], dark: { primary: '#feb458' } };
const editor = { source: first, theme, mode: 'light', links: { [first.id]: 'dark' }, drafts: {}, state: 'loading', tools: defaultTools };
const component = snapshot('components', editor);
const save = (data, name = 'Save', collection = '', id = crypto.randomUUID()) =>
  changeItem([], { action: 'save', data, name, collection }, id, 10);
const copy = (value) => structuredClone(value);

describe('Saved designs', () => {
  it('captures only the chosen preset, its eight states, effects, motion and linked theme', () => {
    for (const preset of PRESETS) {
      const fields = Object.fromEntries(Object.entries(SURFACE_PRESETS).map(([kind, list]) => [kind + 'Effect', list[1][1]]));
      const draft = updateDesign(designFor(preset), 'default', { ...fields, motionEffect: MOTION_PRESETS[6], radius: 19, label: 'Custom' });
      const source = STATES.slice(1).reduce((d, key) => updateDesign(d, key, { label: 'On ' + key, shadowEffect: null }), draft);
      const item = save(snapshot('components', { ...editor, source, links: { [preset.id]: 'dark' },
        uploads: ['private contents'], drafts: { extra: 'private text' } }));
      const stored = copy(item);
      assert.ok(validItem(stored), preset.id);
      assert.equal(slot(item), preset.id);
      assert.equal(stored.value.state, 'loading');
      assert.doesNotMatch(JSON.stringify(stored), /private|<style>|--kit-/);
      assert.equal(sampleDesign(stored.value).base.radius, 19);
      assert.equal(sampleDesign(stored.value).base.accent, '#feb458');
      assert.equal(componentExport(sampleDesign(item.value), 'HTML').text, componentExport(sampleDesign(stored.value), 'HTML').text);
      assert.deepEqual(stored.value.design, source);
    }
    const plain = snapshot('components', { ...editor, links: {} });
    assert.equal(plain.value.theme, undefined);
    assert.equal(sampleDesign(plain.value), first);
  });

  it('retains independent drafts for all tuners, including shader and scene variations', () => {
    let tools = defaultTools;
    const presets = [
      ...Object.entries(SURFACE_PRESETS).flatMap(([kind, list]) => list.map(([, value]) => ({ kind, value }))),
      ...MOTION_PRESETS.map((value) => ({ kind: 'motion', value })),
      ...SHADERS.map((value) => ({ kind: 'shader', value })),
      ...SCENES.map(({ initial: value }) => ({ kind: 'scene', value })),
      tunerPreset(tools, 'curve'), tunerPreset(tools, 'gradient'),
    ];
    for (const preset of presets) {
      tools = openTool(tools, copy(preset));
      assert.deepEqual(snapshot('tuner', { tools }), preset);
      assert.ok(validItem(copy(save(preset))), presetName(preset));
      assert.ok(presetName(preset));
    }
    assert.equal(Object.keys(tools.shader.drafts).length, SHADERS.length);
    assert.equal(Object.keys(tools.scene.drafts).length, SCENES.length);
    assert.deepEqual(defaultTools.scene.drafts, {});
    assert.equal(tunerPreset(tools, 'scene', 'orb').value.id, 'orb');
    for (const theme of THEMES) assert.ok(validItem(save(snapshot('tokens', { theme, mode: 'light' }))));
  });

  it('warns before replacing edited drafts or a shared theme and leaves unrelated settings alone', () => {
    const plain = { ...editor, links: {}, theme: THEMES[0] };
    assert.equal(replacementNotice(component, plain), '');
    const edited = { ...plain, links: { 'card-profile': 'light' }, drafts: { [first.id]: updateDesign(first, 'hover', { radius: 44 }) } };
    assert.match(replacementNotice(component, edited), /draft.*1 linked component/);
    const curve = tunerPreset(defaultTools, 'curve');
    const tools = openTool(defaultTools, { kind: 'curve', value: { ...curve.value, duration: 350 } });
    assert.match(replacementNotice(curve, { tools }), /Curve/);
    assert.equal(replacementNotice(tunerPreset(defaultTools, 'gradient'), { tools }), '');
  });

  it('skips damaged or unsupported items before preview and export', () => {
    const item = save(component);
    for (const value of [null, {}, { ...item, version: 2 }, { ...item, kind: '__proto__' }, { ...item, id: 'bad selector' },
      { ...item, updated: 1e99 }, { ...item, kind: ['curve'] },
      save({ kind: 'tokens', value: { theme: { ...theme, name: '?' }, mode: 'light' } }),
      save({ kind: 'motion', value: { ...MOTION_PRESETS[0], frames: [] } }),
      save({ kind: 'scene', value: { id: 'missing' } }), save({ kind: 'component', value: { design: first, state: 'no' } })]) {
      assert.equal(validItem(value), false);
    }
    const broken = copy(item);
    broken.value.design.base.background = 'url(example)';
    assert.equal(validItem(broken), false);
    broken.value.design.base = { ...first.base, shadowEffect: { layers: [] } };
    assert.equal(validItem(broken), false);
  });
});

describe('Collections', () => {
  const a = save(component, 'Continue', 'Checkout');
  const b = save({ kind: 'tokens', value: { theme, mode: 'light' } }, 'UI', 'General');
  const c = save(tunerPreset(defaultTools, 'curve'), 'Ease');
  const items = [a, b, c];

  it('avoids name collisions within a collection and folds case and spacing', () => {
    assert.throws(() => itemDetails(items, ' continue ', 'CHECKOUT'), /already/);
    assert.throws(() => itemDetails(items, ' ', 'General'), /name/);
    assert.deepEqual(itemDetails(items, ' Continue ', ' general '), { name: 'Continue', collection: 'General' });
    assert.equal(uniqueName(items, 'Continue', 'Checkout'), 'Continue 2');
    assert.equal(itemDetails(items, 'Continue', 'Checkout', a.id).name, 'Continue');
    assert.deepEqual(collectionsOf(items), ['Checkout', 'General']);
  });

  it('renames, moves and stars without modifying the design and rejects conflicting writes', () => {
    const next = changeItem(items, { action: 'edit', target: a, name: 'Pay', collection: 'General' }, null, 20);
    assert.equal(next.id, a.id);
    assert.equal(next.collection, 'General');
    assert.equal(next.value, a.value);
    const starred = changeItem([next], { action: 'star', target: next });
    assert.equal(starred.favourite, true);
    assert.equal(next.favourite, false);
    assert.equal(changeItem([next], { action: 'delete', target: next }), null);
    assert.throws(() => changeItem([next], { action: 'delete', target: a }), /another tab/);
    assert.throws(() => changeItem([], { action: 'star', target: b }), /another tab/);
    assert.throws(() => changeItem(items, { action: 'save', target: a, name: 'Pay', collection: '', data: c }), /different preset/);
    const all = [b, c, starred];
    assert.deepEqual(filterItems(all, { favourites: true }), [starred]);
    assert.deepEqual(filterItems(all, { query: 'GET general button' }), [starred]);
    assert.deepEqual(filterItems(all, { collection: '' }), [c]);
    assert.deepEqual(filterItems(all, { kind: 'tokens' }), [b]);
    assert.deepEqual(filterItems(all, { sort: 'name' }), [c, starred, b]);
    assert.equal(filterItems(all, {})[0], starred);
  });

  it('packs all code formats and keeps overlapping filenames in separate safe folders', () => {
    const paths = Object.fromEntries(libraryFiles([a, { ...a, name: 'Continue' }, { ...b, name: '.././' }, c]));
    assert.match(paths['01-continue/index.html'], /#feb458/);
    for (const suffix of ['jsx', 'tsx', 'tailwind.jsx', 'vue', 'css']) {
      assert.ok(paths['02-continue/GradientButtonView.' + suffix], suffix);
    }
    assert.ok(paths['01-continue/kit-tokens.css']);
    assert.equal(JSON.parse(paths['03-tokens/kit-tokens.json']).dark.color.primary, '#feb458');
    assert.match(paths['04-ease/curve.css'], /500ms/);
    assert.ok(Object.keys(paths).every((name) => !name.includes('..')));
  });
});
