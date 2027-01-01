import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareContracts, contractReport } from '../src/core/impact/contracts.js';
import { projectEndpoints } from '../src/core/impact/endpoints.js';
import { buildTraceIndex } from '../src/core/impact/trace.js';
import { EXAMPLE_ANALYSIS } from '../src/data/outageExample.js';

function spec(properties, required = false, path = '/api/products', items = { $ref: '#/components/schemas/Item' }) {
  const schema = { type: 'array', items };
  const get = { parameters: [{ name: 'page', in: 'query', required, schema: { type: 'number' } }],
    responses: { 200: { content: { 'application/json': { schema } } } } };
  return JSON.stringify({ openapi: '3.0.0', paths: { [path]: { get } }, components: { schemas: { Item: { type: 'object', properties } } } });
}

test('finds nested API changes and reports project consumers without sample values', () => {
  const diff = compareContracts(spec({ title: { type: 'string', example: 'private' }, price: { type: 'number' } }), spec({ price: { type: 'string' } }, true));
  assert.deepEqual(diff.changes.map((c) => c.reason), ['Now required', 'Response removed', 'number → string']);
  const endpoints = projectEndpoints(buildTraceIndex(EXAMPLE_ANALYSIS.files));
  const report = contractReport(diff, endpoints);
  assert.deepEqual(report.changes[0].locations, ['GET /api/products']);
  assert.deepEqual(endpoints.find((e) => e.name === 'GET /api/products').screens, ['src/pages/Products.jsx']);
  assert.doesNotMatch(JSON.stringify(report), /private|function |process.env/);
});

test('compares operations by method and parameterized path and keeps client-only requests', () => {
  assert.deepEqual(compareContracts(spec({}, false, '/p/{id}'), spec({}, false, '/p/{other}')).changes, []);
  const diff = compareContracts(spec({}, false, '/p/{id}'), spec({}));
  assert.equal(diff.changes[0].reason, 'Endpoint removed');
  const endpoints = projectEndpoints(buildTraceIndex([{ path: 'client.js', content: 'fetch("/p/1?key=private")' }]));
  assert.deepEqual(contractReport(diff, endpoints).changes[0].locations, ['GET /p/1']);
  assert.doesNotMatch(JSON.stringify(endpoints), /private/);
});

test('rejects invalid, external and oversized sources and warns on recursive schemas', () => {
  assert.match(compareContracts('bad', spec({})).error, /valid JSON/);
  assert.match(compareContracts(spec({}), spec({}, false, '/a', { $ref: 'https://example.com' })).error, /local/);
  assert.match(compareContracts(spec({}), ' '.repeat(512001)).error, /500 KB/);
  const recursive = spec({ self: { $ref: '#/components/schemas/Item' } });
  assert.match(compareContracts(recursive, recursive).notes[0], /Recursive/);
});
