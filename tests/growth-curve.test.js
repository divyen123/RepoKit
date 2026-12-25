import assert from 'node:assert/strict';
import test from 'node:test';
import { curveOf, heightAt, heightOf, isSameCurve, linePath, placeOf, rowsAt, TICKS, topOf } from '../src/core/growth/curve.js';
import { createEstimator, levelBy, MAX_ROWS } from '../src/core/growth/estimate.js';
import { findFixes } from '../src/core/growth/fixes.js';
import { buildGrowthModel } from '../src/core/growth/model.js';
import { choice, loopsIn, prune, stepsIn } from '../src/core/growth/plan.js';
import { overview } from '../src/core/growth/overview.js';
import { contextOf, explainStep, fixEffect, harmlessSteps, otherLoad, verdict } from '../src/core/growth/words.js';
import { GROWTH_SAMPLE } from '../src/data/growthSample.js';

const model = buildGrowthModel(GROWTH_SAMPLE.files), estimate = createEstimator(model);
const route = (name) => model.routes.find((item) => `${item.method} ${item.path}` === name);

test('a plan forgets what does not matter', () => {
  const plan = [{ step: 0 }, { loop: { fixed: 2 }, body: [{ step: 1 }, { loop: { fixed: 3 }, body: [{ step: 2 }] }] }, { either: [[{ step: 3 }], [{ step: 4 }]] }, { either: [[{ step: 5 }], [{ step: 6 }]], fails: true }];
  assert.deepEqual([stepsIn(plan), loopsIn(plan).map((node) => node.loop.fixed)], [[0, 1, 2, 3, 4, 5, 6], [2, 3]]);
  assert.deepEqual(prune(plan, new Set([0, 1, 4])), [{ step: 0 }, { loop: { fixed: 2 }, body: [{ step: 1 }] }, { step: 4 }]);
  // What runs after a failure stays marked, even when nothing else is left.
  assert.deepEqual(prune(plan, new Set([6])), [{ either: [[], [{ step: 6 }]], fails: true }]);
  assert.deepEqual([choice([[], [{ step: 1 }]]), choice([[], []]), choice([[{ step: 1 }], []], true)], [[{ step: 1 }], [], [{ step: 1 }]]);
});

test('the scale runs from a hundred rows to a million', () => {
  assert.deepEqual([0, 0.25, 0.5, 0.75, 1].map(rowsAt), [100, 1000, 10_000, 100_000, 1_000_000]);
  assert.deepEqual([-1, 2].map(rowsAt), [100, 1_000_000]);
  assert.deepEqual([0.03, 0.6, 0.93].map(rowsAt), [130, 25_000, 520_000], 'two digits are enough');
  for (const rows of [100, 130, 9900, 520_000, 1_000_000]) assert.equal(rowsAt(placeOf(rows)), rows);
  assert.equal(TICKS.length, 37);
  assert.deepEqual(TICKS.filter((tick) => tick.size === 2).map((tick) => rowsAt(tick.place)), [100, 1000, 10_000, 100_000, 1_000_000]);
  assert.deepEqual(TICKS.slice(0, 11).map((tick) => rowsAt(tick.place)), [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 2000]);
});

test('a curve knows where its route gets heavier', () => {
  const search = curveOf(estimate, route('GET /api/products/search'));
  assert.deepEqual(search.turns.map((turn) => turn.level), [0, 1, 2]);
  assert.deepEqual(search.turns.slice(1).map((turn) => rowsAt(turn.place)), [1000, 100_000], 'it reads every row, so it turns at the limits of a level');
  assert.equal(search.heavyFrom, 100_000);
  const list = curveOf(estimate, route('GET /api/products'));
  assert.deepEqual([list.turns.length, list.heavyFrom, list.points.at(-1).read], [1, null, 24]);
  // Every turn lies where the estimate really changes.
  for (const item of model.routes) for (const [i, turn] of curveOf(estimate, item).turns.entries()) {
    if (i) assert.notEqual(estimate(item, 100 * 10 ** (4 * (turn.place - 0.001))).level, turn.level, item.path);
    assert.equal(estimate(item, 100 * 10 ** (4 * (turn.place + 0.0005))).level, turn.level, item.path);
  }
});

