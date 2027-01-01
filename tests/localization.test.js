import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleText } from '../src/core/page/localization.js';

test('synthetic translations leave indentation, punctuation-only labels and the original intact', () => {
  const before = '\n  Hello world  ';
  assert.equal(sampleText(before, 'original'), before);
  assert.match(sampleText(before, 'longer', 100), /^\n  Hello world extended.*  $/);
  assert.equal(sampleText(' 2025.00 ', 'arabic'), ' 2025.00 ');
  assert.match(sampleText('Welcome', 'arabic'), /\p{Script=Arabic}/u);
  assert.equal(sampleText('  ', 'unbroken'), '  ');
});

test('long labels are bounded and predictable across screens', () => {
  assert.equal(sampleText('Display name', 'username', 120).length, 120);
  assert.equal(sampleText('long sentence '.repeat(10), 'username', 40), 'long sentence '.repeat(10));
  const unbroken = sampleText('A label', 'unbroken', 10000);
  assert.equal(unbroken.length, 200);
  assert.doesNotMatch(unbroken, /\s/);
  assert.equal(sampleText('A label', 'unbroken', 32).length, 32);
});
