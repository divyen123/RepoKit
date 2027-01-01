import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it, mock } from 'node:test';
import { buildServer } from '../src/app.js';
import {
  auditLogs, dbConnections, envSecrets, evalCache, evalRuns, llmApiKeys, projectMemberships, promptTemplates, schemaColumnNotes, schemaDiagrams, users,
} from '../src/db/schema.js';
import { appendAuditLog } from '../src/lib/audit.js';
import { encryptValue, generateDek, verifyAuditChain, wrapDek } from '../src/lib/crypto.js';
import { roleChangeError } from '../src/lib/rbac.js';
import { createPublicOnlySocket, validatePostgresUrl } from '../src/lib/ssrf.js';
import { registerEnvRoutes } from '../src/routes/envRoutes.js';
import { llmKeyAad, registerPromptRoutes } from '../src/routes/promptRoutes.js';
import { dbConnAad, introspectPostgres, registerSchemaRoutes } from '../src/routes/schemaRoutes.js';
import { createFakeDb } from './fakeDb.js';

const masterKek = randomBytes(32);
const dek = generateDek();
const project = { id: 'p1', name: 'Demo', wrappedDek: wrapDek(dek, masterKek, 'p1') };
const me = { userId: 'me', email: 'me@example.test', name: 'Me' };

async function setup(t, { role, tables = [] }) {
  const members = [{ userId: 'me', role }, { userId: 'boss', role: 'owner' }];
  const db = createFakeDb({ user: me, project, tables: [[projectMemberships, members], ...tables] });
  const app = await buildServer({
    db,
    routeRegistrars: [registerEnvRoutes, registerPromptRoutes, registerSchemaRoutes],
    config: { nodeEnv: 'test', masterKek, allowedOrigins: [], allowPrivateDbHosts: false, sessionTtlMs: 1000, secureCookies: false },
  });
  t.after(() => app.close());
  const call = (method, path, payload) => app.inject({
    method, url: `/api/projects/p1${path}`, payload, cookies: { rk_session: 'token' },
  });
  return { db, members, call };
}

const auditTrail = (db) => db.rows(auditLogs)
  .toSorted((a, b) => a.createdAt - b.createdAt)
  .map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() }));

describe('vault previews', () => {
  it('never stores a readable value, whatever the key is called', async (t) => {
    const { db, call } = await setup(t, { role: 'owner' });
    const values = {
      STRIPE_KEY: 'fake-stripe-value-0123456789',
      MONGODB_URI: 'mongodb://user:pw12345@db.example/app',
      API_TOKEN: 'fake-token-value-0123456789',
      PORT: '3000',
    };
    for (const [key, value] of Object.entries(values)) {
      assert.equal((await call('PUT', `/env/production/${key}`, { value })).statusCode, 200);
    }
    for (const { keyName, maskedPreview } of db.rows(envSecrets)) {
      assert.match(maskedPreview, /•••/, keyName);
      assert.equal(maskedPreview.includes(values[keyName].slice(0, 6)), false, keyName);
    }
  });

  it('hides readable previews that older versions saved', async (t) => {
    const saved = [{ keyName: 'OLD', maskedPreview: 'readable-old-value' }, { keyName: 'NEW', maskedPreview: 'fake•••89' }];
    const { call } = await setup(t, { role: 'viewer', tables: [[envSecrets, saved]] });
    const { keys } = (await call('GET', '/env')).json();
    assert.deepEqual(keys.map((key) => key.maskedPreview), ['••••', 'fake•••89']);
  });
});