test('lanes share one height, and a dot sits on its line', () => {
  const curves = model.routes.map((item) => curveOf(estimate, item)), top = topOf(curves);
  assert.equal(Math.round(top), 21_000_001);
  assert.equal(topOf([{ points: [{ read: 50 }] }]), MAX_ROWS);
  assert.equal(topOf([{ points: [{ read: 1e14 }] }]), 1e9);
  assert.deepEqual([heightOf(0, top), heightOf(top, top), heightOf(1e12, top)], [0, 1, 1]);
  for (const curve of curves) {
    const path = linePath(curve, top);
    assert.match(path, /^M0 [\d.]+(?:L[\d.]+ [\d.]+){32}$/);
    assert.ok(Math.abs(heightAt(curve, 1, top) - heightOf(curve.points.at(-1).read, top)) < 1e-9);
    assert.ok(Math.abs(heightAt(curve, 0.5, top) - heightOf(curve.points[16].read, top)) < 1e-9);
  }
});

test('the page starts with every route in order, and what helps', () => {
  const { lanes, top, unseen, fixes } = overview(model);
  assert.deepEqual(lanes.map((lane) => `${lane.route.method} ${lane.route.path}`), ['GET /api/orders', 'DELETE /api/admin/customers/:id', 'GET /api/admin/customers', 'GET /api/products/search', 'GET /api/products/:id', 'GET /api/admin/orders', 'GET /api/products', 'POST /api/orders']);
  assert.match(lanes[0].words, /^get \/api\/orders \S+orders\.js .*\border_items\b/);
  assert.deepEqual([Math.round(top), unseen, fixes.length], [21_000_001, 0, findFixes(model).length]);
  // It travels from the worker to the page.
  assert.deepEqual(structuredClone(lanes[0].curve), lanes[0].curve);
});

test('a fix only changes the routes that it touches', () => {
  const { lanes, fixes } = overview(model);
  for (const some of [...fixes.map((fix) => [fix]), fixes]) {
    const next = createEstimator(model, { fixes: some }), touched = new Set(some.flatMap((fix) => fix.touched));
    assert.ok(some.every((fix) => fix.routes.every(({ id }) => touched.has(id))));
    for (const lane of lanes) if (!touched.has(lane.route.id)) assert.ok(isSameCurve(curveOf(next, lane.route), lane.curve), `${some.map((fix) => fix.id)} changes ${lane.route.path}`);
  }
});

test('shortcuts give the same numbers as counting everything again', () => {
  const numbers = ({ read, returned, queries, maybe, level }) => ({ read, returned, queries, maybe, level }), { fixes } = overview(model);
  for (const some of [[], fixes.slice(0, 1), fixes.slice(2, 5), fixes]) {
    const alone = createEstimator(model, { fixes: some }), helped = createEstimator(model, { fixes: some, base: estimate });
    for (const item of model.routes) for (const rows of [100, 5000, MAX_ROWS]) {
      assert.deepEqual(helped(item, rows), alone(item, rows)); // unchanged queries are answered by the estimator without fixes
      assert.deepEqual(helped.sums(item, rows), numbers(alone(item, rows)));
    }
  }
  // Two routes with the same login check share its query, and each still counts it.
  const checks = model.routes.flatMap((item) => item.steps).filter((step) => step.query.relations[0]?.table === 'sessions');
  assert.ok(checks.length > 1 && checks.every((step) => step.query === checks[0].query));
});

test('trying out an index never makes a query on an undescribed table heavier', () => {
  const { routes, tables } = buildGrowthModel([{ path: 'app.js', content: `import express from 'express';\nimport { pool } from './db.js';\nconst app = express();\napp.get('/one', async (req, res) => { res.json(await pool.query('SELECT * FROM visits WHERE id = $1 AND user_id = $2', [req.query.id, req.query.user])); });\napp.get('/mine', async (req, res) => { res.json(await pool.query('SELECT * FROM visits WHERE user_id = $1 AND token = $2', [req.query.user, req.query.token])); });` }]);
  const plain = createEstimator({ routes, tables }), tried = createEstimator({ routes, tables }, { fixes: [{ kind: 'index', table: 'visits', columns: ['user_id'], where: [] }], base: plain });
  assert.deepEqual(routes.map((item) => plain(item, MAX_ROWS).steps.size), [1, 1]);
  for (const item of routes) for (const rows of [100, 1000, MAX_ROWS]) assert.ok(tried(item, rows).read <= plain(item, rows).read, `${item.path} at ${rows}`);
  assert.equal(tried(routes.find((item) => item.path === '/one'), MAX_ROWS).read, 1);
});

