import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { auditLogs, projectMemberships, projects, sessions, users } from '../db/schema.js';
import { appendAuditLog, lockProject } from '../lib/audit.js';
import { requireAuth, requireProjectRole, SESSION_COOKIE } from '../lib/authPlugin.js';
import {
  generateDek,
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyAuditChain,
  verifyPassword,
  wrapDek,
} from '../lib/crypto.js';
import { roleChangeError, ROLES } from '../lib/rbac.js';
import { createSignInLimit } from '../lib/signInLimit.js';

const signupSchema = z.object({
  email: z.string().email().max(200),
  name: z.string().min(1).max(120),
  password: z.string().min(10).max(200),
});

const loginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1),
});

const projectSchema = z.object({
  name: z.string().min(1).max(120),
});

const memberSchema = z.object({
  email: z.string().email(),
  role: z.enum(ROLES),
});

function slugify(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
}

export async function registerCoreRoutes(app, { db, config }) {
  const signInLimit = createSignInLimit();

  // Hosts ask this every few seconds, which would bury everything else in the log.
  app.get('/api/health', { logLevel: 'silent' }, async () => ({ ok: true, service: 'repokit-server' }));

  app.post('/api/auth/signup', async (request, reply) => {
    const parsed = signupSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid signup payload.' });

    const email = parsed.data.email.trim().toLowerCase();
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) return reply.code(409).send({ error: 'Account already exists.' });

    const passwordHash = hashPassword(parsed.data.password);
    const [user] = await db
      .insert(users)
      .values({ email, name: parsed.data.name.trim(), passwordHash })
      .returning({ id: users.id, email: users.email, name: users.name });

    const rawToken = generateOpaqueToken('rk_sess');
    const expiresAt = new Date(Date.now() + config.sessionTtlMs);
    await db.insert(sessions).values({ userId: user.id, tokenHash: sha256Hex(rawToken), expiresAt });

    reply.setCookie(SESSION_COOKIE, rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.secureCookies,
      path: '/',
      expires: expiresAt,
    });
    return reply.code(201).send({ user });
  });

  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid credentials payload.' });

    const email = parsed.data.email.trim().toLowerCase();
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    // Nothing here waits, so passwords sent at the same moment are still checked and counted one by one.
    let refused = signInLimit.refusal(email);
    if (!refused) {
      if (user && verifyPassword(parsed.data.password, user.passwordHash)) signInLimit.clear(email);
      else refused = signInLimit.countWrong(email);
    }
    if (refused) {
      if (refused.retryAfter) reply.header('Retry-After', refused.retryAfter);
      return reply.code(refused.status).send({ error: refused.error });
    }

    const rawToken = generateOpaqueToken('rk_sess');
    const expiresAt = new Date(Date.now() + config.sessionTtlMs);
    await db.insert(sessions).values({ userId: user.id, tokenHash: sha256Hex(rawToken), expiresAt });

    reply.setCookie(SESSION_COOKIE, rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.secureCookies,
      path: '/',
      expires: expiresAt,
    });
    return { user: { id: user.id, email: user.email, name: user.name } };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const rawToken = request.cookies?.[SESSION_COOKIE];
    if (rawToken) {
      await db.delete(sessions).where(eq(sessions.tokenHash, sha256Hex(rawToken)));
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    return { user: { id: user.userId, email: user.email, name: user.name } };
  });

  app.get('/api/projects', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const rows = await db
      .select({
        id: projects.id,
        name: projects.name,
        slug: projects.slug,
        role: projectMemberships.role,
        createdAt: projects.createdAt,
      })
      .from(projectMemberships)
      .innerJoin(projects, eq(projectMemberships.projectId, projects.id))
      .where(eq(projectMemberships.userId, user.userId));
    return { projects: rows };
  });

  app.post('/api/projects', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const parsed = projectSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Project name is required.' });

    const projectId = randomUUID();
    const dek = generateDek();
    const wrappedDek = wrapDek(dek, config.masterKek, projectId);

    const [created] = await db
      .insert(projects)
      .values({
        id: projectId,
        name: parsed.data.name.trim(),
        slug: slugify(parsed.data.name),
        wrappedDek,
        dekVersion: config.masterKekVersion,
        createdBy: user.userId,
      })
      .returning({ id: projects.id, name: projects.name, slug: projects.slug, createdAt: projects.createdAt });

    await db.insert(projectMemberships).values({
      projectId,
      userId: user.userId,
      role: 'owner',
    });

    await appendAuditLog(db, {
      projectId,
      actorId: user.userId,
      action: 'project:create',
      resourceId: projectId,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });

    return reply.code(201).send({ project: { ...created, role: 'owner' } });
  });

  app.post('/api/projects/:projectId/members', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'member:manage', {}, reply);
    if (!access) return;

    const parsed = memberSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Valid email and role required.' });

    const [targetUser] = await db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(eq(users.email, parsed.data.email.trim().toLowerCase()))
      .limit(1);
    if (!targetUser) return reply.code(404).send({ error: 'User not found.' });

    const refused = await db.transaction(async (tx) => {
      // Locked so two owners can't demote each other at the same time and leave none.
      await lockProject(tx, access.project.id);
      const members = await tx
        .select({ userId: projectMemberships.userId, role: projectMemberships.role })
        .from(projectMemberships)
        .where(eq(projectMemberships.projectId, access.project.id));
      const error = roleChangeError(members, {
        actorId: user.userId,
        targetId: targetUser.id,
        nextRole: parsed.data.role,
      });
      if (error) return error;

      await tx
        .insert(projectMemberships)
        .values({ projectId: access.project.id, userId: targetUser.id, role: parsed.data.role })
        .onConflictDoUpdate({
          target: [projectMemberships.projectId, projectMemberships.userId],
          set: { role: parsed.data.role },
        });

      await appendAuditLog(tx, {
        projectId: access.project.id,
        actorId: user.userId,
        action: 'member:upsert',
        resourceId: `${targetUser.id}:${parsed.data.role}`,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });
      return null;
    });
    if (refused) return reply.code(refused.status).send({ error: refused.error });

    return { member: { ...targetUser, role: parsed.data.role } };
  });

  app.get('/api/projects/:projectId/audit', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'env:audit_read', {}, reply);
    if (!access) return;

    const entries = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.projectId, access.project.id))
      .orderBy(asc(auditLogs.createdAt))
      .limit(500);

    const chain = verifyAuditChain(
      entries.map((e) => ({
        ...e,
        createdAt: e.createdAt instanceof Date ? e.createdAt.toISOString() : e.createdAt,
      })),
    );

    return { entries, integrity: chain };
  });
}
