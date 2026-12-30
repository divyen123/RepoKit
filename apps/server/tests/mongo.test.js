import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { BSON } from 'mongodb';
import { buildServer } from '../src/app.js';
import { auditLogs, mongoConnections, projectMemberships } from '../src/db/schema.js';
import { decryptValue, generateDek, wrapDek } from '../src/lib/crypto.js';
import { MongoProblem, mongoSpec, resolveSeeds } from '../src/lib/mongoClient.js';
import { listCollections, livePipeline, readDocuments } from '../src/lib/mongoReads.js';
import { lookupPublic } from '../src/lib/ssrf.js';
import { registerMongoRoutes } from '../src/routes/mongoRoutes.js';
import { createFakeDb } from './fakeDb.js';

const connectionUrl = 'mongodb://reader:p%40ss@db.example.com/shop';
const settings = { name: 'Shop', connectionUrl };
const query = { mode: 'filter', text: '{"plan":"private-plan"}' };

describe('MongoDB connection settings', () => {
  it('isolates the database and credentials, pins the socket lookup and uses TLS for remote hosts', () => {
    const spec = mongoSpec({ connectionUrl: connectionUrl + '?authSource=admin&retryWrites=true' });
    assert.equal(spec.dbName, 'shop');
    assert.equal(spec.options.authSource, 'admin');
    assert.deepEqual(spec.options.auth, { username: 'reader', password: 'p@ss' });
    assert.equal(spec.options.lookup, lookupPublic);
    assert.equal(spec.options.directConnection, true);
    assert.equal(spec.options.retryWrites, false);
    assert.equal(spec.options.tls, true);
    assert.deepEqual(spec.hosts, [{ host: 'db.example.com', port: 27017, internal: false }]);
    assert.throws(() => mongoSpec({ connectionUrl, database: 'other' }), MongoProblem);
  });

  it('refuses private seeds by default and requires a deliberate server opt-in for local development', () => {
    for (const host of ['localhost', '127.0.0.1', 'bad.local', '[::1]', '[::ffff:10.0.0.1]', '169.254.169.254', '192.168.1.2']) {
      assert.throws(() => mongoSpec({ connectionUrl: 'mongodb://reader:x@db.example.com,' + host + '/shop' }), MongoProblem);
    }
    const local = mongoSpec({ connectionUrl: 'mongodb://127.0.0.1:27018/', database: 'shop' }, true);
    assert.equal(local.hosts[0].port, 27018);
    assert.equal(local.options.tls, false);
    assert.equal(local.options.auth, undefined);
  });

  it('rejects system databases, socket paths, untrusted options, missing credentials and TLS downgrades', () => {
    for (const uri of [
      'not a URI', 'mongodb://db.example.com/shop', 'mongodb://reader:p%40ss@%2Ftmp%2Fdb.sock/shop',
      ...['admin', 'local', 'config', ''].map((name) => connectionUrl.replace('/shop', '/' + name)),
      ...['tls=false', 'tls=true&ssl=false', 'tlsInsecure=true', 'tlsCAFile=file', 'proxyHost=proxy',
        'authMechanism=MONGODB-AWS', 'authSource=admin&authSource=other'].map((option) => connectionUrl + '?' + option),
    ]) assert.throws(() => mongoSpec({ connectionUrl: uri }, true), (err) => err instanceof MongoProblem && !err.message.includes('p%40ss'));
  });

  it('accepts SRV seeds in the cluster domain only, with the same socket checks', async () => {
    const spec = mongoSpec({ connectionUrl: 'mongodb+srv://reader:pw@cluster.example.com/?appName=Shop&w=majority', database: 'shop' });
    assert.equal(spec.options.authSource, 'admin');
    assert.equal(spec.options.lookup, lookupPublic);
    const resolve = (name) => resolveSeeds(spec, false, {
      async resolveSrv(record) {
        assert.equal(record, '_mongodb._tcp.cluster.example.com');
        return [{ name, port: 27018 }];
      },
    });
    assert.equal((await resolve('db01.example.com'))[0].host, 'db01.example.com');
    await assert.rejects(resolve('unrelated-example.com'), MongoProblem);
    await assert.rejects(resolve('127.0.0.1'), MongoProblem);
  });
});

