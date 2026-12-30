import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilm } from '../src/core/rehearsal/film.js';
import { findMigrationSets } from '../src/core/rehearsal/migrations.js';
import { rollbackDraft, simulateRollback } from '../src/core/rehearsal/rollback.js';

const start = "CREATE TABLE items(id int PRIMARY KEY, label text NOT NULL DEFAULT 'x');";
const change = 'ALTER TABLE items RENAME TO goods; ALTER TABLE goods RENAME COLUMN label TO title;';
const undo = 'ALTER TABLE goods RENAME COLUMN title TO label;\nALTER TABLE goods RENAME TO items;';
function run(up, down) {
  const film = buildFilm([{ sql: start }, { sql: up }]);
  return simulateRollback(film, film.scenes[1], down ?? rollbackDraft(film, film.scenes[1]).sql);
}

test('a reverse draft undoes renames in reverse order, isolated from later steps and the original film', () => {
  const film = buildFilm([{ sql: start }, { sql: change }, { sql: 'DROP TABLE goods;' }]);
  const original = structuredClone(film);
  const scene = film.scenes[1];
  assert.equal(rollbackDraft(film, scene).sql, undo);
  const result = simulateRollback(film, scene, undo);
  assert.equal(result.status, 'Schema matches');
  assert.equal(result.reverse.length, 2);
  assert.deepEqual(result.counts, Array(3).fill({ tables: 1, columns: 2 }));
  assert.deepEqual(film, original);
});

test('only the matching reverse file is paired, never played as another migration', () => {
  for (const [up, down] of [['1.up.sql', '1.down.sql'], ['up.sql', 'down.sql'], ['migration.sql', 'down.sql'], ['V1__a.sql', 'U1__a.sql'], ['1.sql', '1.rollback.sql']]) {
    const [set] = findMigrationSets({ [up]: { content: start }, [down]: { content: 'DROP TABLE items;' }, 'other.down.sql': { content: 'wrong' } });
    assert.equal(set.migrations.length, 1);
    const film = buildFilm(set.migrations);
    assert.deepEqual(rollbackDraft(film, film.scenes[0]), { sql: 'DROP TABLE items;', path: down });
    assert.equal(film.frames.at(-1).tables.length, 1);
  }
});

test('inline down SQL is separate from the forward steps and takes precedence over suggestions', () => {
  for (const marker of ['-- +goose Down', '-- +migrate Down', '-- migrate:down']) {
    const sql = [change, marker, '-- verify', undo].join('\r\n');
    const film = buildFilm([{ sql: start }, { sql }]);
    assert.equal(film.frames.at(-1).tables[0].name, 'goods');
    assert.equal(rollbackDraft(film, film.scenes[1]).sql, '-- verify\n' + undo);
    assert.equal(simulateRollback(film, film.scenes[1], sql).status, 'Schema matches');
  }
});

test('incomplete reversals name extra and missing objects and compare column definitions', () => {
  const partial = run(change, 'ALTER TABLE goods RENAME TO items;');
  assert.equal(partial.status, 'Incomplete rollback');
  assert.deepEqual(partial.differences, ['Missing column items.label', 'Extra column items.title']);
  const result = run('ALTER TABLE items DROP COLUMN label;', 'ALTER TABLE items ADD COLUMN label int;');
  for (const field of ['type', 'nullable', 'default']) assert.ok(result.differences.some((d) => d.includes(field)));
  assert.ok(run('DROP TABLE items;', 'SELECT 1;').differences.includes('Missing table items'));
});

test('restoring the definition cannot restore dropped data or reverse writes', () => {
  const drop = 'ALTER TABLE items DROP COLUMN label;';
  const film = buildFilm([{ sql: start }, { sql: drop }]);
  assert.equal(rollbackDraft(film, film.scenes[1]).sql, '');
  const result = run(drop, "ALTER TABLE items ADD COLUMN label text NOT NULL DEFAULT 'x';");
  assert.equal(result.status, 'Schema matches with data risks');
  assert.match(result.risks[0], /items.label/);
  assert.match(run('DROP TABLE items;', start).risks[0], /all its rows/);
  assert.match(run('ALTER TABLE items ADD COLUMN score int;').risks[0], /Rollback .*score/);
  assert.match(run('ALTER TABLE items ALTER COLUMN id TYPE bigint;', 'ALTER TABLE items ALTER COLUMN id TYPE int;').risks[0], /Converting/);
  assert.match(run('DELETE FROM items; ' + change, undo).risks[0], /DELETE/);
});

test('invalid and unmodeled statements cannot report a clean reversal', () => {
  const blocked = run(change, 'ALTER TABLE goods DROP COLUMN absent;');
  assert.equal(blocked.status, 'Simulation blocked');
  assert.match(blocked.errors[0], /absent/);
  assert.equal(run(change, undo + ' SELECT 1;').status, 'Review required');
  assert.equal(run(change, undo + ' ALTER TABLE items ENABLE TRIGGER ALL;').status, 'Review required');
  assert.ok(run(change, '').warnings.length);
});
