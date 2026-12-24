import { and, desc, eq, gt, isNull, notLike, sql } from 'drizzle-orm';
import { z } from 'zod';
import { envSecrets, envShareLinks, personalAccessTokens, projects, users } from '../db/schema.js';
import { appendAuditLog } from '../lib/audit.js';
import { requireAuth, requireProjectRole } from '../lib/authPlugin.js';
import {
  decryptValue,
  encryptValue,
  generateOpaqueToken,
  sha256Hex,
  unwrapDek,
} from '../lib/crypto.js';
import { canPerform } from '../lib/rbac.js';

const SENSITIVE_KEY_RE = /(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|AUTH|DATABASE_URL|REDIS_URL|CREDENTIAL|SIGNING)/i;
const ENV_NAME_RE = /^[a-z0-9_-]{1,32}$/;
const KEY_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/;
const HIDDEN_PREVIEW = '••••';

const upsertSecretSchema = z.object({
  value: z.string().max(16384),
});

const shareSchema = z.object({
  ttlMinutes: z.coerce.number().int().min(1).max(1440).default(60),
});

const createPatSchema = z.object({
  label: z.string().min(1).max(80),
  allowedEnvs: z.array(z.string().regex(ENV_NAME_RE)).min(1).max(10),
  expiresInDays: z.coerce.number().int().min(1).max(365).default(30),
});

const tokenIdSchema = z.string().uuid();

/** Everyone can cancel their own tokens. Admins can cancel any token in the project. */
function canCancelToken(role, token, user) {
  return token.userId === user.userId || canPerform(role, 'token:cancel_any');
}

function maskPreview(raw) {
  const s = String(raw || '');
  if (s.length <= 8) return HIDDEN_PREVIEW;
  return `${s.slice(0, 4)}•••${s.slice(-2)}`;
}

/** Older versions saved some previews as readable text. This hides the ones still in the database. */
export async function hideReadablePreviews(db) {
  await db
    .update(envSecrets)
    .set({ maskedPreview: HIDDEN_PREVIEW })
    .where(notLike(envSecrets.maskedPreview, '%•••%'));
}

export function secretAad(projectId, environment, keyName) {
  return `${projectId}:env:${environment}:${keyName}`;
}

