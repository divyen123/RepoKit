import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildServer } from '../src/app.js';
import { auditLogs, envSecrets, personalAccessTokens, projectMemberships, users } from '../src/db/schema.js';
import { encryptValue, generateDek, hashPassword, sha256Hex, wrapDek } from '../src/lib/crypto.js';
import { createSignInLimit } from '../src/lib/signInLimit.js';
import { registerEnvRoutes, secretAad } from '../src/routes/envRoutes.js';
import { createFakeDb } from './fakeDb.js';

const masterKek = randomBytes(32);
const config = { nodeEnv: 'test', masterKek, allowedOrigins: [], trustProxy: true, sessionTtlMs: 1000, secureCookies: false };
const MINUTE = 60_000;

describe('wrong passwords', () => {
  const password = 'the-right-password';
  const account = { id: 'me', email: 'me@example.test', name: 'Me', passwordHash: hashPassword(password) };

  async function setup(t, { accounts = [account] } = {}) {
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) });
    const app = await buildServer({ db: createFakeDb({ tables: [[users, accounts]] }), config });
    t.after(() => app.close());
    const signIn = async (attempt, { email = account.email, address = '203.0.113.7' } = {}) => {
      const reply = await app.inject({
        method: 'POST', url: '/api/auth/login', payload: { email, password: attempt }, headers: { 'x-forwarded-for': address },
      });
      return { status: reply.statusCode, error: reply.json().error, retryAfter: reply.headers['retry-after'] };
    };
    const wrong = async (times, options) => {
      const replies = [];
      for (let i = 0; i < times; i += 1) replies.push(await signIn(`wrong-password-${i}`, options));
      return replies.map(({ status }) => status);
    };
    return { signIn, wrong, later: (ms) => t.mock.timers.tick(ms) };
  }

  it('make an email address wait 15 minutes after five in a row, even with the right password', async (t) => {
    const { signIn, wrong, later } = await setup(t);
    assert.deepEqual(await wrong(5), [401, 401, 401, 401, 429]);
    later(4 * MINUTE + 1000);
    assert.deepEqual(await signIn(password), {
      status: 429, error: 'Too many wrong passwords for this email. Try again in 11 minutes.', retryAfter: '659',
    });
    later(11 * MINUTE - 2000);
    assert.equal((await signIn(password)).error, 'Too many wrong passwords for this email. Try again in 1 minute.');
    later(1000);
    assert.deepEqual(await wrong(1), [401]); // a new count, not the sixth wrong password
    assert.equal((await signIn(password)).status, 200);
  });

  it('are counted one by one when they are sent at the same moment', async (t) => {
    const { signIn } = await setup(t);
    const replies = await Promise.all(Array.from({ length: 12 }, (_, i) => signIn(i < 11 ? 'wrong-password' : password)));
    assert.deepEqual(replies.map(({ status }) => status).toSorted(), [...Array(4).fill(401), ...Array(8).fill(429)]);
  });

  it('are forgotten after the right one', async (t) => {
    const { signIn, wrong } = await setup(t);
    assert.deepEqual(await wrong(4), [401, 401, 401, 401]);
    assert.equal((await signIn(password)).status, 200);
    assert.deepEqual(await wrong(4), [401, 401, 401, 401]);
  });

  it('come with a warning before the wait starts', async (t) => {
    const { signIn } = await setup(t);
    const errors = [];
    for (let i = 0; i < 4; i += 1) errors.push((await signIn('wrong-password')).error);
    assert.deepEqual(errors, [
      'Invalid email or password.',
      'Invalid email or password.',
      'Invalid email or password. 2 tries left before a 15-minute wait.',
      'Invalid email or password. 1 try left before a 15-minute wait.',
    ]);
  });

  it('count per email address, whatever network address the visitor claims to have', async (t) => {
    const { signIn, wrong } = await setup(t);
    for (let i = 0; i < 4; i += 1) await signIn('wrong-password', { address: `198.51.100.${i}` });
    assert.deepEqual(await wrong(1, { email: 'ME@example.test', address: '198.51.100.99' }), [429]);
    assert.deepEqual(await wrong(1, { email: 'someone-else@example.test' }), [401]);
  });

  it('get the same replies when there is no such account', async (t) => {
    const { wrong } = await setup(t, { accounts: [] });
    assert.deepEqual(await wrong(6), [401, 401, 401, 401, 429, 429]);
  });

  it('of made-up email addresses can’t fill the memory', () => {
    const limit = createSignInLimit();
    for (let i = 0; i < 5; i += 1) limit.countWrong('first@example.test');
    assert.equal(limit.refusal('first@example.test').status, 429);
    for (let i = 0; i < 100_000; i += 1) limit.countWrong(`${i}@example.test`);
    assert.equal(limit.refusal('first@example.test'), null);
  });
});

