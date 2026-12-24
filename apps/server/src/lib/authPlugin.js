import { and, eq, gt } from 'drizzle-orm';
import { projectMemberships, projects, sessions, users } from '../db/schema.js';
import { sha256Hex, unwrapDek } from './crypto.js';
import { canPerform } from './rbac.js';

export const SESSION_COOKIE = 'rk_session';

export async function getSessionUser(db, request) {
  const rawToken = request.cookies?.[SESSION_COOKIE];
  if (!rawToken) return null;
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const [row] = await db
    .select({
      sessionId: sessions.id,
      userId: users.id,
      email: users.email,
      name: users.name,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);
  return row || null;
}

export async function requireAuth(db, request, reply) {
  const user = await getSessionUser(db, request);
  if (!user) {
    reply.code(401).send({ error: 'Authentication required.' });
    return null;
  }
  return user;
}

export async function requireProjectRole(db, masterKek, user, projectId, action, context, reply) {
  const [row] = await db
    .select({
      role: projectMemberships.role,
      project: projects,
    })
    .from(projectMemberships)
    .innerJoin(projects, eq(projectMemberships.projectId, projects.id))
    .where(and(eq(projectMemberships.projectId, projectId), eq(projectMemberships.userId, user.userId)))
    .limit(1);

  if (!row) {
    reply.code(404).send({ error: 'Project not found.' });
    return null;
  }
  if (!canPerform(row.role, action, context)) {
    reply.code(403).send({ error: `Role "${row.role}" is not permitted to perform "${action}".` });
    return null;
  }
  const dek = unwrapDek(row.project.wrappedDek, masterKek, row.project.id);
  return { role: row.role, project: row.project, dek };
}
