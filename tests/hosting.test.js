import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { apiRequest } from '../src/core/apiClient.js';
import { describeServer, findServer, isHosted } from '../src/core/serverCheck.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
let copy = 0;

/** Vercel loads the file once per deploy, so each case loads a fresh copy. */
async function vercelConfig(t, apiUrl) {
  const before = process.env.API_URL;
  t.after(() => { if (before === undefined) delete process.env.API_URL; else process.env.API_URL = before; });
  t.mock.method(console, 'warn', () => {});
  if (apiUrl === undefined) delete process.env.API_URL;
  else process.env.API_URL = apiUrl;
  return (await import(`../vercel.mjs?copy=${copy++}`)).config;
}

describe('Vercel settings', () => {
  it('passes /api on to the server, however its address was pasted', async (t) => {
    for (const pasted of ['https://api.example.com', ' https://api.example.com/ ', 'api.example.com', 'https://api.example.com/api/health']) {
      const { rewrites } = await vercelConfig(t, pasted);
      assert.deepEqual(rewrites, [{ source: '/api/:path*', destination: 'https://api.example.com/api/:path*' }], pasted);
    }
  });

  it('deploys without a server, but never sends passwords unencrypted', async (t) => {
    assert.deepEqual((await vercelConfig(t, undefined)).rewrites, []);
    assert.deepEqual((await vercelConfig(t, '')).rewrites, []);
    await assert.rejects(vercelConfig(t, 'http://api.example.com'), /must start with https/);
  });
});

describe('Render settings', () => {
  const settings = read('render.yaml');

  it('only names settings the server knows, and files that exist', () => {
    const known = read('apps/server/src/config.js');
    const keys = [...settings.matchAll(/- key: (\w+)/g)].map(([, key]) => key);
    assert.ok(keys.length >= 6);
    for (const key of keys) assert.match(known, new RegExp(`^  ${key}:`, 'm'), key);
    for (const [, file] of settings.matchAll(/node (src\/\S+\.js)/g)) assert.ok(existsSync(new URL(`../apps/server/${file}`, import.meta.url)), file);
    assert.ok(read('apps/server/src/routes/coreRoutes.js').includes(`'${settings.match(/healthCheckPath: (\S+)/)[1]}'`));
  });

  it('holds no secret values', () => {
    for (const key of ['DATABASE_URL', 'MASTER_KEK_BASE64']) {
      assert.match(settings, new RegExp(`- key: ${key}\\b[^\\n]*\\n\\s+(?:sync: false|generateValue: true)`), key);
    }
  });
});

describe('finding the server', () => {
  /** Answers one check after another on a clock that only moves when someone waits. */
  async function check(answers, hosted) {
    let time = 0, waking = 0;
    const timeouts = [];
    const found = await findServer(async (timeoutMs) => {
      timeouts.push(timeoutMs);
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer === 'silence') { time += timeoutMs; throw new Error('timed out'); }
      if (typeof answer === 'number') throw Object.assign(new Error('refused'), { status: answer });
      return answer;
    }, { hosted, onWaking: () => { waking += 1; }, now: () => time, pause: async (ms) => { time += ms; } });
    return { found, tries: timeouts.length, waking: waking > 0, seconds: time / 1000 };
  }

  it('waits about a minute for a hosted server that is waking up', async () => {
    assert.deepEqual(await check([{ ok: true }], true), { found: 'online', tries: 1, waking: false, seconds: 0 });
    for (const asleep of ['silence', 502, 503, 504]) {
      const { found, waking } = await check([asleep, asleep, asleep, { ok: true }], true);
      assert.deepEqual([found, waking], ['online', true], String(asleep));
    }
  });

  it('stops waiting in the end, and at once when there is no server', async () => {
    const silent = await check(['silence'], true);
    assert.equal(silent.found, 'offline');
    assert.ok(silent.seconds > 90 && silent.seconds < 130, `${silent.seconds} s`);
    for (const refusal of [404, 500]) assert.deepEqual(await check([refusal], true), { found: 'offline', tries: 1, waking: false, seconds: 0 });
  });

  it('never waits for a server on this computer', async () => {
    for (const answer of ['silence', 503, 500]) assert.equal((await check([answer], false)).tries, 1, String(answer));
  });

  it('tells a website from this computer', () => {
    for (const name of ['repokit.vercel.app', 'localhost.example.com', '10.0.0.5']) assert.equal(isHosted(name), true, name);
    for (const name of ['localhost', 'app.localhost', '127.0.0.1', '[::1]', '', undefined]) assert.equal(isHosted(name), false, String(name));
  });

  it('never tells website visitors to start the server themselves', () => {
    for (const status of ['checking', 'waking', 'online', 'failing', 'offline']) {
      assert.doesNotMatch(Object.values(describeServer(status, true)).join(' '), /apps\/server|3001/, status);
    }
    assert.match(describeServer('offline', false).detail, /apps\/server on port 3001/);
  });

  it('tells a server with a problem from one that is waking up', () => {
    const { title, detail, hint } = describeServer('failing', true);
    assert.deepEqual([title, detail], ['Server problem', 'Could not load your account']);
    assert.match(hint, /has a problem right now/);
  });
});

describe('answers that are not from the server', () => {
  const page = '<!doctype html><title>Loading</title>';
  async function failure(t, status, body) {
    t.mock.method(globalThis, 'fetch', async () => new Response(body, { status }));
    return apiRequest('/api/projects').then(() => assert.fail('should have failed'), (error) => [error.status, error.message]);
  }

  it('explains a loading page instead of treating it as an answer', async (t) => {
    const waking = 'The server is still waking up. Try again in a minute.';
    assert.deepEqual(await failure(t, 200, page), [503, waking]);
    assert.deepEqual(await failure(t, 503, page), [503, waking]);
    assert.deepEqual(await failure(t, 502, ''), [502, waking]);
  });

  it('keeps the server’s own explanations', async (t) => {
    assert.deepEqual(await failure(t, 401, '{"error":"Invalid email or password."}'), [401, 'Invalid email or password.']);
    assert.deepEqual(await failure(t, 503, '{"error":"Paused."}'), [503, 'Paused.']);
    assert.deepEqual(await failure(t, 404, page), [404, 'Request failed (404)']);
  });

  it('explains a request that took too long', async (t) => {
    t.mock.method(globalThis, 'fetch', (url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    }));
    await assert.rejects(apiRequest('/api/projects', { timeoutMs: 5 }), /took too long to answer/);
  });

  it('explains a missing connection in place of the browser’s own words', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch'); });
    await assert.rejects(apiRequest('/api/projects'), { message: 'No connection to the server. Check your internet and try again.' });
  });
});
