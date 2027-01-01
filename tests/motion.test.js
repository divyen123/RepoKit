import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parse } from '@babel/parser';
import { CURVES, tunerFile } from '../src/core/assets/tuner.js';
import {
  dragClip, editFrame, frameLimits, insertFrame, lengthOf, MAX_FRAMES, MOTION_PRESETS, removeFrame, timeOf, timelineSpan,
} from '../src/core/assets/motion/timeline.js';
import { animationCode } from '../src/core/assets/motion/code.js';
import { motionCss } from '../src/core/assets/motion/styles.js';
import { PRESETS } from '../src/core/assets/components/catalog.js';
import { designFor, resetState, settings, updateDesign } from '../src/core/assets/components/design.js';
import { componentExport, FORMATS } from '../src/core/assets/components/export.js';
import { initialSurface } from '../src/core/assets/surfaces.js';

const preset = (kind) => MOTION_PRESETS.find((m) => m.kind === kind);
const jsx = (text) => parse(text, { sourceType: 'module', plugins: ['jsx', 'typescript'] });

describe('Motion timeline', () => {
  it('offers eleven distinct presets with valid, ordered keyframes and reusable easing curves', () => {
    assert.equal(new Set(MOTION_PRESETS.map((m) => m.kind)).size, 11);
    for (const m of MOTION_PRESETS) {
      assert.equal(m.frames[0].at, 0);
      assert.equal(m.frames.at(-1).at, 100);
      assert.ok(m.frames.every((f, i, list) => !i || f.at > list[i - 1].at));
      assert.ok(CURVES.some(([, values]) => values === m.points));
      assert.equal(timeOf(m, 100), m.delay + m.duration);
      assert.ok(timelineSpan(m) >= lengthOf(m));
    }
  });

  it('keeps clip trimming bounded, snaps edits to 10 ms and preserves the end on left trim', () => {
    const clip = { ...preset('rise'), delay: 200 };
    assert.deepEqual(dragClip(clip, 'move', 134), { delay: 330 });
    assert.deepEqual(dragClip(clip, 'move', -2000), { delay: 0 });
    assert.deepEqual(dragClip(clip, 'end', 8000), { duration: 5000 });
    assert.deepEqual(dragClip(clip, 'start', 1000), { delay: 800, duration: 100 });
    assert.deepEqual(dragClip(clip, 'start', -300), { delay: 0, duration: 900 });
    assert.deepEqual(dragClip({ ...clip, duration: 5000 }, 'start', -200), { delay: 200, duration: 5000 });
    assert.equal(clip.duration, 700);
  });

  it('inserts interpolated poses without crossing or deleting endpoints', () => {
    const original = preset('rise').frames;
    const frames = insertFrame(original, 25);
    assert.equal(frames[1].opacity, 25);
    assert.equal(frames[1].y, 42);
    assert.equal(original.length, 2);
    assert.deepEqual(frameLimits(frames, 1), [1, 99]);
    const next = editFrame(frames, 1, { at: 105, x: 22 });
    assert.equal(next[1].at, 99);
    assert.equal(next[1].x, 22);
    assert.equal(editFrame(next, 0, { at: 75 })[0].at, 0);
    assert.equal(removeFrame(next, 0), next);
    assert.equal(removeFrame(next, 2), next);
    assert.deepEqual(removeFrame(next, 1), original);
    let full = next;
    for (let i = 0; i <= MAX_FRAMES; i++) full = insertFrame(full, 0);
    assert.equal(full.length, MAX_FRAMES);
    assert.ok(full.every((f, i) => !i || full[i - 1].at < f.at));
  });

  it('includes stagger and repetitions in timeline length and export delays', () => {
    const m = { ...preset('stagger'), delay: 150, stagger: 220, repeat: 2 };
    assert.equal(lengthOf(m), 150 + 3 * m.duration + 440);
    assert.deepEqual(dragClip(m, 'stagger', 140), { stagger: 360 });
    const css = motionCss(m, '.item', 'multi');
    for (const ms of [150, 370, 590]) assert.ok(css.includes(`${ms}ms 3 `));
    assert.match(motionCss({ ...m, loop: true }, '.item', 'multi'), /590ms infinite/);
    assert.equal(lengthOf({ ...m, loop: true }), 150 + m.duration + 440);
  });
});