describe('MongoDB read boundaries', () => {
  it('uses typed dates and ObjectIds in validated, bounded find pipelines', () => {
    const id = new BSON.ObjectId(), date = new Date('2026-01-01T00:00:00Z');
    const text = JSON.stringify({ _id: { $oid: id.toHexString() }, created: { $gte: { $date: date.toISOString() } } });
    const stages = livePipeline({ mode: 'filter', text, sort: '{"created":-1}', projection: '{"name":1}', limit: '5' });
    assert.deepEqual(stages, [{ $match: { _id: { $eq: id }, created: { $gte: date } } },
      { $sort: { created: -1 } }, { $limit: 5 }, { $project: { name: 1 } }, { $limit: 501 }]);
  });

  it('blocks writes, scripts, cross-collection stages, invalid filters and unbounded shapes', () => {
    for (const text of ['[{"$out":"x"}]', '[{"$merge":"x"}]', '[{"$lookup":{}}]', '[{"$match":{"$where":"true"}}]',
      '[{"$project":{"a":{"$function":{}}}}]', '[{"$match":{"constructor.key":4}}]', '{"invalid":true}', 'invalid',
      JSON.stringify(Array(21).fill({ $limit: 1 }))]) {
      assert.throws(() => livePipeline({ mode: 'pipeline', text }), MongoProblem);
    }
  });

  it('lists only authorized application names and caps discovery and document reads', async () => {
    const many = Array.from({ length: 550 }, (_, n) => ({ name: 'doc' + n }));
    const db = {
      listCollections(_, options) {
        assert.ok(options.authorizedCollections && options.nameOnly && options.timeoutMS);
        return [{ name: 'system.views' }, ...many];
      },
      collection: () => ({
        find(_, options) {
          assert.ok(options.maxTimeMS && options.limit === 101);
          return many;
        },
        aggregate(stages, options) {
          assert.equal(options.allowDiskUse, false);
          assert.ok(options.timeoutMS && options.maxTimeMS);
          assert.deepEqual(stages, [{ $count: 'total' }, { $limit: 501 }]);
          return many;
        },
      }),
    };
    const list = await listCollections(db);
    assert.equal(list.collections.length, 200);
    assert.ok(list.truncated && !list.collections.includes('system.views'));
    await assert.rejects(readDocuments(db, 'system.views'), MongoProblem);
    assert.deepEqual(await readDocuments(db, 'people'), { rows: many.slice(0, 100), truncated: true });
    const pipeline = livePipeline({ mode: 'pipeline', text: '[{"$count":"total"}]' });
    assert.deepEqual(await readDocuments(db, 'people', pipeline), { rows: many.slice(0, 500), truncated: true });
  });

  it('bounds the sample field list while keeping live projections available', async () => {
    const wide = Object.fromEntries(Array.from({ length: 501 }, (_, i) => ['f' + i, i]));
    const db = { collection: () => ({ find: () => [{ a: 1 }, wide], aggregate: () => [{ f0: 0 }] }) };
    assert.deepEqual(await readDocuments(db, 'wide'), { rows: [{ a: 1 }], truncated: true, unsupported: true });
    const pipeline = livePipeline({ mode: 'filter', text: '{}', projection: '{"f0":1}' });
    assert.deepEqual(await readDocuments(db, 'wide', pipeline), { rows: [{ f0: 0 }], truncated: false });
  });

  it('preserves BSON values and stops before oversized documents without returning partial rows', async () => {
    const id = new BSON.ObjectId(), date = new Date(), long = BSON.Long.fromString('9223372036854775807');
    const docs = [{ _id: id, dates: [date], long }, { large: 'a'.repeat(512000) }];
    const db = { collection: () => ({ find: () => docs, aggregate: () => [...docs, { large: 'b'.repeat(2000000) }] }) };
    const sample = await readDocuments(db, 'people');
    assert.deepEqual(sample, { rows: [{ _id: { $oid: id.toHexString() }, dates: [{ $date: date.toISOString() }], long: { $numberLong: long.toString() } }], truncated: true });
    const results = await readDocuments(db, 'people', livePipeline(query));
    assert.equal(results.rows.length, 2);
    assert.ok(results.truncated);
  });
});

