import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parse } from '@babel/parser';
import { PRESETS } from '../src/core/assets/components/catalog.js';
import { designFor, settings, updateDesign } from '../src/core/assets/components/design.js';
import { componentExport, FORMATS } from '../src/core/assets/components/export.js';
import { componentCss } from '../src/core/assets/components/effects.js';
import { surfaceCode, surfaceCss } from '../src/core/assets/surfaceCode.js';
import {
  editLayers, initialSurface, LAYER_LIMIT, shadowCss, surfaceFill, surfaceInk, SURFACE_PRESETS, SURFACES,
} from '../src/core/assets/surfaces.js';

const preset = (kind, label) => SURFACE_PRESETS[kind].find(([name]) => name === label)[1];

describe('Asset Workbench surface tuners', () => {
  it('keeps edits isolated and reorders layers from front to back within the limits', () => {
    const original = initialSurface('shadow').layers;
    const edited = editLayers(original, 0, { inset: true, opacity: 50, x: -10, color: '#000000' });
    assert.match(shadowCss({ layers: edited }), /^inset -10px 3px 7px -2px #00000080, 0px 18px/);
    assert.equal(original[0].x, 0);
    const back = editLayers(edited, 0, 'down');
    assert.equal(back[1], edited[0]);
    assert.deepEqual(editLayers(back, 1, 'up'), edited);
    assert.equal(editLayers(back, 0, 'up'), back);
    let layers = editLayers(edited, 0, 'remove');
    assert.equal(editLayers(layers, 0, 'remove').length, 1);
    for (let i = 0; i < 10; i++) layers = editLayers(layers, 0, 'add');
    assert.equal(layers.length, LAYER_LIMIT);
    assert.equal(editLayers(layers, 0, 'add'), layers);
    assert.equal(original.length, 2);
  });

  it('exports the preview as CSS and parsable React and Tailwind for every preset', () => {
    assert.deepEqual(Object.keys(SURFACES), ['shadow', 'glass', 'border', 'background']);
    for (const [kind, options] of Object.entries(SURFACE_PRESETS)) {
      const seen = new Set();
      for (const [, effect] of options) {
        const [[, css], [tw, tailwind], [js, react]] = surfaceCode(kind, effect);
        assert.equal(css, surfaceCss(kind, effect));
        seen.add(css);
        assert.deepEqual([tw, js], ['Tailwind', 'React']);
        for (const text of [css, react, tailwind]) assert.doesNotMatch(text, /undefined|NaN|https?:\/\//);
        for (const text of [react, tailwind]) parse(text, { sourceType: 'module', plugins: ['jsx'] });
        assert.match(tailwind, /className=/);
      }
      assert.equal(seen.size, options.length);
    }
  });

  it('combines locally generated grain, tiled patterns, tint and backdrop filters', () => {
    const glass = initialSurface('glass'), waves = preset('background', 'Waves');
    const bg = surfaceFill(waves, glass);
    assert.equal(bg.match(/data:image\/svg\+xml/g).length, 2);
    assert.match(bg, /feTurbulence/);
    assert.match(bg, /72px 36px/);
    assert.doesNotMatch(surfaceFill(null, { ...glass, noise: 0 }), /url\(/);
    assert.match(surfaceCss('glass', glass), /backdrop-filter: blur\(18px\) saturate\(145%\)/);
    assert.match(surfaceFill({ ...initialSurface('background'), x: 51, y: 73 }), /ellipse at 51% 73%/);
    assert.match(surfaceFill(preset('background', 'Dots')), /radial-gradient\(circle/);
  });

  it('uses the requested animation speed, direction, reduced motion and non-interactive ring', () => {
    const animated = preset('border', 'Animated');
    const css = surfaceCss('border', { ...animated, speed: 2.5, angle: 72 });
    assert.match(css, /prefers-reduced-motion: no-preference/);
    assert.match(css, /72deg \+ var\(--border-surface-turn/);
    assert.match(css, /2.5s linear infinite/);
    assert.match(css, /pointer-events: none/);
    assert.match(css, /mask-composite: exclude/);
    assert.doesNotMatch(surfaceCss('border', initialSurface('border')), /@keyframes/);
  });
});

describe('Tuned effects on components', () => {
  it('preserves state edits when turning an inherited effect off and back on', () => {
    const first = designFor(PRESETS[0]);
    const effect = initialSurface('glass');
    const applied = updateDesign(first, 'default', { glassEffect: effect });
    const off = updateDesign(applied, 'loading', { glassEffect: null, label: 'Saving' });
    const restored = updateDesign(off, 'loading', { glassEffect: undefined });
    assert.equal(settings(off, 'loading').glassEffect, null);
    assert.equal(settings(off, 'hover').glassEffect, effect);
    assert.equal(settings(restored, 'loading').glassEffect, effect);
    assert.equal(settings(restored, 'loading').label, 'Saving');
    assert.deepEqual(first.overrides, {});
    const override = updateDesign(applied, 'active', { borderEffect: initialSurface('border') });
    assert.deepEqual(updateDesign(override, 'active', { borderEffect: undefined }), applied);
  });

  it('can keep the original text colour or adapt to the new fill', () => {
    const original = { foreground: '#101827', backgroundEffect: preset('background', 'Grid') };
    assert.equal(surfaceInk(original), '#ffffff');
    assert.equal(surfaceInk({ ...original, matchText: false }), '#101827');
    assert.equal(surfaceInk({ ...original, backgroundEffect: null }), '#101827');
  });

  it('carries all four effects to every preset and export, including the standalone ZIP demo', () => {
    for (const p of PRESETS) {
      const design = updateDesign(designFor(p), 'default', {
        backgroundEffect: preset('background', 'Waves'), glassEffect: initialSurface('glass'),
        borderEffect: preset('border', 'Animated'), shadowEffect: preset('shadow', 'Offset'),
      });
      const css = componentCss(design);
      if (p.type === 'tooltip') assert.match(css, / \.bubble::after/);
      assert.match(css, /6px 6px 0px 0px #7b64ffff/);
      assert.match(css, /@property --kit-/);
      assert.match(css, /feTurbulence/);
      assert.match(css, /72px 36px/);
      assert.doesNotMatch(css, /undefined|NaN/);
      for (const format of FORMATS) {
        const { text, files } = componentExport(design, format);
        assert.match(text, /mask-composite: exclude/);
        assert.match(text, /backdrop-filter: blur\(18px\)/);
        assert.ok(files['index.html'].includes(css));
      }
    }
  });
});