describe('member roles', () => {
  const oneOwner = [{ userId: 'boss', role: 'owner' }, { userId: 'adm', role: 'admin' }, { userId: 'dev', role: 'developer' }];
  const twoOwners = [...oneOwner, { userId: 'boss2', role: 'owner' }];
  const change = (members, actorId, targetId, nextRole) => roleChangeError(members, { actorId, targetId, nextRole })?.status || 'ok';

  it('lets only owners create or change owners, and always keeps one', () => {
    assert.equal(change(oneOwner, 'adm', 'adm', 'owner'), 403);
    assert.equal(change(oneOwner, 'adm', 'newcomer', 'owner'), 403);
    assert.equal(change(twoOwners, 'adm', 'boss', 'viewer'), 403);
    assert.equal(change(oneOwner, 'adm', 'dev', 'admin'), 'ok');
    assert.equal(change(oneOwner, 'adm', 'newcomer', 'viewer'), 'ok');
    assert.equal(change(oneOwner, 'boss', 'adm', 'owner'), 'ok');
    assert.equal(change(oneOwner, 'boss', 'boss', 'admin'), 409);
    assert.equal(change(oneOwner, 'boss', 'boss', 'owner'), 'ok');
    assert.equal(change(twoOwners, 'boss', 'boss', 'admin'), 'ok');
  });

  it('refuses the change in the API without saving or logging anything', async (t) => {
    const { db, members, call } = await setup(t, { role: 'admin', tables: [[users, [{ id: 'me', email: me.email, name: 'Me' }]]] });
    assert.equal((await call('POST', '/members', { email: me.email, role: 'owner' })).statusCode, 403);
    assert.deepEqual(members.map((m) => m.role), ['admin', 'owner']);
    assert.equal(db.rows(auditLogs).length, 0);

    assert.equal((await call('POST', '/members', { email: me.email, role: 'developer' })).statusCode, 200);
    assert.deepEqual(members.map((m) => m.role), ['developer', 'owner']);
    assert.equal(db.rows(auditLogs).length, 1);
  });
});

describe('audit log chain', () => {
  const event = (actorId) => ({ projectId: 'p1', actorId, action: 'env:reveal' });

  it('stays valid when several events are saved at the same moment', async () => {
    const db = createFakeDb();
    await Promise.all(['a', 'b', 'c', 'd'].map((actorId) => appendAuditLog(db, event(actorId))));
    assert.deepEqual(verifyAuditChain(auditTrail(db)), { valid: true, count: 4 });
  });

  it('gives every entry a later time than the one before, even if the clock stands still', async (t) => {
    mock.timers.enable({ apis: ['Date'], now: 5000 });
    t.after(() => mock.timers.reset());
    const db = createFakeDb();
    for (const actorId of ['a', 'b', 'c']) await appendAuditLog(db, event(actorId));
    assert.deepEqual(db.rows(auditLogs).map((entry) => entry.createdAt.getTime()), [5000, 5001, 5002]);
    assert.equal(verifyAuditChain(auditTrail(db)).valid, true);
  });
});

describe('database hosts in hosted mode', () => {
  it('rejects URLs that hide a private host or point the driver at local files', () => {
    for (const url of [
      'postgres://u:p@db.example.com/app?host=127.0.0.1',
      'postgres://u:p@db.example.com/app?sslmode=require&host=169.254.169.254',
      'postgres://u:p@db.example.com/app?sslrootcert=/etc/passwd',
      'postgres://u:p@2130706433/app',
      'postgres://u:p@0x7f.1/app',
      'postgres://u:p@%31%32%37.0.0.1/app',
      'postgres://u:p@localhost./app',
      'postgres://u:p@[::ffff:127.0.0.1]/app',
    ]) assert.equal(validatePostgresUrl(url).ok, false, url);

    assert.equal(validatePostgresUrl('postgres://u:p@db.example.com/app?sslmode=require').hostname, 'db.example.com');
    assert.equal(validatePostgresUrl('postgres://u:p@localhost/app?host=/var/run', { allowPrivateHosts: true }).ok, true);
  });

  it('refuses private addresses again when it connects', async () => {
    const hosts = [
      'localhost', '127.0.0.1', '10.0.0.5', '169.254.169.254', '::1', '0:0:0:0:0:0:0:1', '::ffff:127.0.0.1', '::ffff:7f00:1',
      'fd00::1', 'fe80::1%eth0', '64:ff9b::10.0.0.5',
    ];
    for (const target of [...hosts.map((host) => [5432, host]), ['/var/run/postgresql/.s.PGSQL.5432']]) {
      const socket = createPublicOnlySocket();
      const error = await new Promise((resolve) => {
        socket.once('error', resolve).once('connect', () => resolve(null));
        socket.connect(...target);
      });
      socket.destroy();
      assert.match(String(error?.message), /private network/, String(target));
    }
  });

  it('uses that connection check for saved databases', async (t) => {
    // A socket file and an encoded ::1, which only the driver decodes. The URL check can't recognise either.
    for (const host of ['%2Fvar%2Frun%2Fpostgresql', '0%3A0%3A0%3A0%3A0%3A0%3A0%3A1']) {
      const url = `postgres://u:p@${host}/app`;
      const saved = { id: 'c1', name: 'main', sslRequired: false, ...encryptValue(url, dek, dbConnAad('p1', 'main')) };
      const { call } = await setup(t, { role: 'owner', tables: [[dbConnections, [saved]]] });
      for (const [path, body] of [['introspect'], ['query', { sql: 'SELECT 1' }]]) {
        const res = await call('POST', `/db/connections/c1/${path}`, body);
        assert.equal(res.statusCode, 400);
        assert.match(res.json().error, /private network/);
      }
    }
  });
});