export async function registerEnvRoutes(app, { db, config }) {
  app.get('/api/projects/:projectId/env', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'env:list_keys', {}, reply);
    if (!access) return;

    const rows = await db
      .select({
        id: envSecrets.id,
        environment: envSecrets.environment,
        keyName: envSecrets.keyName,
        maskedPreview: envSecrets.maskedPreview,
        isSensitive: envSecrets.isSensitive,
        updatedAt: envSecrets.updatedAt,
      })
      .from(envSecrets)
      .where(eq(envSecrets.projectId, access.project.id));

    // Covers readable previews that hideReadablePreviews has not reached yet.
    const keys = rows.map((row) => (
      row.maskedPreview.includes('•••') ? row : { ...row, maskedPreview: HIDDEN_PREVIEW }
    ));
    return { keys };
  });

  app.put('/api/projects/:projectId/env/:env/:keyName', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const environment = String(request.params.env || '').toLowerCase();
    const keyName = String(request.params.keyName || '');
    if (!ENV_NAME_RE.test(environment) || !KEY_NAME_RE.test(keyName)) {
      return reply.code(400).send({ error: 'Invalid environment or key name.' });
    }

    const access = await requireProjectRole(
      db, config.masterKek, user, request.params.projectId, 'env:write', { environment }, reply,
    );
    if (!access) return;

    const parsed = upsertSecretSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid secret value.' });

    const isSensitive = SENSITIVE_KEY_RE.test(keyName);
    const envelope = encryptValue(parsed.data.value, access.dek, secretAad(access.project.id, environment, keyName));
    const preview = maskPreview(parsed.data.value);

    const [saved] = await db
      .insert(envSecrets)
      .values({
        projectId: access.project.id,
        environment,
        keyName,
        ciphertext: envelope.ciphertext,
        iv: envelope.iv,
        authTag: envelope.authTag,
        maskedPreview: preview,
        isSensitive,
        updatedBy: user.userId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [envSecrets.projectId, envSecrets.environment, envSecrets.keyName],
        set: {
          ciphertext: envelope.ciphertext,
          iv: envelope.iv,
          authTag: envelope.authTag,
          maskedPreview: preview,
          isSensitive,
          updatedBy: user.userId,
          updatedAt: new Date(),
        },
      })
      .returning({
        id: envSecrets.id,
        environment: envSecrets.environment,
        keyName: envSecrets.keyName,
        maskedPreview: envSecrets.maskedPreview,
        isSensitive: envSecrets.isSensitive,
        updatedAt: envSecrets.updatedAt,
      });

    await appendAuditLog(db, {
      projectId: access.project.id,
      actorId: user.userId,
      action: 'env:write',
      environment,
      keyName,
      resourceId: saved.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });

    return { key: saved };
  });

  app.post('/api/projects/:projectId/env/:env/:keyName/reveal', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const environment = String(request.params.env || '').toLowerCase();
    const keyName = String(request.params.keyName || '');
    const access = await requireProjectRole(
      db, config.masterKek, user, request.params.projectId, 'env:reveal', { environment }, reply,
    );
    if (!access) return;

    const [row] = await db
      .select()
      .from(envSecrets)
      .where(and(
        eq(envSecrets.projectId, access.project.id),
        eq(envSecrets.environment, environment),
        eq(envSecrets.keyName, keyName),
      ))
      .limit(1);
    if (!row) return reply.code(404).send({ error: 'Key not found.' });

    const value = decryptValue(row, access.dek, secretAad(access.project.id, environment, keyName));

    await appendAuditLog(db, {
      projectId: access.project.id,
      actorId: user.userId,
      action: 'env:reveal',
      environment,
      keyName,
      resourceId: row.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });

    reply.header('Cache-Control', 'no-store');
    return { keyName, environment, value };
  });

  app.post('/api/projects/:projectId/env/:env/:keyName/share', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const environment = String(request.params.env || '').toLowerCase();
    const keyName = String(request.params.keyName || '');
    const access = await requireProjectRole(
      db, config.masterKek, user, request.params.projectId, 'env:share', { environment }, reply,
    );
    if (!access) return;

    const parsed = shareSchema.safeParse(request.body || {});
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid TTL.' });

    const [row] = await db
      .select()
      .from(envSecrets)
      .where(and(
        eq(envSecrets.projectId, access.project.id),
        eq(envSecrets.environment, environment),
        eq(envSecrets.keyName, keyName),
      ))
      .limit(1);
    if (!row) return reply.code(404).send({ error: 'Key not found.' });

    const rawToken = generateOpaqueToken('rk_share');
    const expiresAt = new Date(Date.now() + parsed.data.ttlMinutes * 60_000);
    const [link] = await db
      .insert(envShareLinks)
      .values({
        projectId: access.project.id,
        environment,
        keyName,
        tokenHash: sha256Hex(rawToken),
        ciphertext: row.ciphertext,
        iv: row.iv,
        authTag: row.authTag,
        createdBy: user.userId,
        expiresAt,
      })
      .returning({ id: envShareLinks.id, expiresAt: envShareLinks.expiresAt });

    await appendAuditLog(db, {
      projectId: access.project.id,
      actorId: user.userId,
      action: 'env:share_create',
      environment,
      keyName,
      resourceId: link.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });

    reply.header('Cache-Control', 'no-store');
    return reply.code(201).send({ token: rawToken, expiresAt: link.expiresAt });
  });

  app.post('/api/share/:token/consume', async (request, reply) => {
    const tokenHash = sha256Hex(String(request.params.token || ''));
    const now = new Date();
    // Atomic single-use update prevents concurrent double-read race conditions
    const consumed = await db
      .update(envShareLinks)
      .set({ consumedAt: now })
      .where(and(
        eq(envShareLinks.tokenHash, tokenHash),
        isNull(envShareLinks.consumedAt),
        gt(envShareLinks.expiresAt, now),
      ))
      .returning();

    if (consumed.length === 0) {
      return reply.code(410).send({ error: 'Share link is invalid, expired, or already used.' });
    }
    const link = consumed[0];
    const [proj] = await db.select().from(projects).where(eq(projects.id, link.projectId)).limit(1);
    if (!proj) return reply.code(404).send({ error: 'Project missing.' });

    const dek = unwrapDek(proj.wrappedDek, config.masterKek, proj.id);
    const value = decryptValue(link, dek, secretAad(proj.id, link.environment, link.keyName));

    await appendAuditLog(db, {
      projectId: proj.id,
      actorId: null,
      action: 'env:share_consume',
      environment: link.environment,
      keyName: link.keyName,
      resourceId: link.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });

    reply.header('Cache-Control', 'no-store');
    return { keyName: link.keyName, environment: link.environment, value };
  });

  app.get('/api/projects/:projectId/tokens', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'env:list_keys', {}, reply);
    if (!access) return;

    const rows = await db
      .select({
        id: personalAccessTokens.id,
        label: personalAccessTokens.label,
        tokenPrefix: personalAccessTokens.tokenPrefix,
        allowedEnvs: personalAccessTokens.allowedEnvs,
        expiresAt: personalAccessTokens.expiresAt,
        lastUsedAt: personalAccessTokens.lastUsedAt,
        userId: personalAccessTokens.userId,
        owner: users.name,
      })
      .from(personalAccessTokens)
      .innerJoin(users, eq(personalAccessTokens.userId, users.id))
      .where(and(
        eq(personalAccessTokens.projectId, access.project.id),
        isNull(personalAccessTokens.revokedAt),
        gt(personalAccessTokens.expiresAt, new Date()),
      ))
      .orderBy(desc(personalAccessTokens.createdAt));
    return {
      tokens: rows.map(({ userId, ...token }) => ({
        ...token,
        mine: userId === user.userId,
        canCancel: canCancelToken(access.role, { userId }, user),
      })),
    };
  });

  app.post('/api/projects/:projectId/tokens', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const parsed = createPatSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid token settings.' });

    for (const env of parsed.data.allowedEnvs) {
      const check = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'env:reveal', { environment: env }, reply);
      if (!check) return;
    }

    const rawToken = generateOpaqueToken('rk_pat');
    const expiresAt = new Date(Date.now() + parsed.data.expiresInDays * 86400_000);
    const [created] = await db
      .insert(personalAccessTokens)
      .values({
        projectId: request.params.projectId,
        userId: user.userId,
        label: parsed.data.label.trim(),
        tokenPrefix: rawToken.slice(0, 12),
        tokenHash: sha256Hex(rawToken),
        allowedEnvs: parsed.data.allowedEnvs,
        expiresAt,
      })
      .returning({
        id: personalAccessTokens.id,
        label: personalAccessTokens.label,
        tokenPrefix: personalAccessTokens.tokenPrefix,
        allowedEnvs: personalAccessTokens.allowedEnvs,
        expiresAt: personalAccessTokens.expiresAt,
      });

    await appendAuditLog(db, {
      projectId: request.params.projectId,
      actorId: user.userId,
      action: 'pat:create',
      resourceId: created.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });

    reply.header('Cache-Control', 'no-store');
    return reply.code(201).send({ token: rawToken, metadata: created });
  });

  app.delete('/api/projects/:projectId/tokens/:tokenId', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'env:list_keys', {}, reply);
    if (!access) return;
    const parsedId = tokenIdSchema.safeParse(request.params.tokenId);
    if (!parsedId.success) return reply.code(400).send({ error: 'Invalid token ID.' });

    const [token] = await db
      .select({ id: personalAccessTokens.id, userId: personalAccessTokens.userId, revokedAt: personalAccessTokens.revokedAt })
      .from(personalAccessTokens)
      .where(and(eq(personalAccessTokens.id, parsedId.data), eq(personalAccessTokens.projectId, access.project.id)))
      .limit(1);
    if (!token) return reply.code(404).send({ error: 'Token not found.' });
    if (!canCancelToken(access.role, token, user)) {
      return reply.code(403).send({ error: 'Only an admin can cancel someone else\'s token.' });
    }
    if (token.revokedAt) return { ok: true }; // someone else was faster

    await db.update(personalAccessTokens).set({ revokedAt: new Date() }).where(eq(personalAccessTokens.id, token.id));
    await appendAuditLog(db, {
      projectId: access.project.id,
      actorId: user.userId,
      action: 'pat:cancel',
      resourceId: token.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
    return { ok: true };
  });

  app.get('/api/cli/env/pull', async (request, reply) => {
    const auth = String(request.headers.authorization || '');
    if (!auth.startsWith('Bearer rk_pat_')) {
      return reply.code(401).send({ error: 'Bearer PAT token required.' });
    }
    const rawToken = auth.slice(7).trim();
    const environment = String(request.query.environment || 'development').toLowerCase();
    if (!ENV_NAME_RE.test(environment)) {
      return reply.code(400).send({ error: 'Invalid environment name.' });
    }

    const [pat] = await db
      .select()
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.tokenHash, sha256Hex(rawToken)))
      .limit(1);
    if (!pat) return reply.code(401).send({ error: 'This token is not valid.' });
    if (pat.revokedAt) return reply.code(401).send({ error: 'This token was cancelled.' });
    if (!(pat.expiresAt > new Date())) return reply.code(401).send({ error: 'This token has expired.' });

    const allowed = Array.isArray(pat.allowedEnvs) ? pat.allowedEnvs : [];
    if (!allowed.includes(environment)) {
      return reply.code(403).send({ error: `Token is not scoped for "${environment}".` });
    }

    // Checked on every download, as on the website, so a token never reads more than its owner may read now.
    const access = await requireProjectRole(
      db, config.masterKek, { userId: pat.userId }, pat.projectId, 'env:reveal', { environment }, reply,
    );
    if (!access) return;
    const { project, dek } = access;

    const rows = await db
      .select()
      .from(envSecrets)
      .where(and(eq(envSecrets.projectId, project.id), eq(envSecrets.environment, environment)));

    const entries = {};
    for (const row of rows) {
      entries[row.keyName] = decryptValue(row, dek, secretAad(project.id, environment, row.keyName));
    }

    await db
      .update(personalAccessTokens)
      .set({ lastUsedAt: sql`now()` })
      .where(eq(personalAccessTokens.id, pat.id));

    await appendAuditLog(db, {
      projectId: project.id,
      actorId: pat.userId,
      action: 'cli:pull',
      environment,
      resourceId: pat.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });

    reply.header('Cache-Control', 'no-store');
    return { project: project.slug, environment, entries };
  });
}
