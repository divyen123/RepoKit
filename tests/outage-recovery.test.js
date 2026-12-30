import assert from 'node:assert/strict';
import test from 'node:test';
import { recoveryOptions, switchOff } from '../src/core/outage/switchOff.js';

const end = (screen, verdict = 'hides') => ({ screens: [screen], verdict });
const shop = {
  parts: ['server', 'mail', 'db'].map((id) => ({ id })),
  screens: ['Orders', 'Checkout', 'Help'].map((id) => ({ id })),
  routes: [{ id: 'orders', breaks: { db: { how: 'reply' } } }],
  requests: [
    { routes: ['orders'], screens: ['Orders'], ends: { silence: [end('Orders')], reply: [end('Orders', 'shows')] } },
  ],
  direct: [
    { part: 'mail', ends: [end('Checkout')] },
    { part: 'db', ends: [end('Checkout', 'unsure'), end('Orders'), end('Orders')] },
  ],
};

test('rank switches by fully recovered screens, counting each screen once', () => {
  const off = ['mail', 'db'], before = switchOff(shop, off);
  const [first, second] = recoveryOptions(shop, off, before);
  assert.equal(first.part.id, 'db');
  assert.deepEqual(first.restored, [shop.screens[0]]);
  assert.deepEqual(first.affected, [shop.screens[1]]);
  assert.equal(second.part.id, 'mail');
  assert.deepEqual(second.restored, []);
  assert.deepEqual(before, switchOff(shop, off));
  assert.deepEqual(off, ['mail', 'db']);
});

test('turning the server back on can reveal a failed database, including when the user gets a message', () => {
  const map = { ...shop, direct: [] };
  const off = ['db', 'server'];
  assert.equal(switchOff(map, ['db']).screens.get('Orders').state, 'shows');
  const choices = recoveryOptions(map, off);
  assert.deepEqual(choices.map(({ part }) => part.id), ['server', 'db']);
  assert.ok(choices.every(({ restored, affected }) => !restored.length && affected[0].id === 'Orders'));
});

test('skip recovery advice without multiple failed parts and affected screens', () => {
  assert.deepEqual(recoveryOptions(shop, ['db']), []);
  assert.deepEqual(recoveryOptions({ ...shop, direct: [], requests: [] }, ['db', 'mail']), []);
});
