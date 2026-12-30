import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectGrowthTable } from '../src/core/growth/inspect.js';
import { buildScopePlan, readScopeFile, saveStartingPoint, scopeFromImpact, scopeSection, writeScopeFile } from '../src/core/handoff/scope.js';
import { bugSearch } from '../src/core/helper/report.js';
import { outagePreset } from '../src/core/outage/chaos.js';
import { buildFilm } from '../src/core/rehearsal/film.js';
import { renamePreview } from '../src/core/rehearsal/rename.js';
import { rollbackDraft, simulateRollback } from '../src/core/rehearsal/rollback.js';

test('failure presets limit the filter to a fixed path and omit parameters and credentials', () => {
  const route = { address: 'https://api.local/orders/:id?token=private' };
  assert.deepEqual(outagePreset(route, 'reply'), { only: '/orders/', label: '500 once', change: { answer: 'once' } });
  assert.equal(outagePreset({ address: '/items/[id]' }, 'down').change.answer, 'offline');
  assert.equal(outagePreset({ address: '/items/*' }, 'hang').change.wait, 'timeout');
  for (const address of ['', '/', '/:id', '*', 'https://example.org/']) assert.equal(outagePreset({ address }, 'reply'), null);
  assert.equal(outagePreset(route, 'works'), null);
});

test('a PostgreSQL rename uses the current schema, quotes identifiers and avoids a conflicting name', () => {
  const table = { name: 'Order Rows', schema: 'store', columns: [{ name: 'id', type: 'int' }, { name: 'id_new', type: 'text' }] };
  const preview = renamePreview({ tables: [table] }, table, table.columns[0]);
  assert.equal(preview.draft, 'ALTER TABLE store."Order Rows" RENAME COLUMN id TO id_new_new;');
  const film = buildFilm([{ title: 'Start', sql: preview.migrations[0].sql }, { title: 'Draft', sql: preview.draft }]);
  assert.equal(film.frames.at(-1).tables[0].columns[0].name, 'id_new_new');
  assert.equal(simulateRollback(film, film.scenes[1], rollbackDraft(film, film.scenes[1]).sql).status, 'Schema matches');
  const ddl = 'CREATE TABLE store."Order Rows" (id int primary key);';
  assert.equal(renamePreview({ ddl }, table, table.columns[0]).migrations[0].sql, ddl);
});

test('live rename previews only contain structural metadata', () => {
  const table = { schema: 'public', name: 'clients', comment: 'private', columns: [{ name: 'id', type: 'int', defaultValue: 'private' }] };
  const preview = renamePreview({ tables: [table], connectionId: 'private' }, table, table.columns[0]);
  assert.doesNotMatch(JSON.stringify(preview), /private/);
  assert.match(preview.migrations[0].sql, /CREATE TABLE clients/);
});

test('a Growth Lab snapshot includes incoming and outgoing neighbors and leaves the source unchanged', () => {
  const make = (id, to) => ({
    id, name: id, known: true, columns: [{ name: 'id', type: 'int' }], indexes: [{ primary: true, columns: ['id'] }],
    foreignKeys: to ? [{ columns: ['id'], to }] : [],
  });
  const tables = [make('orders', 'buyers'), make('items', 'orders'), make('buyers', 'cities'), make('cities')];
  const copy = structuredClone(tables);
  const result = inspectGrowthTable(tables, tables[0], { path: 'orders.js', line: 3 });
  assert.deepEqual(result.tables.map((t) => t.id), ['orders', 'buyers', 'items']);
  assert.equal(result.relations.length, 2);
  assert.ok(result.tables[0].columns[0].primaryKey && result.tables[0].columns[0].foreignKey);
  assert.deepEqual(tables, copy);
});

test('bug search prefers project locations and omits unrelated or ambiguous evidence', () => {
  const report = {
    file: 'D:\\work\\src\\Price.vue?token=private', parents: [{ file: 'Frame.vue' }, { file: 'main.js' }],
    component: 'Price', selector: '.amount', page: { url: 'private' }, html: 'private', picture: 'private',
    errors: [{ text: 'private' }], requests: [{ body: 'private' }], details: { steps: 'private' },
  };
  const result = bugSearch(report, { 'src/Price.vue': {}, 'src/Frame.vue': {}, 'a/main.js': {}, 'b/main.js': {} });
  assert.deepEqual(result.paths, ['src/Price.vue', 'src/Frame.vue']);
  assert.match(result.task, /Price.*\.amount/);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test('the saved handoff retains change-specific instructions and test suggestions', () => {
  const path = 'src/order.js';
  const sent = scopeFromImpact({ targets: [path], scenario: 'rename', findings: [{ path, relationship: 'target' }] },
    { guidance: 'Review imports.', tests: ['order.test.js'], commands: [{ command: 'npm run build', manifest: 'package.json' }] });
  const plan = buildScopePlan({ sent });
  const start = saveStartingPoint({ repository: 'shop', files: { [path]: { path, content: 'private' } }, plan });
  const restored = readScopeFile(writeScopeFile(start)).start.plan;
  const section = scopeSection(restored);
  assert.match(section, /file rename for src\/order.js/);
  assert.match(section, /Review imports/);
  assert.match(section, /order.test.js/);
  assert.match(section, /npm run build/);
  assert.doesNotMatch(section, /private/);
  assert.deepEqual(restored, start.plan);
});
