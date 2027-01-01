import test from 'node:test';
import assert from 'node:assert/strict';
import { CALM, changeLevers, createChaos, leversFor } from '../src/core/helper/chaos.js';
import { changeField, fixtureError, playwrightFixture, readFixture } from '../src/core/helper/fixture.js';

const fixture = { method: 'GET', url: 'https://shop.test/api/products', body: '[{"name":"lamp"}]' };

test('edits JSON by exact paths without mutating siblings or traversing prototypes', () => {
  const body = changeField(fixture.body, ['0', 'name'], 'set', 'null');
  assert.equal(body, '[{"name":null}]');
  assert.equal(changeField(body, ['0'], 'remove'), '[]');
  assert.equal(readFixture(changeField(body, [], 'repeat')).length, 10);
  assert.equal(changeField('{"a.b":0}', ['a.b'], 'set', 'false'), '{"a.b":false}');
  assert.throws(() => changeField('{}', ['__proto__', 'field'], 'set', '1'));
  assert.throws(() => readFixture('['.repeat(32) + ']'.repeat(32)));
  assert.throws(() => readFixture(' '.repeat(100001)));
  assert.throws(() => readFixture('1e999'));
});

test('replaces matching responses without a fetch, leaves other methods and hosts alone and stops with a lever', async () => {
  const chaos = createChaos({}), req = { method: fixture.method, url: fixture.url + '?filter=new' };
  let count = 0;
  const send = async () => { count++; return new Response('real'); };
  chaos.set({ fixture });
  for (let n = 0; n < 2; n++) assert.equal(await (await chaos.handle(req, send)).text(), fixture.body);
  assert.equal(count, 0);
  assert.deepEqual(leversFor(req, chaos.levers), ['fixture']);
  for (const other of [{ ...req, method: 'POST' }, { ...req, url: 'https://other.test/api/products' }, { ...req, url: fixture.url + '/2' }]) {
    assert.equal(await (await chaos.handle(other, send)).text(), 'real');
  }
  assert.equal(count, 3);
  chaos.set(changeLevers(chaos.levers, { wait: 'slow' }));
  assert.equal(chaos.levers.fixture, undefined);
  assert.ok(fixtureError({ ...fixture, url: 'https://user:pass@shop.test/api/products' }));
  assert.deepEqual(changeLevers(CALM, { fixture: { ...fixture, body: 'bad' } }), CALM);
});

test('exported Playwright route preserves strings as inert response data', async () => {
  const mock = { ...fixture, body: JSON.stringify({ body: '"quotes" `${hello}`' }) };
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  let match, handler;
  await new AsyncFunction('page', playwrightFixture(mock))({ route: (m, fn) => { match = m; handler = fn; } });
  assert.ok(match(new URL(mock.url + '?x=1')));
  assert.equal(await handler({ request: () => ({ method: () => 'POST' }), fallback: () => 'skip' }), 'skip');
  assert.equal((await handler({ request: () => ({ method: () => 'GET' }), fulfill: (v) => v })).body, mock.body);
});
