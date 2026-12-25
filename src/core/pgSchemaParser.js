import { applySchemaChanges, nameChecks, readColumn, readForeignKey, TABLE_NAME, takeChecks } from './pgSchemaChanges.js';
import {
  findMatchingParen, isRollbackFile, splitQualifiedName, splitTopLevelCommas, stripSqlComments, unquoteIdent, withoutRollbacks,
} from './sqlText.js';

export const SAMPLE_PG_SCHEMA = `-- RepoKit SaaS PostgreSQL Schema (demo)
CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id),
  email text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'developer',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id),
  name text NOT NULL,
  wrapped_dek text NOT NULL,
  dek_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.env_secrets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id),
  environment text NOT NULL,
  key_name text NOT NULL,
  ciphertext text NOT NULL,
  iv text NOT NULL,
  auth_tag text NOT NULL,
  updated_by uuid REFERENCES public.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, environment, key_name)
);

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id),
  actor_id uuid REFERENCES public.users(id),
  action text NOT NULL,
  environment text,
  key_name text,
  prev_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.prompt_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id),
  slug text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  system_prompt text NOT NULL DEFAULT '',
  user_template text NOT NULL,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.eval_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_id uuid NOT NULL REFERENCES public.prompt_templates(id),
  model text NOT NULL,
  status text NOT NULL DEFAULT 'completed',
  pass_rate numeric(5,2),
  total_tokens integer NOT NULL DEFAULT 0,
  estimated_cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  avg_latency_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE public.ticket_category AS ENUM ('billing', 'bug', 'security', 'other');

CREATE TABLE public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id),
  body text NOT NULL,
  category ticket_category NOT NULL,
  priority text NOT NULL CHECK (priority IN ('low', 'medium', 'high')),
  summary varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.env_secrets IS 'AES-256-GCM encrypted values; AAD binds project_id:environment:key_name.';
COMMENT ON COLUMN public.projects.wrapped_dek IS 'Per-project data encryption key wrapped by master KEK.';
`;

export function findSqlPaths(files) {
  return Object.keys(files || {}).filter((path) => /\.sql$/i.test(path) && !isRollbackFile(path)).sort();
}

/** One script from a loaded repository's .sql file records, in path order. */
export function sqlFromRepo(files) {
  return findSqlPaths(files).map((path) => `-- ${path}\n${files[path]?.content || ''}`).join('\n\n');
}

/** Reads every CREATE TABLE in a script that has no comments left. */
export function readTables(cleaned) {
  const tableMap = new Map();
  const relations = [];
  const warnings = [];
  const createdAt = new Map();

  const createRe = new RegExp(`CREATE\\s+(?:UNLOGGED\\s+|TEMP(?:ORARY)?\\s+)?TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${TABLE_NAME})\\s*\\(`, 'gi');
  let match;
  while ((match = createRe.exec(cleaned)) !== null) {
    const openIdx = match.index + match[0].length - 1;
    const closeIdx = findMatchingParen(cleaned, openIdx);
    if (closeIdx === -1) {
      warnings.push(`Unclosed CREATE TABLE block for ${match[1]}.`);
      continue;
    }
    const { schema, name } = splitQualifiedName(match[1]);
    if (!name) continue;
    const id = `${schema}.${name}`;
    const body = cleaned.slice(openIdx + 1, closeIdx);
    const entries = splitTopLevelCommas(body);
    const table = { id, schema, name, columns: [], checks: [], comment: '' };
    const pkCols = new Set();

    for (const entry of entries) {
      const upper = entry.toUpperCase();
      if (/^(?:CONSTRAINT\s+"?[\w$]+"?\s+)?PRIMARY\s+KEY\s*\(/.test(upper)) {
        const inner = entry.match(/\(([^)]+)\)/);
        if (inner) {
          inner[1].split(',').forEach((c) => pkCols.add(unquoteIdent(c)));
        }
        continue;
      }
      if (/^(?:CONSTRAINT\s+"?[\w$]+"?\s+)?FOREIGN\s+KEY\s*\(/.test(upper)) {
        relations.push(...readForeignKey(entry, table));
        continue;
      }
      if (/^(?:CONSTRAINT\s+"?[\w$]+"?\s+)?CHECK\b/.test(upper)) {
        table.checks.push(...takeChecks(entry).checks);
        continue;
      }
      if (/^(?:CONSTRAINT\s+"?[\w$]+"?\s+)?(?:UNIQUE|EXCLUDE)\b|^LIKE\s|^(?:FULLTEXT\s+|SPATIAL\s+)?(?:KEY|INDEX)\s+"[^"]+"\s*\(/.test(upper)) {
        continue;
      }
      readColumn(entry, table, relations);
    }

    for (const col of table.columns) {
      if (col.primaryKey) pkCols.add(col.name);
      if (pkCols.has(col.name)) {
        col.primaryKey = true;
        col.nullable = false;
      }
    }

    nameChecks(table);
    createdAt.set(id, match.index);
    tableMap.set(id, table);
  }
  return { tableMap, relations, warnings, createdAt };
}

/**
 * Parses PostgreSQL CREATE TABLE, CREATE TYPE, ALTER, and COMMENT ON statements
 * into normalized table nodes, enum values, and foreign-key relation edges.
 */