describe('Motion export', () => {
  it('keeps custom timing in CSS, HTML and both JSX formats for all presets', () => {
    for (const motion of MOTION_PRESETS) {
      const edited = { ...motion, delay: 250, duration: 740, points: [0.24, -0.4, 0.91, 1.1] };
      const files = animationCode(edited);
      assert.deepEqual(files.map(([format]) => format), ['CSS', 'HTML', 'React', 'Tailwind']);
      for (const [format, text] of files) {
        assert.match(text, /740ms cubic-bezier\(0.24, -0.4, 0.91, 1.1\) 250ms/);
        assert.match(text, /prefers-reduced-motion: no-preference/);
        assert.doesNotMatch(text, /\bNaN\b|var\(--seek/);
        if (format === 'HTML') {
          assert.equal(tunerFile('motion-' + motion.kind, format), `motion-${motion.kind}.html`);
          const script = text.match(/<script>([^]*?)<\/script>/);
          if (script) parse(script[1]);
        } else if (format !== 'CSS') jsx(text);
      }
    }
  });

  it('includes only required interactions and cleans up listeners on unmount', () => {
    const react = (kind) => animationCode(preset(kind))[2][1];
    assert.match(react('reveal'), /IntersectionObserver/);
    assert.match(react('reveal'), /observer.disconnect\(\)/);
    assert.match(react('magnet'), /--pull-x/);
    assert.match(react('magnet'), /removeEventListener\('pointermove'/);
    assert.match(react('pop'), /removeEventListener\('click'/);
    assert.match(react('leave'), /data-exiting=\{exiting\}/);
    assert.doesNotMatch(react('float'), /bindMotion/);
    assert.match(react('lift'), /:hover/);
  });

  it('isolates state edits, preserves other effects and exports actions on all 60 components', () => {
    for (const p of PRESETS) {
      let d = updateDesign(designFor(p), 'default', { motionEffect: preset('pop'), glassEffect: initialSurface('glass') });
      d = updateDesign(d, 'hover', { motionEffect: preset('magnet') });
      d = updateDesign(d, 'error', { motionEffect: preset('leave') });
      d = updateDesign(d, 'success', { motionEffect: preset('reveal') });
      assert.equal(settings(d, 'loading').motionEffect.kind, 'pop');
      assert.equal(settings(resetState(d, 'hover'), 'hover').motionEffect.kind, 'pop');
      for (const format of FORMATS) {
        const { text, files } = componentExport(d, format);
        assert.match(text, /backdrop-filter/);
        assert.match(text, /data-pull/);
        assert.match(text, /data-in-view/);
        assert.match(text, /data-exiting/);
        assert.match(files['index.html'], /function bindMotion/);
        if (format === 'TypeScript') jsx(text);
      }
    }
  });

  it('safely renders user text on the back of a card', () => {
    const flip = { ...preset('flip'), back: 'Ready? "Yes" </script><p>{{x}} & more' };
    const card = designFor(PRESETS.find((p) => p.type === 'card'));
    const design = updateDesign(card, 'default', { motionEffect: flip });
    for (const [format, text] of animationCode(flip)) {
      assert.doesNotMatch(text, /<\/script><p>/);
      if (format === 'React' || format === 'Tailwind') jsx(text);
    }
    for (const format of FORMATS) {
      const { text } = componentExport(design, format);
      assert.doesNotMatch(text, /<\/script><p>/);
      if (format === 'CSS') assert.doesNotMatch(text, /Ready/);
      if (format === 'TypeScript') jsx(text);
    }
  });
});
