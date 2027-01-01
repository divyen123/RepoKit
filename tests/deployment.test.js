import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFilm } from '../src/core/rehearsal/film.js';
import { deploymentInputs, deploymentReport } from '../src/core/rehearsal/deployment.js';

const filmFor = (sql) => buildFilm([{ sql: 'CREATE TABLE users (id serial PRIMARY KEY, name text NOT NULL);' }, { sql }]);
test('test both releases against both migration boundaries without editing the film', () => {
  const film = filmFor('ALTER TABLE users RENAME COLUMN name TO full_name;');
  const inputs = deploymentInputs(film, 1);
  assert.match(inputs.old, /users.name/);
  assert.match(inputs.next, /users.full_name/);
  const check = (changes) => deploymentReport(film, 1, { ...inputs, ...changes });
  assert.deepEqual(check().checks.map((c) => c.status), ['Fits', 'Blocked', 'Blocked', 'Fits']);
  assert.match(check().advice, /Neither/);
  assert.match(check({ old: 'users.id' }).advice, /Migrate first/);
  assert.match(check({ next: 'users.id' }).advice, /Deploy the new app first/);
  assert.match(check({ old: 'users.id', next: 'public.users.id' }).advice, /Both orders/);
  assert.equal(check({ old: '' }).checks[0].status, 'No requirements');
  assert.equal(check({ next: 'not a column' }).checks[3].status, 'Review');
});
test('inserts distinguish required additions, serial identifiers and defaults', () => {
  const inputs = { old: 'INSERT users(name)', next: 'INSERT users(name, email)' };
  const check = (suffix) => deploymentReport(filmFor('ALTER TABLE users ADD COLUMN email text NOT NULL ' + suffix + ';'), 1, inputs);
  assert.deepEqual(check('').checks[1].issues, ['Insert omits required users.email']);
  assert.equal(check("DEFAULT 'pending'").checks[1].status, 'Fits');
  assert.ok(check('').notes.length);
});
test('a type change needs manual review, a missing table blocks the app', () => {
  const film = filmFor('ALTER TABLE users ALTER COLUMN name TYPE varchar(200);');
  assert.equal(deploymentReport(film, 1, { old: 'users.name', next: 'users.name' }).checks[1].status, 'Review');
  assert.equal(deploymentReport(film, 1, { old: 'missing.*', next: 'users.*' }).checks[0].status, 'Blocked');
});