async function setup(t) {
  const masterKek = randomBytes(32), dek = generateDek();
  const project = { id: 'p1', wrappedDek: wrapDek(dek, masterKek, 'p1') };
  const member = { projectId: 'p1', userId: 'me', role: 'admin' };
  const db = createFakeDb({ project, user: { userId: 'me' }, tables: [[projectMemberships, [member]]] });
  const reads = [];
  const connect = async (input, config, run) => {
    reads.push(input);
    mongoSpec(input, config.allowPrivateDbHosts);
    if (input.database === 'shop') throw new Error('Driver error with ' + input.connectionUrl);
    return run({
      listCollections: () => [{ name: 'people' }],
      collection: () => ({ find: () => [{ sample: true }], aggregate: () => [{ plan: 'private-plan' }] }),
    });
  };
  const app = await buildServer({
    db, config: { masterKek, nodeEnv: 'test', allowedOrigins: [], allowPrivateDbHosts: false },
    routeRegistrars: [(app, options) => registerMongoRoutes(app, options, connect)],
  });
  t.after(() => app.close());
  const call = (method, path = '', payload, cookies = { rk_session: 'token' }) => app.inject({
    method, url: '/api/projects/p1/mongo/connections' + path, payload, cookies,
  });
  return { db, dek, member, call, reads };
}

describe('MongoDB connection API', () => {
  it('tests before saving, suppresses driver messages and keeps untested credentials out of storage', async (t) => {
    const { db, call } = await setup(t);
    assert.equal((await call('GET', '', undefined, {})).statusCode, 401);
    const refused = await call('POST', '', { ...settings, database: 'shop' });
    assert.equal(refused.statusCode, 500);
    assert.doesNotMatch(refused.body, /mongodb:|p%40ss|Driver error/);
    assert.equal(db.rows(mongoConnections).length, 0);
  });

  it('encrypts settings with project and connection binding, scopes saved lists and checks roles for every action', async (t) => {
    const { db, dek, call, member, reads } = await setup(t);
    const saved = await call('POST', '', settings);
    assert.equal(saved.statusCode, 201);
    const { connection } = saved.json();
    const { id } = connection;
    assert.deepEqual(connection, { id, name: 'Shop' });
    assert.doesNotMatch(saved.body, /mongodb:|p%40ss/);
    const row = db.rows(mongoConnections)[0];
    assert.doesNotMatch(JSON.stringify(row), /mongodb:|p%40ss/);
    assert.deepEqual(JSON.parse(decryptValue(row, dek, 'p1:mongoconn:' + id)), { connectionUrl });
    assert.throws(() => decryptValue(row, dek, 'p2:mongoconn:' + id));
    assert.throws(() => decryptValue(row, dek, 'p1:mongoconn:' + randomUUID()));
    const other = { ...row, id: randomUUID(), projectId: 'p2' };
    db.rows(mongoConnections).push(other);
    member.role = 'viewer';
    assert.deepEqual((await call('GET')).json(), { connections: [connection] });
    assert.equal((await call('POST', '/' + other.id + '/collections')).statusCode, 404);
    const path = '/' + id;
    assert.deepEqual((await call('POST', path + '/collections')).json().collections, ['people']);
    const body = { collection: 'people' };
    assert.equal((await call('POST', path + '/sample', body)).statusCode, 403);
    assert.equal((await call('POST', path + '/query', { ...body, query })).statusCode, 403);
    member.role = 'developer';
    assert.equal((await call('POST', '', settings)).statusCode, 403);
    assert.equal((await call('DELETE', path)).statusCode, 403);
    assert.equal((await call('POST', path + '/sample', { collection: 'system.users' })).statusCode, 400);
    const write = { mode: 'pipeline', text: '[{"$out":"orders"}]' };
    assert.equal((await call('POST', path + '/query', { ...body, query: write })).statusCode, 400);
    assert.equal(reads.length, 2, 'invalid and unauthorized operations never contact MongoDB');
    assert.deepEqual((await call('POST', path + '/sample', body)).json().rows, [{ sample: true }]);
    assert.deepEqual((await call('POST', path + '/query', { ...body, query })).json().rows, [{ plan: 'private-plan' }]);
    assert.deepEqual(reads.at(-1), { connectionUrl });
    member.role = 'owner';
    assert.equal((await call('DELETE', path)).statusCode, 200);
    assert.deepEqual(db.rows(mongoConnections), [other]);
    assert.equal((await call('POST', path + '/collections')).statusCode, 404);
    assert.doesNotMatch(JSON.stringify(db.rows(auditLogs)), /mongodb:|p%40ss|private-plan/);
    assert.deepEqual(db.rows(auditLogs).map((entry) => entry.action),
      ['mongo:connection_create', 'mongo:collections', 'mongo:sample', 'mongo:query', 'mongo:connection_delete']);
  });
});
