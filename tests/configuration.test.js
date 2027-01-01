import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXAMPLE_ANALYSIS } from '../src/data/outageExample.js';
import { buildTraceIndex } from '../src/core/impact/trace.js';
import { configurationLinks } from '../src/core/impact/configuration.js';
import { buildOutageMap } from '../src/core/outage/outageMap.js';
import { configurationImpact } from '../src/core/outage/configuration.js';

const index = buildTraceIndex(EXAMPLE_ANALYSIS.files);
const map = buildOutageMap(index);
const preview = (ids, overrides) => configurationImpact(map, configurationLinks(index, ids), overrides);

test('missing keys combine service failures and deduplicate routes and screens', () => {
  const report = preview(['env:DATABASE_URL', 'env:RESEND_API_KEY']);
  assert.deepEqual(report.keys.map((key) => key.services), [['PostgreSQL'], ['Resend']]);
  assert.equal(report.disabled.length, 2);
  assert.equal(report.routes.filter((r) => r.name === 'POST /api/orders').length, 1);
  assert.equal(report.screens.length, 5);
  assert.equal(report.screens.filter((s) => s.verdict === 'hides').length, 3);
});

test('fallback routes and direct references stay visible without invented outages', () => {
  const cached = preview(['env:REDIS_URL']);
  assert.equal(cached.routes[0].outcome, 'works');
  assert.equal(cached.screens[0].verdict, 'check');
  const only = preview(['env:RESEND_API_KEY'], new Map([['RESEND_API_KEY', '']]));
  assert.deepEqual(only.disabled, []);
  assert.equal(only.routes[0].outcome, 'check');
  assert.equal(only.screens[0].verdict, 'check');
  const changed = preview(['env:RESEND_API_KEY'], new Map([['RESEND_API_KEY', 'Stripe']]));
  assert.deepEqual(changed.disabled, ['Stripe']);
});

test('worker returns only names and locations, including for projects without an outage map', () => {
  const data = buildTraceIndex([{ path: '.env', content: 'API_URL=example-placeholder' },
    { path: 'src/App.jsx', content: 'export function App() { return <p>{process.env.API_URL}</p> }' }]);
  const links = configurationLinks(data, ['env:API_URL', 'env:unknown', 'column:skip']);
  assert.equal(links.length, 1);
  assert.deepEqual(links[0].uses, [{ path: 'src/App.jsx', line: 1 }]);
  const report = configurationImpact(buildOutageMap(data), links);
  assert.deepEqual(report.disabled, []);
  assert.doesNotMatch(JSON.stringify([links, report]), /example-placeholder|process.env/);
});
