import assert from 'node:assert/strict';
import test from 'node:test';
import { compareRenderings, countFindings, readRendering, renderingNotes } from '../src/core/page/rendering.js';

const button = { tag: 'button', order: 1, x: 20, y: 12, w: 120, h: 34 };
const sample = {
  width: 820, height: 1180, available: 820, pageWidth: 820, pageHeight: 1180,
  styles: 2, failedStyles: 0, unreadable: 0, fonts: 1, failedFonts: 0, pendingFonts: 0,
  images: 2, failedImages: 0, pendingImages: 0, controls: 1, emptyRoots: 0, moving: 0, resources: 0, shadow: 0,
  parts: [button], findings: countFindings([]),
};

test('rendering messages retain only anonymous, bounded measurements and known finding counts', () => {
  const findings = countFindings([{ kind: 'past', selector: '#private' }, { kind: 'past' }, { kind: 'clip' }]);
  assert.equal(findings.past, 2);
  assert.equal(findings.clip, 1);
  assert.deepEqual(readRendering({ ...sample, url: 'private', parts: [{ ...button, text: 'private' }],
    findings: { ...findings, private: 1 } }), { ...sample, findings });
  for (const invalid of [{ width: 0 }, { height: Infinity }, { styles: -1 }, { pendingImages: 3 },
    { failedFonts: 1, pendingFonts: 1 }, { findings: {} }, { findings: { ...findings, past: NaN } },
    { parts: Array(81).fill(button) }, { parts: [button, button] }, { parts: [{ ...button, tag: 'private' }] },
    { parts: [{ ...button, x: NaN }] }, { parts: [{ ...button, h: -1 }] }]) {
    assert.equal(readRendering({ ...sample, ...invalid }), null);
  }
});

test('missing imports and incomplete app states qualify the preview even when no geometry issue is found', () => {
  assert.deepEqual(renderingNotes(sample, {}, 820, 1180), []);
  const notes = renderingNotes({ ...sample, emptyRoots: 1, moving: 1, failedFonts: 1, pendingImages: 1 }, {
    missing: ['private.css?token', 'private.css?token', 'a.PNG', 'font.woff2#private'],
    withoutScripts: true, errors: ['private error'],
  }, 390, 844).join('\n');
  for (const expected of ['Missing stylesheets · 1', 'Missing images · 1', 'Missing fonts · 1', 'app root',
    'Scripts are disabled', 'viewport differs', 'Animations', 'Font faces', 'Still loading', 'Project errors']) {
    assert.ok(notes.includes(expected), expected);
  }
  assert.doesNotMatch(notes, /private|token/);
});

test('comparison requires the same viewport and ignores changes up to one CSS pixel', () => {
  assert.equal(compareRenderings(sample, null), null);
  assert.equal(compareRenderings(sample, { ...sample, width: 819 }), null);
  assert.equal(compareRenderings(sample, { ...sample, height: 1181 }), null);
  assert.deepEqual(compareRenderings(sample, { ...sample, parts: [{ ...button, x: 21 }] }), []);
  const preview = { ...sample, parts: [button, { ...button, tag: 'img' }] };
  const live = { ...sample, parts: [{ ...button, x: -8, w: 150 }, { ...button, order: 2 }] };
  assert.deepEqual(compareRenderings(preview, live), [
    { target: 'button 1', text: 'x 20 → -8px · w 120 → 150px' },
    { target: 'img 1', text: 'Only in the preview' },
    { target: 'button 2', text: 'Only in the running app' },
  ]);
});
