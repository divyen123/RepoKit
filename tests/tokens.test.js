import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compile } from 'tailwindcss';
import { generateTokens, MODES, palette, ratioOf, SCALE, THEMES, tokenPrefix } from '../src/core/assets/tokens/theme.js';
import { tokenCss, tokenExports, tokenFiles, tailwindTheme } from '../src/core/assets/tokens/export.js';
import { withTokens } from '../src/core/assets/tokens/bindings.js';
import { PRESETS, STATES } from '../src/core/assets/components/catalog.js';
import { designFor, settings, updateDesign } from '../src/core/assets/components/design.js';
import { componentCss } from '../src/core/assets/components/effects.js';
import { componentExport, FORMATS } from '../src/core/assets/components/export.js';
import { initialSurface } from '../src/core/assets/surfaces.js';
import { MOTION_PRESETS } from '../src/core/assets/motion/timeline.js';

const brand = '#0158e7';
const theme = { ...THEMES[0], prefix: 'North Star', brand, dark: { primary: '#ffea99' } };
const tokens = generateTokens(theme);

describe('Theme generator', () => {
  it('keeps the seed at 500 and derives readable button labels across the palette', () => {
    const shades = palette(brand);
    assert.equal(Object.keys(shades).length, 11);
    assert.equal(shades[500], brand);
    assert.equal(ratioOf('#ffffff', '#000000'), 21);
    for (const color of [...Object.values(shades), '#ffffff', '#000000', '#777777', '#ff0000']) {
      const next = generateTokens({ ...THEMES[0], brand: color });
      for (const mode of MODES) {
        const roles = next[mode].color;
        assert.ok(ratioOf(roles.primary, roles['on-primary']) >= 4.5);
      }
    }
  });

  it('keeps explicit roles local to one mode without mutating the selected preset', () => {
    const custom = generateTokens({ ...theme, light: { text: '#445566', 'on-primary': '#123456' } });
    assert.equal(custom.light.color.primary, brand);
    assert.equal(custom.light.color['on-primary'], '#123456');
    assert.equal(custom.dark.color.primary, '#ffea99');
    assert.notEqual(custom.light.color.text, custom.dark.color.text);
    assert.deepEqual(THEMES[0].light, {});
    assert.deepEqual(THEMES[0].dark, {});
  });

  it('produces five steps with CSS units, including zero-radius and flat surfaces', () => {
    for (const { common, light, dark } of THEMES.map(generateTokens)) {
      for (const group of [common.text, common.space, common.radius, common.duration, dark.shadow, light.shadow]) {
        assert.deepEqual(Object.keys(group), SCALE);
      }
      assert.ok(common.text.md.endsWith('px') && common.duration.md.endsWith('ms'));
      assert.equal(Number.parseInt(common.space.lg), Number.parseInt(common.space.xs) * 5);
    }
    const flat = generateTokens({ ...theme, radius: 0, depth: 0 });
    assert.equal(flat.common.radius.xl, '0px');
    assert.equal(flat.dark.shadow.md, 'none');
    assert.notEqual(tokens.light.shadow.md, tokens.dark.shadow.md);
  });

  it('keeps filenames and selectors safe and avoids Tailwind namespace collisions', () => {
    assert.equal(tokenPrefix(' 😁42._'), 'kit');
    assert.equal(tokenPrefix('color'), 'kit-color');
    assert.equal(tokenPrefix('42_-My Site--'), 'my-site');
    const unusual = generateTokens({ ...theme, prefix: '../</style><script>alert(1)</script>' });
    assert.match(unusual.prefix, /^[a-z][a-z0-9-]{0,27}$/);
    assert.doesNotMatch(tokenCss(unusual), /<script>/);
    assert.ok(Object.keys(tokenFiles(unusual)).every((name) => !name.includes('/')));
  });

  it('exports both modes consistently to CSS, JSON and a Tailwind 4 theme that compiles', async () => {
    const formats = tokenExports(tokens), files = tokenFiles(tokens);
    assert.deepEqual(formats.map((f) => f.format), ['CSS', 'Tailwind', 'JSON']);
    for (const { file, text } of formats) assert.equal(files[file], text);
    const json = JSON.parse(files['north-star-tokens.json']);
    assert.equal(json.common.brand[500], brand);
    assert.equal(json.dark.color.primary, '#ffea99');
    assert.ok(tokenCss(tokens).includes('--north-star-color-primary: #ffea99;'));
    const compiler = await compile(tailwindTheme(tokens) + '\n@tailwind utilities;');
    const cases = {
      'bg-north-star-primary': 'color-primary', 'text-north-star-on-primary': 'color-on-primary',
      'font-north-star-body': 'font-body', 'text-north-star-lg': 'text-lg', 'bg-north-star-brand-400': 'brand-400',
      'p-north-star-md': 'space-md', 'rounded-north-star-sm': 'radius-sm',
      'duration-north-star-md': 'duration-md', 'shadow-north-star-lg': 'shadow-lg',
    };
    const result = compiler.build(Object.keys(cases));
    for (const [name, key] of Object.entries(cases)) {
      const rule = result.split('.' + name + ' {')[1]?.split('}')[0];
      assert.ok(rule?.includes('var(--north-star-' + key + ')'), name);
    }
  });
});