describe('command-line tokens', () => {
  const dek = generateDek();
  const project = { id: 'p1', name: 'Demo', slug: 'demo', wrappedDek: wrapDek(dek, masterKek, 'p1') };
  const tokenId = '00000000-0000-4000-8000-000000000002';

  /** A project with one token. `changes` replaces parts of the token, such as whose it is. */
  async function setup(t, { role = 'owner', ...changes } = {}) {
    const members = [{ userId: 'me', role }, { userId: 'boss', role: 'owner' }];
    const token = {
      id: tokenId, projectId: 'p1', userId: 'me', tokenHash: sha256Hex('rk_pat_fake'), revokedAt: null, allowedEnvs: ['development', 'production'],
      expiresAt: new Date(Date.now() + MINUTE), ...changes,
    };
    const db = createFakeDb({ user: { userId: 'me' }, project, tables: [[projectMemberships, members], [personalAccessTokens, [token]]] });
    const app = await buildServer({ db, config, routeRegistrars: [registerEnvRoutes] });
    t.after(() => app.close());
    const pull = async (environment, rawToken = 'rk_pat_fake') => {
      const secret = { keyName: 'API_KEY', ...encryptValue('fake-value', dek, secretAad('p1', environment, 'API_KEY')) };
      db.rows(envSecrets).splice(0, Infinity, secret);
      const reply = await app.inject({
        url: `/api/cli/env/pull?environment=${environment}`, headers: { authorization: `Bearer ${rawToken}` },
      });
      assert.equal(reply.body.includes('fake-value'), reply.statusCode === 200);
      return reply.statusCode === 401 ? reply.json().error : reply.statusCode;
    };
    const ask = (method, path = '') => app.inject({ method, url: `/api/projects/p1/tokens${path}`, cookies: { rk_session: 'fake' } });
    const cancel = async (id = tokenId) => (await ask('DELETE', `/${id}`)).statusCode;
    return { app, db, members, token, pull, ask, cancel };
  }

  it('read only what their owner’s role allows now', async (t) => {
    const { db, members, pull } = await setup(t);
    const seen = {};
    for (const role of ['owner', 'admin', 'developer', 'viewer', 'owner']) {
      members[0].role = role;
      seen[role] = [await pull('development'), await pull('production')];
    }
    assert.deepEqual(seen, { owner: [200, 200], admin: [200, 200], developer: [200, 403], viewer: [403, 403] });
    assert.deepEqual(db.rows(auditLogs).map(({ action }) => action), Array(7).fill('cli:pull')); // refusals read nothing
  });

  it('stop working when their owner leaves the project', async (t) => {
    const { members, pull } = await setup(t);
    assert.equal(await pull('development'), 200);
    members.shift();
    assert.equal(await pull('development'), 404);
  });

  it('stay within the environments they were made for', async (t) => {
    const { pull } = await setup(t, { allowedEnvs: ['development'] });
    assert.deepEqual([await pull('development'), await pull('production')], [200, 403]);
  });

  it('stop working as soon as they are cancelled, or when their time is up', async (t) => {
    const { db, token, pull, cancel } = await setup(t);
    const other = { ...token, id: 'other', tokenHash: sha256Hex('rk_pat_other') };
    db.rows(personalAccessTokens).unshift(other);
    assert.equal(await pull('development'), 200);
    assert.equal(await cancel(), 200);
    assert.equal(await pull('development'), 'This token was cancelled.');
    assert.equal(other.revokedAt, null);
    assert.equal(await pull('development', 'rk_pat_made-up'), 'This token is not valid.');
    assert.equal(await cancel(), 200); // nothing is left to do, so nothing is logged
    assert.deepEqual(db.rows(auditLogs).map((entry) => [entry.action, entry.resourceId]), [['cli:pull', tokenId], ['pat:cancel', tokenId]]);

    const old = await setup(t, { expiresAt: new Date(Date.now() - 1) });
    assert.equal(await old.pull('development'), 'This token has expired.');
  });

  it('can be cancelled by their owner, and by admins', async (t) => {
    const results = {};
    for (const role of ['owner', 'admin', 'developer', 'viewer']) {
      const mine = await setup(t, { role }), theirs = await setup(t, { role, userId: 'someone-else' });
      results[role] = [await mine.cancel(), await theirs.cancel()];
      assert.deepEqual([mine, theirs].map(({ token }) => Boolean(token.revokedAt)), results[role].map((status) => status === 200));
    }
    assert.deepEqual(results, { owner: [200, 200], admin: [200, 200], developer: [200, 403], viewer: [200, 403] });
  });

  it('are left alone by anyone outside the project', async (t) => {
    const { members, token, cancel } = await setup(t);
    assert.equal(await cancel('not-an-id'), 400);
    members.shift();
    assert.equal(await cancel(), 404);
    assert.equal(token.revokedAt, null);

    const elsewhere = await setup(t, { projectId: 'another-project' }); // as an owner of this project only
    assert.equal(await elsewhere.cancel(), 404);
    assert.equal(elsewhere.token.revokedAt, null);
  });

  it('are listed with whose they are and who may cancel them, if they still work', async (t) => {
    const { db, token, ask } = await setup(t, { role: 'developer', label: 'laptop', owner: 'Me' });
    db.rows(personalAccessTokens).push(
      { ...token, id: 'other', label: 'server', owner: 'Someone', userId: 'someone-else' },
      { ...token, label: 'cancelled', revokedAt: new Date() },
      { ...token, label: 'expired', expiresAt: new Date(Date.now() - 1) },
      { ...token, label: 'elsewhere', projectId: 'another-project' },
    );
    const { tokens } = (await ask('GET')).json();
    assert.deepEqual(tokens.map(({ label, owner, mine, canCancel, userId }) => [label, owner, mine, canCancel, userId]), [
      ['laptop', 'Me', true, true, undefined], ['server', 'Someone', false, false, undefined],
    ]);
  });

  it('are refused with a reason that the command-line tool shows', async (t) => {
    const { app } = await setup(t, { role: 'viewer' });
    const url = await app.listen({ host: '127.0.0.1', port: 0 });
    const tool = fileURLToPath(new URL('../../cli/repokit-env.mjs', import.meta.url));
    const result = await new Promise((resolve) => {
      execFile(
        process.execPath, [tool, 'pull', '--stdout', '--api', url], { env: { ...process.env, REPOKIT_TOKEN: 'rk_pat_fake' } },
        (error, stdout, stderr) => resolve({ code: error?.code, stdout, stderr: stderr.trim() }),
      );
    });
    assert.deepEqual(result, {
      code: 1, stdout: '', stderr: 'Failed to pull env (403): Role "viewer" is not permitted to perform "env:reveal".',
    });
  });
});
