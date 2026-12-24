import { desc, eq } from 'drizzle-orm';
import { auditLogs, projects } from '../db/schema.js';
import { computeAuditHash } from './crypto.js';

/** Holds a project's row until the transaction ends, so work that takes this lock runs one at a time. */
export async function lockProject(tx, projectId) {
  await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for('no key update');
}

export async function appendAuditLog(db, entry) {
  return db.transaction(async (tx) => {
    // Each entry links to the one before it. Without the lock, two simultaneous events link to the same one.
    await lockProject(tx, entry.projectId);

    const [latest] = await tx
      .select({ entryHash: auditLogs.entryHash, createdAt: auditLogs.createdAt })
      .from(auditLogs)
      .where(eq(auditLogs.projectId, entry.projectId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);

    // The chain is read back in createdAt order, so a time must never repeat or go backwards.
    const createdAt = new Date(Math.max(Date.now(), latest ? latest.createdAt.getTime() + 1 : 0));
    const prevHash = latest?.entryHash || 'GENESIS';
    const entryHash = computeAuditHash(prevHash, {
      ...entry,
      createdAt: createdAt.toISOString(),
    });

    const [inserted] = await tx
      .insert(auditLogs)
      .values({
        projectId: entry.projectId,
        actorId: entry.actorId || null,
        action: entry.action,
        environment: entry.environment || null,
        keyName: entry.keyName || null,
        resourceId: entry.resourceId || null,
        ipAddress: entry.ipAddress || null,
        userAgent: entry.userAgent ? String(entry.userAgent).slice(0, 240) : null,
        prevHash,
        entryHash,
        createdAt,
      })
      .returning();

    return inserted;
  });
}