test('answers that depend on the rows of an earlier query are not mixed up', () => {
  const route = (path, limit) => `app.get('${path}', async (req, res) => { const { rows } = await pool.query('SELECT id FROM users ORDER BY id LIMIT ${limit}'); res.json(await load(rows.map((user) => user.id))); });`;
  const { routes } = buildGrowthModel([{ path: 'schema.sql', content: 'CREATE TABLE users (id serial PRIMARY KEY, name text);' }, { path: 'app.js', content: `import express from 'express';\nimport { pool } from './db.js';\nconst app = express();\nconst load = (ids) => pool.query('SELECT * FROM users WHERE id = ANY($1)', [ids]);\n${route('/few', 10)}\n${route('/many', 500)}` }]);
  const counted = createEstimator({ routes, tables: buildGrowthModel([{ path: 'schema.sql', content: 'CREATE TABLE users (id serial PRIMARY KEY, name text);' }]).tables });
  assert.deepEqual(routes.map((item) => counted(item, MAX_ROWS).read), [20, 1000]);
});

test('one sentence sums up all routes', () => {
  assert.equal(verdict(100, [8, 0, 0]), 'With 100 rows in every table, every route is light.');
  assert.equal(verdict(100, [1, 0, 0]), 'With 100 rows in every table, this route is light.');
  assert.equal(verdict(13_000, [5, 3, 0]), 'With 13,000 rows in every table, 3 of 8 routes are getting heavy.');
  assert.equal(verdict(M, [2, 1, 5]), 'With 1,000,000 rows in every table, 5 of 8 routes are heavy and 1 is getting heavy.');
  assert.equal(verdict(M, [7, 0, 1], 2), 'With 2 fixes on and 1,000,000 rows in every table, 1 of 8 routes is heavy.');
});
const M = MAX_ROWS;

test('tells harmless queries from the ones that make a route heavy', () => {
  const harmless = (name) => { const found = route(name), ids = harmlessSteps(found, estimate); return found.steps.filter((step) => ids.has(step.id)).map((step) => step.query.relations[0].table); };
  assert.deepEqual(harmless('GET /api/orders'), ['sessions'], 'the lookup of the visitor');
  assert.deepEqual(harmless('GET /api/products'), [], 'a light route has nothing to set apart');
  assert.deepEqual(harmless('DELETE /api/admin/customers/:id'), []);
});

test('says what else makes a route heavy', () => {
  assert.deepEqual([levelBy('read', 1000), levelBy('read', 1001), levelBy('queries', 1001)], [0, 1, 2]);
  assert.equal(otherLoad({ read: 24, queries: 1, returned: 24 }), '');
  assert.equal(otherLoad({ read: 200, queries: 201, returned: 200 }), '201 queries');
  assert.equal(otherLoad({ read: 9000, queries: 1, returned: 9000 }), '9,000 sent back');
  assert.equal(otherLoad({ read: 1e6, queries: 21, returned: 1e6 }), '', 'the rows already say it');
});

test('says what a fix changes, and which table a reason is about', () => {
  const fixes = findFixes(model), effect = (id) => { const { id: found, ...rest } = fixEffect(fixes.find((fix) => fix.id.startsWith(id))); return { path: model.routes.find((item) => item.id === found).path, ...rest }; };
  assert.deepEqual(effect('index:order_items'), { path: '/api/orders', from: '21,000,001', to: '1,010,001', unit: 'rows read' });
  assert.deepEqual(effect('batch:'), { path: '/api/orders', from: '22', to: '3', unit: 'queries' });
  assert.deepEqual(effect('limit:src/routes/admin'), { path: '/api/admin/customers', from: '1,000,000', to: '50', unit: 'rows sent back' });
  const found = route('DELETE /api/admin/customers/:id'), { steps } = estimate(found, M), [step] = found.steps, result = steps.get(step.id);
  const reasons = explainStep(step, result, contextOf(found, estimate));
  assert.deepEqual(reasons.filter((reason) => reason.tone === 'bad').map((reason) => result.parts[reason.part].table).sort(), ['orders', 'sessions']);
});