describe('Component token links', () => {
  it('keeps the border glow when a theme uses no shadow', () => {
    const borderEffect = { ...initialSurface('border'), mode: 'glow', glow: 15 };
    const draft = updateDesign(designFor(PRESETS[0]), 'default', { borderEffect });
    const flat = withTokens(draft, generateTokens({ ...theme, depth: 0 }), 'light');
    const css = componentCss(flat);
    assert.match(css, /--shadow: 0 0 15px/);
    assert.doesNotMatch(css, /, var\(--north-star-shadow-sm, none\)/);
  });

  it('resolves live tokens without replacing custom values, states, motion or other effects', () => {
    const original = designFor(PRESETS[0]);
    const draft = updateDesign(updateDesign(original, 'default', {
      label: 'Send', radius: original.base.radius, motionEffect: MOTION_PRESETS[3], glassEffect: initialSurface('glass'),
    }), 'hover', { duration: 750, accent: '#309030' });
    const dark = withTokens(draft, tokens, 'dark'), light = withTokens(draft, tokens, 'light');
    assert.equal(dark.base.background, '#ffea99');
    assert.equal(light.base.background, brand);
    assert.equal(dark.base.radius, original.base.radius);
    assert.equal(settings(dark, 'hover').duration, 750);
    assert.equal(settings(dark, 'error').accent, tokens.dark.color.error);
    assert.equal(settings(dark, 'success').border, tokens.dark.color.success);
    assert.equal(settings(dark, 'hover').accent, '#309030');
    assert.equal(dark.base.label, 'Send');
    assert.equal(dark.base.motionEffect.kind, 'pop');
    assert.match(componentCss(dark), /backdrop-filter/);
    assert.doesNotMatch(componentCss(dark), /--north-star-radius-md|--bg: var\(--north-star-color-primary/);
    assert.equal(withTokens(draft, tokens, null), draft);
    assert.deepEqual(draft.base.background, original.base.background);
  });

  it('supports every preset and format with standalone fallback values and a shared theme stylesheet', () => {
    for (const preset of PRESETS) {
      const design = withTokens(designFor(preset), tokens, 'dark');
      for (const state of STATES) assert.ok(Number.isFinite(settings(design, state).padding));
      for (const format of FORMATS) {
        const { text, files } = componentExport(design, format);
        assert.match(text, /var\(--north-star-font-body, system-ui, sans-serif\)/);
        assert.match(text, /var\(--north-star-color-primary, #ffea99\)/);
        assert.doesNotMatch(text, /NaN|undefinedpx/);
        assert.equal(files['north-star-tokens.css'], tokenCss(tokens));
        assert.match(files['index.html'], /<html lang="en" data-theme="dark">/);
      }
    }
    const plain = componentExport(designFor(PRESETS[0]), 'CSS');
    assert.doesNotMatch(plain.text, /--north-star/);
    assert.equal(Object.keys(plain.files).length, 3);
  });
});
