import assert from 'node:assert/strict';
import { it } from 'node:test';
import { accessibilityReview } from '../src/core/page/accessibility.js';

const control = (id, props) => ({ id, name: id, kind: 'button', tab: 0, interactive: true, ...props });

it('sorts focus stops by positive tabindex then document order, treating a radio group as a single stop', () => {
  const radio = { kind: 'radio', group: 'colour' };
  const { order, issues } = accessibilityReview([
    control('first'), control('off', { disabled: true }), control('low', { tab: 2, top: 500 }),
    control('red', radio), control('blue', { ...radio, checked: true }), control('high', { tab: 1 }),
    control('menu', { tab: -1, composite: true }), control('last', { tab: 2, bottom: 30 }),
  ], []);
  assert.deepEqual(order.map((r) => r.id), ['high', 'low', 'last', 'first', 'blue']);
  assert.equal(issues.filter((item) => item.title.includes('Positive')).length, 3);
  assert.equal(issues.at(-1).title, 'Focus jumps up after stop 2');
});

it('distinguishes decorative images, inaccessible controls and contrast findings', () => {
  const image = { kind: 'img', interactive: false, name: '', tab: -1 };
  const review = accessibilityReview([control('art', image), control('photo', { ...image, needsAlt: true }),
    control('input', { name: '' }), control('widget', { tab: -1 }), control('invisible', { hidden: true }),
  ], [{ id: 'words' }], true);
  assert.deepEqual(review.issues.map((r) => r.id), ['photo', 'input', 'widget', 'invisible', 'words']);
  assert.equal(review.limited, true);
});
