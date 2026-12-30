import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_FILE_BYTES } from '../src/core/ignoreRules.js';
import { checkFile, readCollections } from '../src/core/mongo/documents.js';
import { migrationScript, previewMigration } from '../src/core/mongo/migration.js';
import { describeCollection } from '../src/core/mongo/profile.js';
import { runMongoQuery } from '../src/core/mongo/query.js';
import { mongoExample } from '../src/data/mongoExample.js';

const customers = mongoExample[0].documents;
const orders = mongoExample[1].documents;
const rename = { action: 'rename', field: 'name', target: 'profile.fullName' };

describe('MongoDB document samples', () => {
  it('checks file names, ignored paths and the byte cap before reading', () => {
    checkFile({ name: 'shop.ndjson', size: MAX_FILE_BYTES });
    for (const name of ['dump.bson', 'vendor/sample.json', 'package-lock.json', 'image.png']) {
      assert.throws(() => checkFile({ name, size: 10 }));
    }
    assert.throws(() => checkFile({ name: 'orders.json', size: MAX_FILE_BYTES + 1 }), /500 KB/);
    assert.throws(() => readCollections('é'.repeat(MAX_FILE_BYTES / 2 + 1)), /500 KB/);
  });

  it('reads a single document, arrays, JSON Lines and explicit collection maps', () => {
    const read = (text) => readCollections(text)[0].documents;
    assert.deepEqual(read('{"list":[1,2]}'), [{ list: [1, 2] }]);
    assert.deepEqual(read('[{"id":1},{"id":2}]'), read('{"id":1}\r\n\n{"id":2}\n'));
    assert.deepEqual(readCollections('{"a":[{}],"b":[]}', '', true), [{ name: 'a', documents: [{}] }, { name: 'b', documents: [] }]);
    assert.deepEqual(read('[]'), []);
  });

  it('rejects malformed, unsafe, too large and overly deep input', () => {
    for (const text of ['', '[{}', '[{"a":1},null]', '[1]', '{"x":{"__proto__":{"polluted":true}}}', '{"a.b":1}', '{"x":9007199254740993}', '{"x":1e400}', '{"a":'.repeat(26) + '1' + '}'.repeat(26)]) {
      assert.throws(() => readCollections(text));
    }
    assert.throws(() => readCollections('{"users":1}', '', true));
    assert.throws(() => readCollections(JSON.stringify(Array(5001).fill({}))), /5,000/);
    assert.throws(() => readCollections('{}', ' '));
    assert.equal({}.polluted, undefined);
  });

  it('counts nested fields once per document and follows likely references by ID', () => {
    const { fields } = describeCollection(orders, mongoExample);
    const product = fields.find((f) => f.path === 'items.productId');
    assert.equal(product.present, 4);
    assert.equal(product.ref.name, 'products');
    assert.equal(product.ref.missing, 0);
    const customer = fields.find((f) => f.path === 'customerId');
    assert.equal(customer.ref.missing, 1);
    assert.equal(customer.issueIndex, 3);
  });

  it('distinguishes null, missing, mixed types and repeated IDs', () => {
    const { fields } = describeCollection([{ _id: 1, x: null }, { _id: 1, x: true }, { _id: 2 }], []);
    assert.deepEqual(fields[0].issues, ['1 duplicate ID']);
    assert.deepEqual(fields[1].types, ['null', 'boolean']);
    assert.deepEqual(fields[1].issues, ['Mixed types', '1 missing']);
  });
  it('preserves ObjectIds and ISO dates as single values across schema, equality queries and downloads', () => {
    const id = { $oid: '66c777f0ffeeddccbb112233' }, created = { $date: '2026-01-01T00:00:00.000Z' };
    const collections = readCollections(JSON.stringify({ users: [{ _id: id, name: 'Sam', created }], posts: [{ userId: id }] }), '', true);
    const [{ documents }, posts] = collections;
    assert.deepEqual(describeCollection(documents, collections).fields.map((field) => field.types), [['objectId'], ['string'], ['date']]);
    assert.equal(describeCollection(posts.documents, collections).fields[0].ref.missing, 0);
    assert.deepEqual(runMongoQuery(documents, { text: JSON.stringify({ _id: id, created }) }), documents);
    const preview = previewMigration(documents, rename);
    assert.equal(preview.canExportScript, true);
    assert.deepEqual(preview.rows[0].after, { _id: id, created, profile: { fullName: 'Sam' } });
    assert.equal(previewMigration(documents, { ...rename, target: 'created.time' }).counts.conflict, 1);
    assert.throws(() => readCollections('{"_id":{"$oid":"invalid"}}'));
  });
});

