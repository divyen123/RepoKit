import { and, eq } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';
import { dbConnections, schemaColumnNotes, schemaDiagrams } from '../db/schema.js';
import { appendAuditLog } from '../lib/audit.js';
import { requireAuth, requireProjectRole } from '../lib/authPlugin.js';
import { decryptValue, encryptValue } from '../lib/crypto.js';
import { createPublicOnlySocket, validatePostgresUrl } from '../lib/ssrf.js';

const MAX_ROWS = 500;
const MAX_RESULT_BYTES = 2 * 1024 * 1024;
const STATEMENT_TIMEOUT_MS = 5000;
const LOCK_TIMEOUT_MS = 1000;

const createConnectionSchema = z.object({
  name: z.string().min(1).max(100),
  connectionUrl: z.string().min(12).max(2048),
  sslRequired: z.boolean().default(true),
});

const querySchema = z.object({
  sql: z.string().min(1).max(20_000),
});

const diagramSchema = z.object({
  connectionId: z.string().uuid().optional(),
  name: z.string().min(1).max(120),
  positions: z.record(z.object({ x: z.number(), y: z.number() })).default({}),
  snapshot: z.record(z.any()).default({}),
});

const noteSchema = z.object({
  schemaName: z.string().min(1).max(128),
  tableName: z.string().min(1).max(128),
  columnName: z.string().min(1).max(128),
  note: z.string().max(1000),
});

export function dbConnAad(projectId, name) {
  return `${projectId}:dbconn:${name}`;
}

export function validateReadOnlySql(rawSql) {
  const cleaned = String(rawSql || '')
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  if (!cleaned) return { ok: false, error: 'SQL query is empty.' };
  const withoutTrailingSemi = cleaned.replace(/;+$/, '').trim();
  if (withoutTrailingSemi.includes(';')) {
    return { ok: false, error: 'Only a single SQL statement is permitted per run.' };
  }
  const firstWord = withoutTrailingSemi.split(/\s+/)[0]?.toUpperCase() || '';
  if (!['SELECT', 'WITH', 'EXPLAIN', 'VALUES', 'SHOW'].includes(firstWord)) {
    return { ok: false, error: 'Only read-only SELECT, WITH, EXPLAIN, VALUES, or SHOW statements are allowed.' };
  }
  return { ok: true, sql: withoutTrailingSemi };
}

function createTargetClient(connectionUrl, sslRequired, allowPrivateHosts) {
  const client = new pg.Client({
    stream: allowPrivateHosts ? undefined : createPublicOnlySocket,
    connectionString: connectionUrl,
    ssl: sslRequired ? { rejectUnauthorized: true } : false,
    connectionTimeoutMillis: 5000,
    query_timeout: STATEMENT_TIMEOUT_MS + 1000,
    statement_timeout: STATEMENT_TIMEOUT_MS,
  });
  // The query that was running reports a lost connection. Without a listener, it would also stop the server.
  client.on('error', () => {});
  return client;
}

