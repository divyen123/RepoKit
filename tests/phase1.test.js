import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildEnvExample,
  buildEnvMatrix,
  DEMO_ENV_FILES,
  diffEnvs,
  envFilesFromRepo,
  inferEnvName,
  parseEnvFile,
} from '../src/core/envMatrix.js';
import {
  autoLayoutTables,
  buildSchemaSummaryMarkdown,
  parsePostgresSchema,
  SAMPLE_PG_SCHEMA,
  sqlFromRepo,
} from '../src/core/pgSchemaParser.js';
import {
  evaluateVersionModel,
  extractPromptVariables,
  MODEL_CATALOG,
  renderPromptTemplate,
  runEvaluator,
  SAMPLE_PROMPT_WORKSPACE,
} from '../src/core/promptEval.js';

// What the workspace stores for each file of a loaded repository.
const repoFile = (content) => ({ content, ext: '', isSecretFile: false, secrets: [], size: content.length, tokenCount: 1 });

describe('envMatrix', () => {
  it('parses comments, quotes, export prefix, and duplicates', () => {
    const parsed = parseEnvFile([
      '# comment',
      'export API_KEY="secret-val"',
      "PORT='3000'",
      'HOST=localhost # inline comment',
      'PORT=4000',
    ].join('\n'));
    assert.equal(parsed.entries.API_KEY, 'secret-val');
    assert.equal(parsed.entries.PORT, '4000');
    assert.equal(parsed.entries.HOST, 'localhost');
    assert.equal(parsed.duplicates.length, 1);
    assert.equal(parsed.duplicates[0].key, 'PORT');
  });

  it('builds masked cross-environment matrix, flags missing keys, and sanitizes .env.example', () => {
    const matrix = buildEnvMatrix(DEMO_ENV_FILES);
    assert.deepEqual(matrix.environments, ['development', 'staging', 'production']);
    assert.ok(matrix.summary.missingRows > 0);
    const apiKeyRow = matrix.rows.find((r) => r.key === 'OPENAI_API_KEY');
    const portRow = matrix.rows.find((r) => r.key === 'PORT');
    assert.equal(portRow.riskCount, 0);
    assert.ok(apiKeyRow.riskCount > 0);
    assert.equal(apiKeyRow.sensitive, true);
    assert.equal(apiKeyRow.cells.production.present, false);
    assert.ok(apiKeyRow.cells.development.masked.includes('•••'));
    assert.ok(!apiKeyRow.cells.development.masked.includes('0000000000000001'));

    const example = buildEnvExample(matrix.rows);
    assert.match(example, /^OPENAI_API_KEY=$/m);
    assert.ok(!example.includes('dev_pass'));
    assert.ok(!example.includes('prod_pass'));
    assert.equal(inferEnvName('.env.staging'), 'staging');

    const diff = diffEnvs({ A: '1', B: '2' }, { B: '3', C: '4' });
    assert.deepEqual(diff, { added: ['C'], removed: ['A'], changed: ['B'], unchanged: [] });
  });

  it('imports the keys of a loaded repository, keeping both .env and .env.local', () => {
    const matrix = buildEnvMatrix(envFilesFromRepo({
      '.env': repoFile('PORT=3000\nHOST=localhost'),
      '.env.local': repoFile('PORT=4000'),
      'api/.env.production': repoFile('PORT=80'),
      'src/env.js': repoFile('export const NOT_AN_ENV_FILE = 1;'),
    }));
    assert.deepEqual(matrix.environments, ['development', 'production']);
    assert.deepEqual(matrix.rows.map((r) => [r.key, r.cells.development.value, r.cells.production.value]), [
      ['HOST', 'localhost', ''],
      ['PORT', '4000', '80'],
    ]);
    assert.deepEqual(envFilesFromRepo(null), {});
  });
});

