import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { buildServer, describeFailure } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDbClient, databaseAddress } from '../src/db/client.js';
import { registerEnvRoutes } from '../src/routes/envRoutes.js';
import { createFakeDb } from './fakeDb.js';

const env = { DATABASE_URL: 'postgresql://u:p@db.example/app', MASTER_KEK_BASE64: randomBytes(32).toString('base64') };
const site = 'https://site.example';

async function start(t, { db = createFakeDb({ user: { userId: 'me', email: 'me@example.test', name: 'Me' } }), ...settings } = {}) {
  const app = await buildServer({ db, config: { ...loadConfig({ ...env, ALLOWED_ORIGINS: site, ...settings }), nodeEnv: 'test' }, routeRegistrars: [registerEnvRoutes] });
  t.after(() => app.close());
  return app;
}

describe('server settings', () => {
  it('accepts website addresses the way people paste them', () => {
    const { allowedOrigins } = loadConfig({ ...env, ALLOWED_ORIGINS: 'https://a.example/, b.example ,https://c.example/#/prompts,http://localhost:5173' });
    assert.deepEqual(allowedOrigins, ['https://a.example', 'https://b.example', 'https://c.example', 'http://localhost:5173']);
    assert.deepEqual(loadConfig({ ...env, ALLOWED_ORIGINS: '' }).allowedOrigins, []);
  });

  it('names every setting that needs fixing, without showing its value', () => {
    const wrong = { DATABASE_URL: "psql 'postgresql://u:secret-pass@db.example/app'", TRUST_PROXY: 'yes' };
    assert.throws(() => loadConfig(wrong), (error) => {
      for (const name of ['DATABASE_URL: must start with postgresql://', 'MASTER_KEK_BASE64: Required', 'TRUST_PROXY:']) assert.ok(error.message.includes(name), name);
      return !error.message.includes('secret-pass');
    });
  });
});

describe('server behind a proxy', () => {
  it('reads the visitor’s address from the header only when told to', async (t) => {
    const addressSeen = async (TRUST_PROXY) => {
      const app = await start(t, { TRUST_PROXY });
      app.get('/ip', async (request) => ({ ip: request.ip }));
      return (await app.inject({ url: '/ip', headers: { 'x-forwarded-for': '203.0.113.7, 198.51.100.2' } })).json().ip;
    };
    assert.equal(await addressSeen('true'), '203.0.113.7');
    assert.equal(await addressSeen('false'), '127.0.0.1');
  });

  it('lets nothing on the way store an answer', async (t) => {
    const app = await start(t);
    const answers = await Promise.all([
      app.inject({ url: '/api/health' }),
      app.inject({ url: '/api/projects' }), // signed out
      app.inject({ url: '/api/nothing-here' }),
      app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: 'https://evil.example' }, payload: {} }),
      app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/json' }, payload: '{broken' }),
    ]);
    assert.deepEqual(answers.map(({ statusCode }) => statusCode), [200, 401, 404, 403, 400]);
    for (const { headers } of answers) assert.equal(headers['cache-control'], 'no-store');
    assert.match(answers[3].json().error, /https:\/\/evil\.example.*ALLOWED_ORIGINS/);
  });
});

describe('database problems', () => {
  const values = ['visitor@example.test', 'my private prompt'];
  const quoted = Object.assign(new Error(`Key (email)=(${values[0]}) already exists.`), {
    severity: 'ERROR', code: '23505', table: 'users', constraint: 'users_email_key', detail: `Key (email)=(${values[0]})`,
  });
  const failed = new DrizzleQueryError('insert into "users" values ($1, $2)', values, quoted);

  it('keeps the values out of the reply and the log', async (t) => {
    const db = createFakeDb({});
    db.select = () => { throw failed; };
    const app = await start(t, { db });
    const reply = await app.inject({ url: '/api/projects', cookies: { rk_session: 'token' } });
    assert.equal(reply.statusCode, 500);
    assert.deepEqual(reply.json(), { error: 'Something went wrong on the server. Try again.' });

    for (const error of [failed, quoted]) {
      const logged = describeFailure(error);
      assert.equal(logged.reason, 'PostgreSQL error 23505');
      for (const value of values) assert.equal(JSON.stringify(logged).includes(value), false, value);
    }
  });

  it('still logs what a person needs to find the cause', () => {
    const unreachable = new DrizzleQueryError('select 1', [], Object.assign(new Error(''), { code: 'ECONNREFUSED' }));
    assert.equal(describeFailure(unreachable).reason, 'ECONNREFUSED');
    const bug = new TypeError('x is not a function');
    assert.equal(describeFailure(bug).err, bug);
  });

  it('survives a database that closes idle connections', async (t) => {
    const warned = t.mock.method(console, 'warn', () => {});
    const { pool } = createDbClient(env.DATABASE_URL);
    pool.emit('error', new Error('terminating connection due to administrator command'));
    assert.equal(warned.mock.callCount(), 1);
    await pool.end();
  });
});

describe('a new hosted database', () => {
  it('connects with a checked certificate', () => {
    const neon = 'postgresql://u:p@ep-x-pooler.example/db?sslmode=require&channel_binding=require';
    assert.equal(databaseAddress(neon), neon.replace('sslmode=require', 'sslmode=verify-full'));
    for (const same of ['postgresql://u:p@localhost/db', 'postgresql://u:p@h/db?sslmode=disable', 'postgresql://u:p@h/db?sslmode=verify-full']) {
      assert.equal(databaseAddress(same), same);
    }
  });

  it('only runs SQL that is safe to run before every start', () => {
    const folder = new URL('../src/db/sql/', import.meta.url);
    for (const file of readdirSync(folder)) {
      const sql = readFileSync(new URL(file, folder), 'utf8').replace(/--.*/g, '');
      for (const statement of sql.split(';').map((part) => part.trim()).filter(Boolean)) {
        assert.match(statement, /^(?:CREATE (?:EXTENSION|TABLE|INDEX|UNIQUE INDEX) IF NOT EXISTS|ALTER TABLE \S+ ADD COLUMN IF NOT EXISTS)\b/i, `${file}: ${statement.slice(0, 60)}`);
      }
    }
  });
});