describe('local MongoDB queries', () => {
  const find = (filter, options = {}) => runMongoQuery(customers, { text: JSON.stringify(filter), ...options });
  const aggregate = (stages) => runMongoQuery(customers, { text: JSON.stringify(stages), mode: 'pipeline' });
  it('combines filters, sort, limit and projection without changing inputs', () => {
    const before = structuredClone(customers);
    const result = find({ active: true, plan: { $in: ['Pro', 'Team'] } }, { sort: '{"_id":-1}', projection: '{"_id":0,"name":1}', limit: '2' });
    assert.deepEqual(result, [{ name: 'Elena Ruiz' }, { name: 'Ben Okoro' }]);
    find({}, { projection: '{"profile.city":0}' });
    assert.deepEqual(customers, before);
  });
  it('finds missing fields, nested values, logical alternatives, arrays and numbers', () => {
    assert.equal(find({ name: { $exists: false } }).length, 1);
    assert.equal(find({ $or: [{ 'profile.city': 'Kochi' }, { tags: 'beta' }] }).length, 3);
    assert.equal(find({ orders: { $gt: 6 } }).length, 2);
    assert.equal(runMongoQuery(orders, { text: '{"items":{"$elemMatch":{"qty":{"$gte":2}}}}' }).length, 2);
  });
  it('groups then sorts results and respects empty counts', () => {
    assert.deepEqual(aggregate([{ $match: { active: true } }, { $group: { _id: '$plan', count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
      [{ _id: 'Free', count: 1 }, { _id: 'Pro', count: 1 }, { _id: 'Team', count: 2 }]);
    assert.deepEqual(aggregate([{ $skip: 1 }, { $limit: 3 }, { $count: 'total' }]), [{ total: 3 }]);
    assert.deepEqual(aggregate([{ $match: { _id: 'absent' } }, { $count: 'total' }]), []);
  });
  it('rejects bad input, scripts, unsafe selectors, writes and unbounded operators', () => {
    for (const filter of [[], { $where: 'true' }, { 'a.__proto__.b': 2 }, { name: { $regex: '.' } }, { $or: [{ $function: {} }] }]) assert.throws(() => find(filter));
    for (const stage of [{ $out: 'sales' }, { $merge: 'sales' }, { $project: { x: { $function: {} } } }, { $group: { _id: '$name', x: { $push: '$name' } } }, { $limit: -4 }, { $sort: { name: 2 } }]) assert.throws(() => aggregate([stage]));
    assert.throws(() => aggregate(Array(21).fill({ $limit: 2 })));
    assert.throws(() => find({}, { projection: 'invalid' }), /projection/);
    assert.throws(() => find({}, { limit: '1.5' }));
  });
});

describe('MongoDB migration previews', () => {
  it('moves nested fields without overwrites, and re-runs a query against the preview', () => {
    const original = structuredClone(customers);
    const preview = previewMigration(customers, rename);
    assert.deepEqual(preview.counts, { changed: 4, missing: 1, conflict: 1, unchanged: 0 });
    assert.equal(preview.rows[0].after.profile.fullName, customers[0].name);
    assert.equal(preview.rows[2].after.profile.fullName, 'Liv Martin');
    assert.deepEqual(customers, original);
    const query = { text: '{"name":{"$exists":true}}' };
    assert.equal(runMongoQuery(preview.rows.map((row) => row.after), query).length, 1);
    assert.equal(runMongoQuery(customers, query).length, 5);
  });
  it('creates missing parents and protects arrays, scalar parents and explicit nulls', () => {
    const preview = previewMigration([{ name: null }, { name: 1, profile: 0 }, { name: 2, profile: [] }, { name: 3, profile: { fullName: null } }], rename);
    assert.deepEqual(preview.rows[0].after, { profile: { fullName: null } });
    assert.equal(preview.counts.conflict, 3);
    assert.equal(preview.canExportScript, false);
  });
  it('removes only the requested field and skips unsafe conversions', () => {
    const change = (action, field, type) => previewMigration(customers, { action, field, type });
    assert.deepEqual(change('remove', 'profile.city').rows[0].after.profile, { language: 'en' });
    const result = change('convert', 'orders', 'number');
    assert.deepEqual(result.counts, { changed: 2, conflict: 1, missing: 0, unchanged: 3 });
    assert.equal(result.rows[1].after.orders, 3);
    assert.equal(result.rows[4].after.orders, 'unknown');
    const values = ['', ' ', null, false, {}, [], '9007199254740992', '1e309'];
    assert.equal(previewMigration(values.map((x) => ({ x })), { action: 'convert', field: 'x', type: 'number' }).counts.conflict, values.length);
    assert.equal(change('convert', 'active', 'string').rows[0].after.active, 'true');
    assert.equal(previewMigration([{ v: 'false' }], { field: 'v', action: 'convert', type: 'boolean' }).rows[0].after.v, false);
  });
  it('rejects changes to IDs, prototype properties and overlapping paths', () => {
    for (const target of ['_id', '_id.x', '__proto__.bad', 'profile.constructor.a', 'name', 'name.x', 'x..y', '$ref']) {
      assert.throws(() => previewMigration(customers, { ...rename, target }));
    }
    assert.throws(() => previewMigration(customers, { action: 'remove', field: '_id' }));
    assert.throws(() => previewMigration(customers, { ...rename, field: 'profile.city', target: 'profile' }));
  });
  it('exports disabled, snapshot-guarded operations for changed documents only', () => {
    const script = migrationScript('customers', previewMigration(customers, rename));
    assert.match(script, /applyChanges = false/);
    assert.equal(script.match(/"updateOne"/g).length, 4);
    assert.match(script, /\$\$ROOT/);
    assert.doesNotMatch(script, /C103|C105/);
    assert.equal(previewMigration([customers[0], customers[0]], rename).canExportScript, false);
  });
});
