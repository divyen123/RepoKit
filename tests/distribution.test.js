import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaults, distribution, pageReads, workloads } from '../src/core/growth/distribution.js';
import { buildGrowthModel } from '../src/core/growth/model.js';
import { overview, START } from '../src/core/growth/overview.js';
import { GROWTH_SAMPLE } from '../src/data/growthSample.js';

const model = buildGrowthModel(GROWTH_SAMPLE.files);
const { lanes, fixes } = overview(model);
const choices = workloads(lanes, model);
const order = choices.find(({ name }) => name === 'GET /api/orders · orders.customer_id');
const simulate = (values = {}, changes = [], target = order) => distribution(model, target, 1000000, START, changes, { ...defaults, ...values });

test('skew, popularity and seasonal multipliers affect the workload without changing the source model', () => {
  const result = simulate({ customers: '101', rpm: '100', peak: '4', popularity: '80' });
  assert.equal(result.biggest.matches, 700000);
  assert.equal(result.others.matches, 3000);
  assert.equal(result.normal.calls, 100);
  assert.equal(result.seasonal.calls, 400);
  assert.equal(result.seasonal.perRecord, 48);
  assert.equal(result.normal.extraEntries, 10);
  assert.equal(result.seasonal.offset, result.normal.offset * 4);
  assert.equal(result.seasonal.cursor, 8000);
  assert.equal(simulate({ ownership: '50', customers: '2' }).biggest.matches, 500000);
  assert.equal(simulate({ customers: '101' }).others.matches, 3000);
});

test('a modeled nonunique index distinguishes a popular group from a small group', () => {
  const target = { ...order, table: { ...order.table, indexes: [...order.table.indexes, { columns: ['customer_id'], method: 'btree', name: 'customer' }] } };
  const indexed = { ...model, tables: model.tables.map((t) => t === order.table ? target.table : t) };
  const data = distribution(indexed, target, 1000000, START, [], defaults);
  assert.ok(data.biggest.read > data.others.read);
  assert.ok(data.normal.skewedReads > data.normal.evenReads);
  const active = fixes.filter((fix) => fix.kind === 'index' && fix.table === order.table.id);
  assert.equal(simulate({ indexes: '0', inserts: '100' }, active).normal.extraEntries, 100);
});

test('cursor visits only a remaining page and invalid assumptions never produce estimates', () => {
  assert.deepEqual(pageReads(43, 3, 20), { matches: 43, offset: 43, cursor: 3 });
  assert.deepEqual(pageReads(43, 4, 20), { matches: 43, offset: 43, cursor: 0 });
  for (const patch of [{ page: '' }, { peak: -1 }, { hot: 0 }, { popularity: 101 }, { customers: 1000000 }, { size: 0.5 }]) assert.ok(simulate(patch).error);
  const empty = simulate({ rpm: 0, inserts: 0, lookups: 0 });
  assert.ok(Object.values(empty.normal).every((value) => value === 0));
});
