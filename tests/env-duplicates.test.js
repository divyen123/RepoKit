import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEnvExample, buildEnvMatrix, envFilesFromRepo, groupEnvFiles } from '../src/core/envMatrix.js';

test('repeated keys show every original line while retaining only the last value in the matrix', () => {
  const matrix = buildEnvMatrix({
    staging: '# API_TOKEN=ignored\r\nAPI_TOKEN=old-value\r\n\r\nexport API_TOKEN="next-value"\r\nAPI_TOKEN=',
    production: 'API_TOKEN=other-value',
  });
  const [row] = matrix.rows;
  assert.equal(row.hasDuplicates, true);
  assert.equal(row.cells.staging.duplicateInFile, true);
  assert.equal(row.cells.staging.present, false);
  assert.deepEqual(row.cells.staging.definitions, [2, 4, 5].map((line) => ({ path: '.env.staging', line })));
  assert.deepEqual(row.cells.production.definitions, []);
  assert.doesNotMatch(JSON.stringify(row), /old-value|next-value/);
  assert.equal(matrix.summary.duplicateRows, 1);
  assert.equal(buildEnvExample([row]).split('API_TOKEN=').length, 2);
  assert.doesNotMatch(buildEnvExample([row]), /-value/);
});

test('a layered environment keeps real paths and line numbers, independently of other environments', () => {
  const sources = [
    { path: 'app/.env.local', content: '# local\nPORT=4567' },
    { path: 'app/.env', content: 'HOST=localhost\n\nPORT=1234\n' },
    { path: 'app/.env.staging', content: 'PORT=9999\nHOST=staging' },
  ];
  const files = Object.fromEntries(sources.map((source) => [source.path, source]));
  const matrix = buildEnvMatrix(envFilesFromRepo(files));
  const [host, port] = matrix.rows;
  assert.equal(host.hasDuplicates, false);
  assert.equal(port.cells.development.duplicateInFile, false);
  assert.equal(port.cells.development.value, '4567');
  assert.deepEqual(port.cells.development.definitions, [{ path: 'app/.env', line: 3 }, { path: 'app/.env.local', line: 2 }]);
  assert.equal(matrix.summary.duplicateRows, 1);
  const uploaded = buildEnvMatrix(groupEnvFiles(sources));
  assert.equal(uploaded.rows[1].cells.development.value, '1234', 'manual uploads preserve selection order');
});

test('duplicate counts are per key, even with identical values in multiple files', () => {
  const matrix = buildEnvMatrix({
    staging: 'PORT=80\nPORT=80', production: 'PORT=3000\nPORT=3000', development: { PORT: '1000' },
  });
  assert.equal(matrix.summary.duplicateRows, 1);
  assert.equal(matrix.rows[0].cells.development.duplicateInFile, false);
});
