import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findPreviewMatches } from '../src/core/previewSearch.js';

describe('preview search', () => {
  it('finds literal text without interpreting regular expression characters', () => {
    assert.deepEqual(findPreviewMatches(['a.b A.B', 'axb'], 'a.b'), [
      { lineIndex: 0, start: 0, end: 3 },
      { lineIndex: 0, start: 4, end: 7 },
    ]);
    assert.deepEqual(findPreviewMatches(['[x]'], '[x]'), [{ lineIndex: 0, start: 0, end: 3 }]);
  });

  it('preserves offsets and limits the number of matches', () => {
    assert.deepEqual(findPreviewMatches(['İx', 'Xx'], 'x', 2), [
      { lineIndex: 0, start: 1, end: 2 },
      { lineIndex: 1, start: 0, end: 1 },
    ]);
    assert.deepEqual(findPreviewMatches(['text'], '  '), []);
  });
});
