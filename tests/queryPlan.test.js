import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparePlans, parseQueryPlan } from '../src/core/queryPlan.js';

const pg = (doc) => parseQueryPlan(JSON.stringify(doc), 'PostgreSQL');
const mongo = (doc) => parseQueryPlan(JSON.stringify(doc), 'MongoDB');

test('PostgreSQL separates planner cost from runtime and reports disk sorts and repeated scans', () => {
  const plan = pg([{ 'QUERY PLAN': [{ 'Execution Time': 10, Plan: { 'Node Type': 'Nested Loop', 'Total Cost': 200,
    Plans: [{ 'Node Type': 'Sort', 'Sort Space Type': 'Disk', 'Sort Key': ['created_at'] },
      { 'Node Type': 'Seq Scan', 'Relation Name': 'items', 'Actual Loops': 15, 'Actual Rows': 1, 'Plan Rows': 500,
        Filter: "(customer_id = 'private')", 'Rows Removed by Filter': 10000 }] } }] }]);
  assert.equal(plan.count, 3);
  const [sort, scan] = plan.tree.children;
  assert.match(sort.notes.join(' '), /disk/);
  assert.match(scan.notes.join(' '), /customer_id.*Repeated 15 times.*statistics/);
  assert.doesNotMatch(JSON.stringify(plan), /private/);
  const next = pg({ Plan: { 'Node Type': 'Index Scan', 'Index Name': 'items_by_customer', 'Total Cost': 80, 'Plan Rows': 1 } });
  assert.deepEqual(next.indexes, ['items_by_customer']);
  const diff = comparePlans(plan, next);
  assert.equal(diff[0].change, null);
  assert.equal(diff[1].change, -120);
});

test('MongoDB prefers measured stages over rejected plans and handles winning plans without runtime', () => {
  const stats = { totalKeysExamined: 0, totalDocsExamined: 10000, nReturned: 30, executionTimeMillis: 0,
    executionStages: { stage: 'SORT', usedDisk: true, inputStage: { stage: 'COLLSCAN', filter: { company: { $eq: 'private' } } } } };
  const plan = mongo({ queryPlanner: { winningPlan: { stage: 'COLLSCAN' }, rejectedPlans: [{ stage: 'IXSCAN', indexName: 'not_used' }] }, executionStats: stats });
  assert.match(plan.tree.children[0].notes.join(' '), /company/);
  assert.equal(plan.metrics['Execution ms'], 0);
  assert.doesNotMatch(JSON.stringify(plan), /private|not_used/);
  const next = mongo({ stages: [{ $cursor: { queryPlanner: { winningPlan: { queryPlan: { stage: 'FETCH', inputStage: { stage: 'IXSCAN', indexName: 'customer_1' } } } } } }] });
  assert.equal(next.cursor, true);
  assert.deepEqual(next.indexes, ['customer_1']);
  assert.equal(comparePlans(plan, next).find((row) => row.label === 'Documents examined').change, null);
});

test('rejects malformed, oversized or mismatched query plans', () => {
  assert.throws(() => pg({ stage: 'FETCH' }));
  assert.throws(() => mongo({}));
  assert.throws(() => parseQueryPlan('bad', 'PostgreSQL'));
  assert.throws(() => parseQueryPlan(' '.repeat(512001), 'PostgreSQL'));
  assert.throws(() => comparePlans(pg({ 'Node Type': 'Result' }), mongo({ stage: 'COLLSCAN' })));
  assert.throws(() => mongo({ stage: 'OR', inputStages: Array(501).fill({ stage: 'IXSCAN' }) }));
});
