import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { buildServer } from '../src/app.js';
import {
  computeAuditHash,
  decryptValue,
  encryptValue,
  generateDek,
  generateOpaqueToken,
  hashPassword,
  parseMasterKek,
  sha256Hex,
  unwrapDek,
  verifyAuditChain,
  verifyPassword,
  wrapDek,
} from '../src/lib/crypto.js';
import { canPerform } from '../src/lib/rbac.js';
import { validatePostgresUrl } from '../src/lib/ssrf.js';

describe('AES-256-GCM envelope encryption', () => {
  it('wraps/unwraps DEKs, enforces unique IVs, and rejects AAD tampering or wrong DEK', () => {
    const kek = parseMasterKek(randomBytes(32).toString('base64'));
    const dekA = generateDek();
    const dekB = generateDek();
    const wrapped = wrapDek(dekA, kek, 'proj-1');
    assert.deepEqual(unwrapDek(wrapped, kek, 'proj-1'), dekA);
    assert.throws(() => unwrapDek(wrapped, kek, 'proj-2'));

    const env1 = encryptValue('super-secret', dekA, 'proj-1:production:OPENAI_API_KEY');
    const env2 = encryptValue('super-secret', dekA, 'proj-1:production:OPENAI_API_KEY');
    assert.notEqual(env1.iv, env2.iv);
    assert.equal(decryptValue(env1, dekA, 'proj-1:production:OPENAI_API_KEY'), 'super-secret');
    assert.throws(() => decryptValue(env1, dekA, 'proj-1:staging:OPENAI_API_KEY'));
    assert.throws(() => decryptValue(env1, dekB, 'proj-1:production:OPENAI_API_KEY'));
  });

  it('hashes passwords securely and hashes opaque tokens deterministically', () => {
    const hash = hashPassword('correct horse battery staple');
    assert.equal(verifyPassword('correct horse battery staple', hash), true);
    assert.equal(verifyPassword('wrong password', hash), false);
    const tok = generateOpaqueToken('rk_pat');
    assert.ok(tok.startsWith('rk_pat_'));
    assert.equal(sha256Hex(tok).length, 64);
  });

  it('verifies hash-chained audit logs and detects mutation', () => {
    const e1 = { projectId: 'p1', actorId: 'u1', action: 'env:write', environment: 'dev', keyName: 'A', createdAt: '2026-01-01T00:00:00.000Z' };
    e1.prevHash = 'GENESIS';
    e1.entryHash = computeAuditHash('GENESIS', e1);
    const e2 = { projectId: 'p1', actorId: 'u1', action: 'env:reveal', environment: 'dev', keyName: 'A', createdAt: '2026-01-01T00:01:00.000Z' };
    e2.prevHash = e1.entryHash;
    e2.entryHash = computeAuditHash(e1.entryHash, e2);

    assert.equal(verifyAuditChain([e1, e2]).valid, true);
    const tampered = [{ ...e1, action: 'env:delete' }, e2];
    assert.equal(verifyAuditChain(tampered).valid, false);
  });
});

describe('RBAC & SSRF guards', () => {
  it('enforces environment-scoped RBAC permissions', () => {
    assert.equal(canPerform('viewer', 'env:list_keys'), true);
    assert.equal(canPerform('viewer', 'env:reveal', { environment: 'development' }), false);
    assert.equal(canPerform('developer', 'env:reveal', { environment: 'development' }), true);
    assert.equal(canPerform('developer', 'env:reveal', { environment: 'production' }), false);
    assert.equal(canPerform('admin', 'env:reveal', { environment: 'production' }), true);
    assert.equal(canPerform('admin', 'project:delete'), false);
    assert.equal(canPerform('owner', 'project:delete'), true);
    assert.equal(canPerform('developer', 'llm:key_delete'), false);
    assert.equal(canPerform('admin', 'llm:key_delete'), true);
    assert.equal(canPerform('owner', 'llm:key_delete'), true);
  });

  it('blocks loopback, metadata, and RFC1918 DB hosts in hosted mode', () => {
    assert.equal(validatePostgresUrl('postgresql://u:p@169.254.169.254:5432/db').ok, false);
    assert.equal(validatePostgresUrl('postgresql://u:p@127.0.0.1:5432/db').ok, false);
    assert.equal(validatePostgresUrl('postgresql://u:p@10.0.0.5:5432/db').ok, false);
    assert.equal(validatePostgresUrl('postgresql://u:p@db.example.com:5432/app').ok, true);
    assert.equal(validatePostgresUrl('postgresql://u:p@127.0.0.1:5432/db', { allowPrivateHosts: true }).ok, true);
    assert.equal(validatePostgresUrl('mysql://u:p@db.example.com:3306/app').ok, false);
  });
});

describe('Fastify server foundation', () => {
  it('responds to /api/health and rejects disallowed cross-origin writes', async () => {
    const app = await buildServer({
      db: {},
      config: {
        nodeEnv: 'test',
        masterKek: randomBytes(32),
        masterKekVersion: 1,
        allowedOrigins: ['http://localhost:5173'],
        allowPrivateDbHosts: false,
        sessionTtlMs: 3600_000,
        secureCookies: false,
      },
    });
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(health.statusCode, 200);
    assert.deepEqual(health.json(), { ok: true, service: 'repokit-server' });

    const csrf = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://evil.example' },
      payload: { email: 'a@b.com', password: 'x' },
    });
    assert.equal(csrf.statusCode, 403);
    await app.close();
  });
});
