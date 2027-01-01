import assert from 'node:assert/strict';
import test from 'node:test';
import { envSources, resolveEnvironment } from '../src/core/envResolution.js';
import { envFilesFromRepo } from '../src/core/envMatrix.js';

const files = envSources(envFilesFromRepo({
  '.env': { content: 'PORT=11111\nPORT=22222\nVITE_API_KEY=never-export\nMULTILINE="abc\nPRIVATE_ROW=234\nend"\nEMPTY=' },
  '.env.local': { content: 'PORT=33333' },
  '.env.production': { content: 'PORT=44444\nNEXT_PUBLIC_NAME=never-export' },
  '.env.staging.local': { content: 'PORT=55555' },
}));
const row = (result, key) => result.rows.find((r) => r.key === key);
const winners = (result) => row(result, 'PORT').chains.map((chain) => chain.at(-1)?.file);

test('Vite and Next.js have distinct file priorities, prefixes and frozen builds', () => {
  const vite = resolveEnvironment(files, { framework: 'vite' });
  const next = resolveEnvironment(files, { framework: 'next' });
  assert.deepEqual(winners(vite), ['.env.local', '.env.production', '.env.production']);
  assert.deepEqual(winners(next), ['.env.local', '.env.local', '.env.local']);
  assert.deepEqual(row(vite, 'PORT').chains[0].map((d) => d.line), [1, 2, 1]);
  assert.equal(row(vite, 'VITE_API_KEY').risk, true);
  assert.equal(row(next, 'VITE_API_KEY').client, false);
  assert.equal(row(next, 'NEXT_PUBLIC_NAME').client, true);
  assert.deepEqual(winners(resolveEnvironment(files, { framework: 'vite', mode: 'staging' })), ['.env.local', '.env.staging.local', '.env.staging.local']);
  assert.doesNotMatch(JSON.stringify([files, vite, next]), /never-export|11111|22222|33333|44444|55555|PRIVATE_ROW/);
});

test('Node uses only the ordered list supplied for each command', () => {
  const report = resolveEnvironment(files, { framework: 'node', flags: [[], ['.env.production', '.env'], ['.env', '.env.production']] });
  assert.deepEqual(winners(report), [undefined, '.env', '.env.production']);
  assert.equal(row(report, 'PORT').chains[1].at(-1).line, 2);
  assert.equal(row(report, 'VITE_API_KEY').client, false);
  assert.equal(row(report, 'PORT').unused, false);
});

test('usage checks distinguish absent, empty and unreferenced keys and exclude framework defaults', () => {
  const targets = ['ABSENT', 'EMPTY', 'PORT', 'NODE_ENV', 'MODE'].map((label) => ({ kind: 'env', label, uses: 2 }));
  const result = resolveEnvironment(files, { framework: 'vite', targets });
  assert.deepEqual(result.rows.filter((r) => r.missing).map((r) => r.key), ['ABSENT', 'EMPTY']);
  assert.equal(row(result, 'PORT').used, 2);
  assert.equal(row(result, 'MULTILINE').unused, true);
  assert.equal(envSources({ development: 'HELLO=abc' })[0].name, '.env.development');
  assert.equal(envSources({ development: [{ path: 'web/.env', content: '' }] })[0].folder, 'web');
});