describe('database connections of another project', () => {
  const ours = { id: '11111111-1111-4111-8111-111111111111', projectId: 'p1', name: 'main' };
  const theirs = { id: '22222222-2222-4222-8222-222222222222', projectId: 'p2', name: 'theirs' };
  const note = { schemaName: 'public', tableName: 'users', columnName: 'email', note: 'Only for their team' };

  it('stay closed to someone who knows the id of a connection', async (t) => {
    const saved = { connectionId: theirs.id, ...note };
    const { db, call } = await setup(t, { role: 'owner', tables: [[dbConnections, [ours, theirs]], [schemaColumnNotes, [saved]]] });
    const changed = { ...note, note: 'Changed from outside' };
    for (const [method, path, body] of [
      ['GET', `connections/${theirs.id}/notes`],
      ['PUT', `connections/${theirs.id}/notes`, changed],
      ['POST', `connections/${theirs.id}/introspect`],
      ['POST', `connections/${theirs.id}/query`, { sql: 'SELECT 1' }],
      ['POST', 'diagrams', { connectionId: theirs.id, name: 'Copy' }],
    ]) {
      const res = await call(method, `/db/${path}`, body);
      assert.deepEqual([res.statusCode, res.json()], [404, { error: 'Connection not found.' }], `${method} ${path}`);
    }
    assert.deepEqual(db.rows(schemaColumnNotes), [saved]);
    assert.deepEqual(db.rows(schemaDiagrams), []);
  });

  it('do not get in the way of the own notes and diagrams', async (t) => {
    const { call } = await setup(t, { role: 'developer', tables: [[dbConnections, [ours, theirs]], [schemaColumnNotes, [{ connectionId: theirs.id, ...note }]]] });
    const mine = { ...note, note: 'Work address' };
    assert.equal((await call('PUT', `/db/connections/${ours.id}/notes`, mine)).statusCode, 200);
    const { notes } = (await call('GET', `/db/connections/${ours.id}/notes`)).json();
    assert.deepEqual(notes.map((row) => row.note), ['Work address']);
    assert.equal((await call('POST', '/db/diagrams', { connectionId: ours.id, name: 'Shop' })).statusCode, 201);
    assert.equal((await call('POST', '/db/diagrams', { name: 'Without a connection' })).statusCode, 201);
  });
});