describe('pgSchemaParser', () => {
  it('parses PostgreSQL tables, PK/FK constraints, comments, layout, and markdown summary', () => {
    const parsed = parsePostgresSchema(SAMPLE_PG_SCHEMA);
    assert.ok(parsed.tables.length >= 7);
    assert.ok(parsed.relations.length >= 7);
    const secretsTable = parsed.tables.find((t) => t.id === 'public.env_secrets');
    assert.ok(secretsTable);
    assert.match(secretsTable.comment, /AES-256-GCM/);
    const projectIdCol = secretsTable.columns.find((c) => c.name === 'project_id');
    assert.equal(projectIdCol.foreignKey, true);
    assert.equal(projectIdCol.nullable, false);

    const positions = autoLayoutTables(parsed.tables, parsed.relations);
    assert.equal(Object.keys(positions).length, parsed.tables.length);
    const md = buildSchemaSummaryMarkdown(parsed, { 'public.env_secrets.ciphertext': 'Base64 GCM payload' });
    assert.match(md, /Base64 GCM payload/);
    assert.match(md, /public\.env_secrets\.project_id/);
  });

  it('handles ALTER TABLE foreign keys cleanly', () => {
    const parsed = parsePostgresSchema(`
      CREATE TABLE a (id uuid PRIMARY KEY);
      CREATE TABLE b (id uuid PRIMARY KEY, a_id uuid NOT NULL);
      ALTER TABLE b ADD CONSTRAINT fk_b_a FOREIGN KEY (a_id) REFERENCES a(id);
    `);
    assert.equal(parsed.relations.length, 1);
    assert.equal(parsed.tables.find((t) => t.name === 'b').columns.find((c) => c.name === 'a_id').foreignKey, true);
  });

  it('imports every table of a loaded repository, in file order', () => {
    const sql = sqlFromRepo({
      'db/002_orders.sql': repoFile('CREATE TABLE orders (id uuid PRIMARY KEY, user_id uuid REFERENCES users(id));'),
      'db/001_users.sql': repoFile('CREATE TABLE users (id uuid PRIMARY KEY);'),
      'src/app.js': repoFile('CREATE TABLE ignored (id int);'),
    });
    const parsed = parsePostgresSchema(sql);
    assert.deepEqual(parsed.tables.map((t) => t.name), ['users', 'orders']);
    assert.equal(parsed.relations.length, 1);
    assert.equal(sqlFromRepo(null), '');
  });

  it('wraps dense layers and leaves non-overlapping spacing for 16-table schemas', () => {
    const tables = [
      { id: 'public.users', columns: Array.from({ length: 5 }, (_, i) => ({ name: `c${i}` })) },
      { id: 'public.projects', columns: Array.from({ length: 7 }, (_, i) => ({ name: `c${i}` })) },
      ...Array.from({ length: 14 }, (_, idx) => ({
        id: `public.t_${idx}`,
        columns: Array.from({ length: 10 }, (_, i) => ({ name: `c${i}` })),
      })),
    ];
    const relations = tables.slice(2).map((t) => ({
      fromTable: t.id,
      toTable: 'public.projects',
    }));
    relations.push({ fromTable: 'public.projects', toTable: 'public.users' });

    const positions = autoLayoutTables(tables, relations);
    const rects = tables.map((t) => ({
      id: t.id,
      x: positions[t.id].x,
      y: positions[t.id].y,
      w: 256,
      h: 44 + t.columns.length * 32,
    }));
    const distinctCols = new Set(rects.map((r) => r.x));
    assert.ok(distinctCols.size >= 4, 'dense layer should wrap across multiple columns');
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        const overlaps = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        assert.equal(overlaps, false, `${a.id} overlaps ${b.id}`);
      }
    }
  });
});

describe('promptEval', () => {
  it('extracts and interpolates variables and detects missing values', () => {
    const vars = extractPromptVariables('Hi {{name}}, ticket {{ id }} for {{name}}');
    assert.deepEqual(vars, ['name', 'id']);
    const rendered = renderPromptTemplate('Hi {{name}}, {{missing}}', { name: 'Ada' });
    assert.equal(rendered.rendered, 'Hi Ada, {{missing}}');
    assert.deepEqual(rendered.missing, ['missing']);
  });

  it('evaluates regex, json_valid, and json_schema and aggregates metrics', () => {
    assert.equal(runEvaluator({ type: 'json_valid' }, '{"ok":true}').pass, true);
    assert.equal(runEvaluator({ type: 'json_valid' }, 'nope').pass, false);
    assert.equal(runEvaluator({ type: 'regex', pattern: 'billing|invoice' }, 'Duplicate invoice').pass, true);

    const v1Res = evaluateVersionModel({
      version: SAMPLE_PROMPT_WORKSPACE.versions[0],
      modelId: 'gpt-6-luna',
      cases: SAMPLE_PROMPT_WORKSPACE.cases,
      evaluator: SAMPLE_PROMPT_WORKSPACE.evaluator,
    });
    const v2Res = evaluateVersionModel({
      version: SAMPLE_PROMPT_WORKSPACE.versions[1],
      modelId: 'gpt-6-luna',
      cases: SAMPLE_PROMPT_WORKSPACE.cases,
      evaluator: SAMPLE_PROMPT_WORKSPACE.evaluator,
    });
    assert.equal(v1Res.passed, 0);
    assert.equal(v2Res.passed, 3);
    assert.equal(v2Res.passRate, 100);
    assert.ok(v2Res.totalTokens > 0);
    assert.ok(v2Res.totalCostUsd > 0);
  });

  it('has a sample answer for every model it offers', () => {
    const [, version] = SAMPLE_PROMPT_WORKSPACE.versions;
    for (const { id } of MODEL_CATALOG) {
      const { rows } = evaluateVersionModel({ ...SAMPLE_PROMPT_WORKSPACE, version, modelId: id });
      assert.ok(rows.every((row) => row.actual), id);
    }
  });
});
