import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { mongoConnections } from '../db/schema.js';
import { appendAuditLog } from '../lib/audit.js';
import { requireAuth, requireProjectRole } from '../lib/authPlugin.js';
import { decryptValue, encryptValue } from '../lib/crypto.js';
import { MongoProblem, withMongo } from '../lib/mongoClient.js';
import { listCollections, livePipeline, readDocuments, validCollection } from '../lib/mongoReads.js';

const connectionSchema = z.object({
  name: z.string().trim().min(1).max(100).refine((name) => !name.includes('://')),
  connectionUrl: z.string().trim().min(12).max(4096),
  database: z.string().trim().max(63).optional(),
}).strict();
const collectionSchema = z.object({ collection: z.string().refine(validCollection) });
const part = z.string().max(16 * 1024);
const querySchema = collectionSchema.extend({
  query: z.object({
    mode: z.enum(['filter', 'pipeline']), text: part, sort: part.optional(), projection: part.optional(), limit: part.optional(),
  }).strict(),
}).strict();

const base = '/api/projects/:projectId/mongo/connections';
const mongoAad = (projectId, id) => `${projectId}:mongoconn:${id}`;
const summary = ({ id, name }) => ({ id, name });

export async function registerMongoRoutes(app, { db, config }, connect = withMongo) {
  function route(method, suffix, permission, handle) {
    app.route({ method, url: base + suffix, handler: async (request, reply) => {
      const user = await requireAuth(db, request, reply);
      if (!user) return;
      const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, permission, {}, reply);
      if (!access) return;
      const { project: { id: projectId }, dek } = access;
      const audit = (action, resourceId) => appendAuditLog(db, {
        projectId, actorId: user.userId, action, resourceId, ipAddress: request.ip, userAgent: request.headers['user-agent'],
      });
      const scope = eq(mongoConnections.projectId, projectId);
      const id = request.params.connectionId;
      let connection, where = scope;
      if (id) {
        if (!z.string().uuid().safeParse(id).success) return reply.code(404).send({ error: 'Connection not found.' });
        where = and(scope, eq(mongoConnections.id, id));
        [connection] = await db.select().from(mongoConnections).where(where).limit(1);
        if (!connection) return reply.code(404).send({ error: 'Connection not found.' });
      }
      function read(task) {
        const settings = JSON.parse(decryptValue(connection, dek, mongoAad(projectId, id)));
        return connect(settings, config, task);
      }
      try {
        return await handle({ body: request.body, reply, user, projectId, id, where, audit, read, dek });
      } catch (err) {
        if (err instanceof MongoProblem) return reply.code(err.status).send({ error: err.message });
        // No database URL, query, sample data or driver error in the response or server log.
        return reply.code(500).send({ error: 'The MongoDB request failed. Check the saved connection and try again.' });
      }
    } });
  }

  route('GET', '', 'schema:read', async ({ where }) => {
    const saved = await db.select({ id: mongoConnections.id, name: mongoConnections.name }).from(mongoConnections).where(where);
    return { connections: saved.map(summary) };
  });

  route('POST', '', 'db:connection_write', async ({ body, reply, user, projectId, dek, audit }) => {
    const parsed = connectionSchema.safeParse(body);
    if (!parsed.success) throw new MongoProblem('Provide a connection label and MongoDB URI.');
    const { name, ...settings } = parsed.data;
    const result = await connect(settings, config, listCollections);
    const id = randomUUID();
    const { ciphertext, iv, authTag } = encryptValue(JSON.stringify(settings), dek, mongoAad(projectId, id));
    await db.insert(mongoConnections).values({ id, name, projectId, ciphertext, iv, authTag, createdBy: user.userId });
    await audit('mongo:connection_create', id);
    return reply.code(201).send({ connection: { id, name }, ...result });
  });

  route('DELETE', '/:connectionId', 'db:connection_write', async ({ id, where, audit }) => {
    await db.delete(mongoConnections).where(where);
    await audit('mongo:connection_delete', id);
    return { ok: true };
  });

  route('POST', '/:connectionId/collections', 'schema:read', async ({ id, read, audit }) => {
    const result = await read(listCollections);
    await audit('mongo:collections', id);
    return result;
  });

  for (const op of ['sample', 'query']) {
    route('POST', '/:connectionId/' + op, 'schema:query', async ({ body, id, read, audit }) => {
      const parsed = (op === 'query' ? querySchema : collectionSchema.strict()).safeParse(body);
      if (!parsed.success) throw new MongoProblem('Check the collection name and query options.');
      const { collection, query } = parsed.data;
      const pipeline = query ? livePipeline(query) : null;
      const result = await read((database) => readDocuments(database, collection, pipeline));
      await audit('mongo:' + op, id);
      return result;
    });
  }
}