/** Run inside a transaction. The fixed search_path makes PostgreSQL print every type name the same way. */
export async function introspectPostgres(client) {
  await client.query('SET LOCAL search_path TO public');
  const colsRes = await client.query(`
    SELECT
      c.table_schema,
      c.table_name,
      c.column_name,
      COALESCE(format_type(att.atttypid, att.atttypmod), c.data_type) AS data_type,
      c.is_nullable,
      c.column_default,
      CASE
        WHEN c.is_generated = 'ALWAYS' OR c.identity_generation = 'ALWAYS' THEN 'always'
        WHEN c.is_identity = 'YES' THEN 'default'
        ELSE ''
      END AS generated,
      pgd.description AS column_comment
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = c.table_schema
    LEFT JOIN pg_catalog.pg_class cls ON cls.relnamespace = n.oid AND cls.relname = c.table_name
    LEFT JOIN pg_catalog.pg_attribute att ON att.attrelid = cls.oid AND att.attname = c.column_name
    LEFT JOIN pg_catalog.pg_description pgd ON pgd.objoid = cls.oid AND pgd.objsubid = c.ordinal_position
    WHERE t.table_type = 'BASE TABLE'
      AND c.table_schema NOT IN ('pg_catalog', 'information_schema')
    ORDER BY c.table_schema, c.table_name, c.ordinal_position
  `);

  const pkRes = await client.query(`
    SELECT tc.table_schema, tc.table_name, kcu.column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.constraint_type = 'PRIMARY KEY'
      AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')
  `);
  const pkSet = new Set(pkRes.rows.map((r) => `${r.table_schema}.${r.table_name}.${r.column_name}`));

  const fkRes = await client.query(`
    SELECT
      tc.constraint_name,
      tc.table_schema AS from_schema,
      tc.table_name AS from_table,
      kcu.column_name AS from_column,
      ccu.table_schema AS to_schema,
      ccu.table_name AS to_table,
      ccu.column_name AS to_column
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')
  `);
  const fkSet = new Set(fkRes.rows.map((r) => `${r.from_schema}.${r.from_table}.${r.from_column}`));

  // Restrict the comparison to visible tables and ordinary column indexes. Exclude expression
  // text and predicates, which may contain literals. PK and single-column UNIQUE are column flags.
  const indexRes = await client.query(`
    SELECT ns.nspname AS table_schema, tab.relname AS table_name, idx.relname AS name,
           am.amname AS method, i.indisunique AS is_unique, con.contype AS constraint_type,
           (i.indpred IS NOT NULL OR i.indexprs IS NOT NULL OR i.indnatts <> i.indnkeyatts) AS complex,
           ARRAY(SELECT attr.attname::text FROM unnest(i.indkey) WITH ORDINALITY AS k(num, ord)
                 JOIN pg_catalog.pg_attribute attr ON attr.attrelid = tab.oid AND attr.attnum = k.num
                 ORDER BY k.ord) AS columns
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_class tab ON tab.oid = i.indrelid
      JOIN pg_catalog.pg_namespace ns ON ns.oid = tab.relnamespace
      JOIN pg_catalog.pg_class idx ON idx.oid = i.indexrelid
      JOIN pg_catalog.pg_am am ON am.oid = idx.relam
      LEFT JOIN pg_catalog.pg_constraint con ON con.conindid = idx.oid AND con.contype = 'u'
     WHERE NOT i.indisprimary AND i.indisvalid AND ns.nspname NOT IN ('pg_catalog','information_schema')
  `);

  const enumRes = await client.query(`
    SELECT n.nspname AS type_schema, t.typname AS type_name, e.enumlabel AS label
    FROM pg_catalog.pg_enum e
    JOIN pg_catalog.pg_type t ON t.oid = e.enumtypid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
    ORDER BY n.nspname, t.typname, e.enumsortorder
  `);
  const enums = {};
  for (const { type_schema: schema, type_name: name, label } of enumRes.rows) {
    (enums[schema === 'public' ? name : `${schema}.${name}`] ||= []).push(label);
  }

  const checkRes = await client.query(`
    SELECT n.nspname AS table_schema, cls.relname AS table_name, con.conname AS name, pg_get_constraintdef(con.oid) AS expression
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class cls ON cls.oid = con.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = cls.relnamespace
    WHERE con.contype = 'c' AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    ORDER BY con.conname
  `);

  const tableMap = new Map();
  const schemas = new Set();
  for (const row of colsRes.rows) {
    const id = `${row.table_schema}.${row.table_name}`;
    schemas.add(row.table_schema);
    if (!tableMap.has(id)) {
      tableMap.set(id, { id, schema: row.table_schema, name: row.table_name, columns: [], checks: [], comment: '' });
    }
    const key = `${id}.${row.column_name}`;
    tableMap.get(id).columns.push({
      name: row.column_name,
      type: row.data_type.replace(/"/g, ''),
      primaryKey: pkSet.has(key),
      foreignKey: fkSet.has(key),
      nullable: row.is_nullable === 'YES',
      unique: pkSet.has(key),
      defaultValue: row.column_default,
      generated: row.generated,
      comment: row.column_comment || '',
    });
  }

  for (const { table_schema: schema, table_name: table, name, expression } of checkRes.rows) {
    tableMap.get(`${schema}.${table}`)?.checks.push({ name, expression });
  }

  const relations = fkRes.rows.map((r) => ({
    id: `${r.from_schema}.${r.from_table}.${r.from_column}->${r.to_schema}.${r.to_table}.${r.to_column}`,
    name: r.constraint_name,
    fromTable: `${r.from_schema}.${r.from_table}`,
    fromColumn: r.from_column,
    toTable: `${r.to_schema}.${r.to_table}`,
    toColumn: r.to_column,
  }));

  const indexes = [];
  let skipped = 0;
  for (const row of indexRes.rows) {
    const table = tableMap.get(`${row.table_schema}.${row.table_name}`);
    if (!table) continue;
    if (row.complex || !row.columns.every((name) => table.columns.some((col) => col.name === name))) { skipped++; continue; }
    if (row.constraint_type === 'u' && row.columns.length === 1) {
      table.columns.find((col) => col.name === row.columns[0]).unique = true;
    } else indexes.push({ table: table.id, name: row.name, method: row.method, unique: row.is_unique, columns: row.columns });
  }
  return { schemas: Array.from(schemas).sort(), tables: Array.from(tableMap.values()), relations, enums, indexes, skipped };
}

/** The saved connection, as long as it belongs to the project. Knowing its id is not enough to reach it. */
async function requireConnection(db, projectId, connectionId, reply) {
  const [conn] = await db
    .select()
    .from(dbConnections)
    .where(and(eq(dbConnections.id, connectionId), eq(dbConnections.projectId, projectId)))
    .limit(1);
  if (!conn) reply.code(404).send({ error: 'Connection not found.' });
  return conn || null;
}

export async function registerSchemaRoutes(app, { db, config }) {
  app.get('/api/projects/:projectId/db/connections', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'schema:read', {}, reply);
    if (!access) return;

    const rows = await db
      .select({
        id: dbConnections.id,
        name: dbConnections.name,
        hostHint: dbConnections.hostHint,
        databaseHint: dbConnections.databaseHint,
        sslRequired: dbConnections.sslRequired,
        createdAt: dbConnections.createdAt,
      })
      .from(dbConnections)
      .where(eq(dbConnections.projectId, access.project.id));
    return { connections: rows };
  });

  app.post('/api/projects/:projectId/db/connections', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'db:connection_write', {}, reply);
    if (!access) return;

    const parsed = createConnectionSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid connection payload.' });

    const ssrf = validatePostgresUrl(parsed.data.connectionUrl, { allowPrivateHosts: config.allowPrivateDbHosts });
    if (!ssrf.ok) return reply.code(400).send({ error: ssrf.error });

    const envelope = encryptValue(parsed.data.connectionUrl, access.dek, dbConnAad(access.project.id, parsed.data.name));
    const [created] = await db
      .insert(dbConnections)
      .values({
        projectId: access.project.id,
        name: parsed.data.name.trim(),
        ciphertext: envelope.ciphertext,
        iv: envelope.iv,
        authTag: envelope.authTag,
        hostHint: `${ssrf.hostname}:${ssrf.port}`,
        databaseHint: ssrf.database,
        sslRequired: parsed.data.sslRequired,
        createdBy: user.userId,
      })
      .returning({
        id: dbConnections.id,
        name: dbConnections.name,
        hostHint: dbConnections.hostHint,
        databaseHint: dbConnections.databaseHint,
        sslRequired: dbConnections.sslRequired,
      });

    await appendAuditLog(db, {
      projectId: access.project.id,
      actorId: user.userId,
      action: 'db:connection_create',
      resourceId: created.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
    });
    return reply.code(201).send({ connection: created });
  });

  app.post('/api/projects/:projectId/db/connections/:connectionId/introspect', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'schema:read', {}, reply);
    if (!access) return;

    const conn = await requireConnection(db, access.project.id, request.params.connectionId, reply);
    if (!conn) return;

    const url = decryptValue(conn, access.dek, dbConnAad(access.project.id, conn.name));
    const ssrf = validatePostgresUrl(url, { allowPrivateHosts: config.allowPrivateDbHosts });
    if (!ssrf.ok) return reply.code(403).send({ error: ssrf.error });

    const client = createTargetClient(url, conn.sslRequired, config.allowPrivateDbHosts);
    try {
      await client.connect();
      await client.query(`BEGIN READ ONLY`);
      await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}ms'`);
      const schema = await introspectPostgres(client);
      await client.query('ROLLBACK');
      const notes = await db
        .select()
        .from(schemaColumnNotes)
        .where(eq(schemaColumnNotes.connectionId, conn.id));
      return { schema, notes };
    } catch (err) {
      return reply.code(400).send({ error: err?.message || 'Could not read the database schema.' });
    } finally {
      await client.end().catch(() => {});
    }
  });

  app.post('/api/projects/:projectId/db/connections/:connectionId/query', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'schema:query', {}, reply);
    if (!access) return;

    const parsed = querySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'SQL query is required.' });
    const guard = validateReadOnlySql(parsed.data.sql);
    if (!guard.ok) return reply.code(400).send({ error: guard.error });

    const conn = await requireConnection(db, access.project.id, request.params.connectionId, reply);
    if (!conn) return;

    const url = decryptValue(conn, access.dek, dbConnAad(access.project.id, conn.name));
    const ssrf = validatePostgresUrl(url, { allowPrivateHosts: config.allowPrivateDbHosts });
    if (!ssrf.ok) return reply.code(403).send({ error: ssrf.error });

    const client = createTargetClient(url, conn.sslRequired, config.allowPrivateDbHosts);
    const started = Date.now();
    try {
      await client.connect();
      // Defense in depth: combine read-only DB role with READ ONLY tx + tight timeouts + hard row/byte caps
      await client.query('BEGIN READ ONLY');
      await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}ms'`);
      await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT_MS}ms'`);
      const wrapped = `SELECT * FROM (${guard.sql}) AS _repokit_ro LIMIT ${MAX_ROWS + 1}`;
      const result = await client.query(wrapped);
      await client.query('ROLLBACK');

      const truncatedByRows = result.rows.length > MAX_ROWS;
      const sliced = truncatedByRows ? result.rows.slice(0, MAX_ROWS) : result.rows;
      let truncatedByBytes = false;
      const rows = [];
      let usedBytes = 0;
      for (const row of sliced) {
        const size = Buffer.byteLength(JSON.stringify(row), 'utf8');
        if (usedBytes + size > MAX_RESULT_BYTES) {
          truncatedByBytes = true;
          break;
        }
        usedBytes += size;
        rows.push(row);
      }

      await appendAuditLog(db, {
        projectId: access.project.id,
        actorId: user.userId,
        action: 'schema:query',
        resourceId: conn.id,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });

      return {
        columns: result.fields.map((f) => f.name),
        rows,
        rowCount: rows.length,
        truncated: truncatedByRows || truncatedByBytes,
        durationMs: Date.now() - started,
      };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      return reply.code(400).send({ error: err?.message || 'Query failed.' });
    } finally {
      await client.end().catch(() => {});
    }
  });

  app.get('/api/projects/:projectId/db/connections/:connectionId/notes', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'schema:read', {}, reply);
    if (!access) return;

    const conn = await requireConnection(db, access.project.id, request.params.connectionId, reply);
    if (!conn) return;

    const rows = await db
      .select()
      .from(schemaColumnNotes)
      .where(eq(schemaColumnNotes.connectionId, conn.id));
    return { notes: rows };
  });

  app.get('/api/projects/:projectId/db/diagrams', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'schema:read', {}, reply);
    if (!access) return;

    const rows = await db
      .select()
      .from(schemaDiagrams)
      .where(eq(schemaDiagrams.projectId, access.project.id));
    return { diagrams: rows };
  });

  app.put('/api/projects/:projectId/db/connections/:connectionId/notes', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'schema:note_write', {}, reply);
    if (!access) return;
    const parsed = noteSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid note payload.' });
    const conn = await requireConnection(db, access.project.id, request.params.connectionId, reply);
    if (!conn) return;

    const [saved] = await db
      .insert(schemaColumnNotes)
      .values({
        connectionId: conn.id,
        schemaName: parsed.data.schemaName,
        tableName: parsed.data.tableName,
        columnName: parsed.data.columnName,
        note: parsed.data.note,
        updatedBy: user.userId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          schemaColumnNotes.connectionId,
          schemaColumnNotes.schemaName,
          schemaColumnNotes.tableName,
          schemaColumnNotes.columnName,
        ],
        set: { note: parsed.data.note, updatedBy: user.userId, updatedAt: new Date() },
      })
      .returning();
    return { note: saved };
  });

  app.post('/api/projects/:projectId/db/diagrams', async (request, reply) => {
    const user = await requireAuth(db, request, reply);
    if (!user) return;
    const access = await requireProjectRole(db, config.masterKek, user, request.params.projectId, 'schema:note_write', {}, reply);
    if (!access) return;
    const parsed = diagramSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid diagram payload.' });
    const { connectionId = null } = parsed.data;
    if (connectionId && !(await requireConnection(db, access.project.id, connectionId, reply))) return;

    const [saved] = await db
      .insert(schemaDiagrams)
      .values({
        projectId: access.project.id,
        connectionId,
        name: parsed.data.name,
        positions: parsed.data.positions,
        snapshot: parsed.data.snapshot,
        updatedBy: user.userId,
      })
      .returning();
    return reply.code(201).send({ diagram: saved });
  });
}