describe('live evals', () => {
  const promptId = '00000000-0000-4000-8000-000000000001';

  /** A project with a saved prompt and key. Calls to the provider get `replies`, one after the other. */
  async function setupEval(t, provider, model, replies) {
    const request = t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()));
    const { db, call } = await setup(t, { role: 'owner', tables: [
      [promptTemplates, [{ id: promptId, systemPrompt: 'Be brief.', userTemplate: 'Hello' }]],
      [llmApiKeys, [encryptValue('fake-key', dek, llmKeyAad('p1', provider))]],
    ] });
    const run = async () => (
      await call('POST', '/evals/run', { promptId, provider, model, cases: [{ id: 'c1' }] })
    ).json().run.results[0];
    return { db, run, request, call };
  }

  it('requires permission, known pricing and enough allowance before a trial', async (t) => {
    const body = { promptId, provider: 'openai', model: 'gpt-6-luna', variables: {}, budgetMicros: 1000 };
    const viewer = await setup(t, { role: 'viewer' });
    assert.equal((await viewer.call('POST', '/evals/sample', body)).statusCode, 403);
    const { call, request } = await setupEval(t, body.provider, body.model, []);
    for (const override of [{ budgetMicros: 1 }, { budgetMicros: -1 }, { model: 'unknown' }, { model: 'claude-sonnet-5-6', budgetMicros: 100000 }]) {
      assert.equal((await call('POST', '/evals/sample', { ...body, ...override })).statusCode, 400);
    }
    assert.equal(request.mock.callCount(), 0);
  });

  it('requests fresh capped samples, skips stored runs and cache, and fails closed on missing usage', async (t) => {
    const provider = 'openai', model = 'gpt-6-luna';
    const reply = (content) => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 5, completion_tokens: 8 } });
    const { db, call, request } = await setupEval(t, provider, model, [reply('first'), reply('second'), { choices: [] }]);
    const sample = () => call('POST', '/evals/sample', { promptId, provider, model, variables: {}, budgetMicros: 1000 });
    for (const answer of ['first', 'second']) {
      const result = (await sample()).json().sample;
      assert.equal(result.text, answer);
      assert.equal(result.costMicros, 5);
    }
    assert.equal((await sample()).statusCode, 502);
    assert.equal(request.mock.callCount(), 3);
    assert.equal(JSON.parse(request.mock.calls[0].arguments[1].body).max_completion_tokens, 1024);
    assert.equal(db.rows(evalCache).length, 0);
    assert.equal(db.rows(evalRuns).length, 0);
    assert.equal(db.rows(auditLogs).filter((row) => row.action === 'eval:sample').length, 3);
    assert.doesNotMatch(JSON.stringify(db.rows(auditLogs)), /first|second|fake-key|Be brief/);
  });

  it('limits Claude and Gemini trials and includes thinking in Google usage', async (t) => {
    const provider = 'anthropic', model = 'claude-sonnet-5-6';
    const claude = await setupEval(t, provider, model, [{ content: [{ text: 'result' }], usage: { input_tokens: 5, output_tokens: 6 } }]);
    const body = { promptId, provider, model, variables: {}, budgetMicros: 20000 };
    assert.equal((await claude.call('POST', '/evals/sample', body)).json().sample.costMicros, 70);
    assert.equal(JSON.parse(claude.request.mock.calls[0].arguments[1].body).max_tokens, 1024);
    claude.request.mock.restore();
    const google = await setupEval(t, 'google', 'gemini-3.5-flash-lite', [{ candidates: [{ content: { parts: [{ text: 'result' }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10, thoughtsTokenCount: 2 } }]);
    const response = await google.call('POST', '/evals/sample', { ...body, provider: 'google', model: 'gemini-3.5-flash-lite' });
    assert.equal(response.json().sample.costMicros, 33);
    assert.equal(JSON.parse(google.request.mock.calls[0].arguments[1].body).generationConfig.maxOutputTokens, 1024);
  });

  it('never caches an empty answer', async (t) => {
    const thinking = { type: 'thinking', thinking: '' };
    const usage = { input_tokens: 10, output_tokens: 20 };
    const { db, run, request } = await setupEval(t, 'anthropic', 'claude-sonnet-5-6', [
      { usage, stop_reason: 'max_tokens', content: [thinking] },
      { usage, stop_reason: 'end_turn', content: [thinking, { type: 'text', text: '{"ok":true}' }] },
    ]);

    assert.equal((await run()).pass, false);
    assert.equal(db.rows(evalCache).length, 0);
    assert.equal((await run()).actual, '{"ok":true}');
    assert.equal(db.rows(evalCache).length, 1);
    assert.equal((await run()).cached, true);
    assert.equal(request.mock.callCount(), 2);
  });

  it('checks live answers against the whole JSON Schema', async (t) => {
    const reply = (content) => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
    const { call } = await setupEval(t, 'openai', 'gpt-6-luna', [
      reply('{"category":"feature","summary":"Fine"}'), reply('{"category":"bug","summary":"Much too long"}'), reply('{"category":"bug","summary":"Fine"}'),
    ]);
    const schema = { type: 'object', required: ['category', 'summary'], properties: { category: { enum: ['bug'] }, summary: { type: 'string', maxLength: 6 } } };
    const { run } = (await call('POST', '/evals/run', {
      promptId, provider: 'openai', model: 'gpt-6-luna', bypassCache: true, concurrency: 1,
      evaluator: { type: 'json_schema', schema }, cases: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
    })).json();
    assert.deepEqual(run.results.map((r) => [r.pass, r.reason]), [
      [false, '$.category: must be one of [bug]'], [false, '$.summary: length 13 > 6'], [true, 'Schema valid']]);
    assert.equal(run.passRate, '33.33');
  });

  it('refuses a schema it cannot use before calling a model', async (t) => {
    const { call, request } = await setupEval(t, 'openai', 'gpt-6-luna', []);
    for (const [schema, error] of [[undefined, /must be an object/], [{ type: 'strng' }, /"strng" is not a JSON Schema type/]]) {
      const response = await call('POST', '/evals/run', { promptId, provider: 'openai', model: 'gpt-6-luna', evaluator: { type: 'json_schema', schema }, cases: [{}] });
      assert.equal(response.statusCode, 400);
      assert.match(response.json().error, error);
    }
    assert.equal(request.mock.callCount(), 0);
  });

  it('reads answers and billed tokens from OpenAI', async (t) => {
    const { run, request } = await setupEval(t, 'openai', 'gpt-6-luna', [
      { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 10, completion_tokens: 20 } },
    ]);
    const result = await run();
    assert.equal(result.actual, '{"ok":true}');
    assert.deepEqual([result.inputTokens, result.outputTokens], [10, 20]);
    assert.deepEqual(JSON.parse(request.mock.calls[0].arguments[1].body), {
      model: 'gpt-6-luna',
      messages: [{ role: 'developer', content: 'Be brief.' }, { role: 'user', content: 'Hello' }],
    });
  });

  it('reads answers and billed tokens from Google, where thinking is counted separately', async (t) => {
    const { run, request } = await setupEval(t, 'google', 'gemini-3.5-flash-lite', [{
      candidates: [{ content: { parts: [{ text: '{"ok":' }, { text: 'true}' }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 15, thoughtsTokenCount: 5 },
    }]);
    const result = await run();
    assert.equal(result.actual, '{"ok":true}');
    assert.deepEqual([result.inputTokens, result.outputTokens], [10, 20]);
    assert.match(request.mock.calls[0].arguments[0], /\/models\/gemini-3\.5-flash-lite:generateContent\?/);
  });
});

describe('live schema', () => {
  it('returns full types, enum values and CHECK rules, which the prompt check needs', async () => {
    const column = { table_schema: 'public', table_name: 'tickets', is_nullable: 'NO', column_default: null, generated: '', column_comment: null };
    const answers = [
      [/pg_index i/, [
        { ...column, name: 'tickets_kind', method: 'btree', columns: ['kind'], is_unique: false },
        { ...column, name: 'one_note', constraint_type: 'u', columns: ['note'], is_unique: true },
        { ...column, name: 'expenses', complex: true },
        { ...column, table_name: 'invisible', columns: ['other'] },
      ]],
      [/pg_enum/, [{ type_schema: 'public', type_name: 'Kind', label: 'bug' }, { type_schema: 'public', type_name: 'Kind', label: 'other' }, { type_schema: 'ops', type_name: 'state', label: 'on' }]],
      [/contype = 'c'/, [{ table_schema: 'public', table_name: 'tickets', name: 'short', expression: 'CHECK ((char_length(note) < 9))' }]],
      [/format_type/, [{ ...column, column_name: 'kind', data_type: '"Kind"' }, { ...column, column_name: 'note', data_type: 'character varying(80)', generated: 'always' }]],
    ];
    const queries = [];
    const client = { query: async (sql) => { queries.push(sql); return { rows: answers.find(([pattern]) => pattern.test(sql))?.[1] || [] }; } };
    const { tables, enums, indexes, skipped } = await introspectPostgres(client);
    assert.deepEqual(indexes, [{ table: 'public.tickets', name: 'tickets_kind', method: 'btree', unique: false, columns: ['kind'] }]);
    assert.equal(skipped, 1);
    assert.equal(tables[0].columns[1].unique, true);
    assert.match(queries[0], /SET LOCAL search_path TO public/);
    assert.deepEqual(enums, { Kind: ['bug', 'other'], 'ops.state': ['on'] });
    assert.deepEqual(tables[0].columns.map((c) => [c.name, c.type, c.generated]), [['kind', 'Kind', ''], ['note', 'character varying(80)', 'always']]);
    assert.deepEqual(tables[0].checks, [{ name: 'short', expression: 'CHECK ((char_length(note) < 9))' }]);
  });
});
