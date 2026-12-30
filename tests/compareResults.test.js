import test from 'node:test';
import assert from 'node:assert/strict';
import { compareResults, resultKeys } from '../src/core/compareResults.js';

test('identifies edits by typed id regardless of order and reports only the fields that changed', () => {
  const before = [{ id: 1, name: 'A' }, { id: 2, old: null, value: [1, 2] }, { id: 3 }];
  const after = [{ id: 3 }, { id: 2, value: [2, 1], next: false }, { id: '1' }];
  assert.deepEqual(resultKeys(before, after), ['id']);
  const { changes, same } = compareResults(before, after, 'id');
  assert.equal(same, 1);
  assert.deepEqual(changes, [
    { kind: 'changed', before: before[1], after: after[1], fields: ['old', 'value', 'next'] },
    { kind: 'added', after: after[2] }, { kind: 'removed', before: before[0] },
  ]);
});

test('counts duplicate rows without guessing identities for a join or projection', () => {
  const a = { id: 1, name: null }, b = { name: null, id: 1 };
  assert.deepEqual(resultKeys([a, b], [a]), []);
  assert.deepEqual(compareResults([a, b], [b], 'id'), { key: '', changes: [{ kind: 'removed', before: a }], same: 1 });
  assert.deepEqual(compareResults([], []), { key: '', changes: [], same: 0 });
  assert.equal(compareResults([], [a]).changes.length, 1);
});

test('compares nested documents with structured ids and safely handles special field names', () => {
  const before = [JSON.parse('{"_id":{"$oid":"1"},"a":{"y":1,"x":2},"__proto__":3}')];
  const after = [{ _id: { $oid: '1' }, a: { x: 2, y: 1 } }];
  assert.deepEqual(compareResults(before, after, '_id').changes[0].fields, ['__proto__']);
  assert.deepEqual(resultKeys([{ id: null }], [{ id: 2 }]), []);
  assert.equal(compareResults(before, before, '_id').same, 1);
});
