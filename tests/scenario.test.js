import { it } from 'node:test';
import assert from 'node:assert/strict';
import { CALM, changeLevers, createChaos, leversFor } from '../src/core/helper/chaos.js';
import { defaultScenario, scenarioError, scenarioResults, stepFor } from '../src/core/helper/scenario.js';

const request = (path = '/api/weather', method = 'GET') => ({ url: 'https://example.test' + path, method });
const plan = () => ({ ...defaultScenario(), index: 0, id: 17 });
it('advances exactly once per matching method and path even when requests overlap', async () => {
  let sent = 0;
  const chaos = createChaos({}), run = plan();
  const send = () => { sent++; return Promise.resolve(new Response('OK')); };
  chaos.set({ scenario: run });
  for (const other of [request('/api/weather/log'), request('/api/weather', 'POST')]) {
    assert.deepEqual(leversFor(other, chaos.levers), []);
    assert.equal((await chaos.handle(other, send)).status, 200);
  }
  const calls = [request('/api/weather?units=c'), request(), request()];
  const promises = calls.map((call) => chaos.handle(call, send));
  assert.deepEqual(chaos.levers, CALM);
  const responses = await Promise.all(promises);
  assert.deepEqual(responses.map((r) => r.status), [429, 503, 200]);
  assert.equal(responses[0].headers.get('retry-after'), '3');
  assert.equal(sent, 3);
  assert.deepEqual(calls.map((c) => c.scenario.index), [0, 1, 2]);
  assert.equal((await chaos.handle(request(), send)).status, 200);
});
it('supports delays and offline responses, rejects malformed steps and cancels when a lever changes', async () => {
  const run = { ...plan(), steps: [{ ...stepFor('offline'), delay: 700 }, stepFor('pass')] };
  const times = [];
  const chaos = createChaos({ timer: (done, ms) => { times.push(ms); done(); }, fail: () => { throw Error('offline'); } });
  chaos.set({ scenario: run });
  await assert.rejects(chaos.handle(request(), () => assert.fail('unexpected server call')), /offline/);
  assert.deepEqual(times, [700]);
  assert.deepEqual(changeLevers(chaos.levers, { answer: 'once' }), { ...CALM, answer: 'once' });
  assert.deepEqual(changeLevers(chaos.levers, CALM), CALM);
  for (const invalid of [{ path: '/' + '/host' }, { path: '/a?key=abc' }, { steps: [] }, { steps: [stepFor('bad')] }, { steps: [{ ...stepFor('pass'), delay: -1 }] }]) {
    assert.ok(scenarioError({ ...run, ...invalid }));
  }
});
it('separates early retries, overlapping writes, normal responses and visible changes', () => {
  const run = plan(), first = { ...request('/api/weather', 'POST'), scenario: { id: 17, index: 0 }, status: 429, sentAt: 0, endAt: 50 };
  const second = { ...first, scenario: { id: 17, index: 1 }, sentAt: 70, endAt: 100, status: 503 };
  const third = { ...second, scenario: { id: 17, index: 2 }, sentAt: 99, status: 200, after: { isSeen: false } };
  const results = scenarioResults(run, [first, second, third]);
  assert.match(results[1].notes, /Earlier than Retry-After.*Repeated write/);
  assert.match(results[2].notes, /Overlapping.*success.*No visible/);
  assert.match(scenarioResults(run, [first, { ...second, sentAt: 3050 }])[1].notes, /respected/);
});