export function parsePostgresSchema(sqlText = '', { applyChanges = true } = {}) {
  const cleaned = stripSqlComments(withoutRollbacks(sqlText));
  const { tableMap, relations, warnings, createdAt } = readTables(cleaned);
  const enums = {};
  let match;

  if (applyChanges) applySchemaChanges(cleaned, { tableMap, relations, enums, createdAt });

  // A foreign key can sit in the column, in the table or in a later ALTER TABLE, and can be dropped again.
  for (const table of tableMap.values()) {
    for (const col of table.columns) col.foreignKey = relations.some((rel) => rel.fromTable === table.id && rel.fromColumn === col.name);
  }

  // Parse COMMENT ON TABLE / COLUMN
  const tableCommentRe = /COMMENT\s+ON\s+TABLE\s+("?[\w$]+"?(?:\."?[\w$]+"?)?)\s+IS\s+'((?:''|[^'])*)'/gi;
  while ((match = tableCommentRe.exec(cleaned)) !== null) {
    const target = splitQualifiedName(match[1]);
    const table = tableMap.get(`${target.schema}.${target.name}`);
    if (table) table.comment = match[2].replace(/''/g, "'");
  }
  const colCommentRe = /COMMENT\s+ON\s+COLUMN\s+("?[\w$]+"?(?:\."?[\w$]+"?)?)\.("?[\w$]+"?)\s+IS\s+'((?:''|[^'])*)'/gi;
  while ((match = colCommentRe.exec(cleaned)) !== null) {
    const target = splitQualifiedName(match[1]);
    const table = tableMap.get(`${target.schema}.${target.name}`);
    const col = table?.columns.find((c) => c.name === unquoteIdent(match[2]));
    if (col) col.comment = match[3].replace(/''/g, "'");
  }

  const dedupedRelations = Array.from(new Map(relations.map((r) => [r.id, r])).values()).filter(
    (rel) => tableMap.has(rel.fromTable) && tableMap.has(rel.toTable),
  );

  return {
    schemas: Array.from(new Set(Array.from(tableMap.values(), (t) => t.schema))).sort(),
    tables: Array.from(tableMap.values()),
    relations: dedupedRelations,
    enums,
    warnings,
  };
}

/**
 * Deterministic layered/grid auto-layout positions for React Flow ER tables.
 */
export function autoLayoutTables(tables = [], relations = []) {
  const depth = new Map();
  const inEdges = new Map();
  for (const t of tables) {
    depth.set(t.id, 0);
    inEdges.set(t.id, []);
  }
  for (const r of relations) {
    if (r.fromTable !== r.toTable && inEdges.has(r.fromTable)) {
      inEdges.get(r.fromTable).push(r.toTable);
    }
  }
  for (let pass = 0; pass < tables.length; pass += 1) {
    let changed = false;
    for (const t of tables) {
      const deps = inEdges.get(t.id) || [];
      let next = depth.get(t.id) || 0;
      for (const dep of deps) {
        const candidate = Math.min(4, (depth.get(dep) || 0) + 1);
        if (candidate > next) next = candidate;
      }
      if (next !== depth.get(t.id)) {
        depth.set(t.id, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const columns = new Map();
  for (const t of tables) {
    const col = depth.get(t.id) || 0;
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col).push(t);
  }

  const positions = {};
  const NODE_WIDTH = 256;
  const COL_GAP = 128;
  const COL_PITCH = NODE_WIDTH + COL_GAP;
  const MAX_PER_COLUMN = 4;
  const HEADER_HEIGHT = 44;
  const ROW_HEIGHT = 32;
  const ROW_GAP = 56;

  const colKeys = Array.from(columns.keys()).sort((a, b) => a - b);
  let xSlot = 0;
  for (const colIdx of colKeys) {
    const group = columns.get(colIdx);
    const subColCount = Math.max(1, Math.ceil(group.length / MAX_PER_COLUMN));
    const perSubCol = Math.ceil(group.length / subColCount);
    for (let s = 0; s < subColCount; s += 1) {
      const slice = group.slice(s * perSubCol, (s + 1) * perSubCol);
      let yCursor = 32;
      for (const table of slice) {
        positions[table.id] = { x: 32 + xSlot * COL_PITCH, y: yCursor };
        const estimatedHeight = HEADER_HEIGHT + Math.max(1, table.columns.length) * ROW_HEIGHT;
        yCursor += estimatedHeight + ROW_GAP;
      }
      xSlot += 1;
    }
  }
  return positions;
}

export function buildSchemaSummaryMarkdown(schema, notes = {}) {
  if (!schema || !schema.tables?.length) return '# Database Schema\n\nNo tables detected.';
  const lines = ['# PostgreSQL Schema Summary', ''];
  for (const table of schema.tables) {
    lines.push(`## \`${table.id}\``);
    if (table.comment) lines.push(`> ${table.comment}`);
    for (const col of table.columns) {
      const flags = [
        col.primaryKey ? 'PK' : '',
        col.foreignKey ? 'FK' : '',
        col.unique && !col.primaryKey ? 'UNIQUE' : '',
        col.nullable ? 'NULL' : 'NOT NULL',
      ].filter(Boolean).join(', ');
      const note = notes[`${table.id}.${col.name}`];
      const suffix = note ? ` — ${note}` : col.comment ? ` — ${col.comment}` : '';
      lines.push(`- \`${col.name}\` (\`${col.type}\`, ${flags})${suffix}`);
    }
    lines.push('');
  }
  if (schema.relations?.length) {
    lines.push('## Relationships');
    for (const rel of schema.relations) {
      lines.push(`- \`${rel.fromTable}.${rel.fromColumn}\` → \`${rel.toTable}.${rel.toColumn}\``);
    }
  }
  return lines.join('\n').trim();
}
