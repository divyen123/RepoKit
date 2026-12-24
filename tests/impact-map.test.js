import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildImpactGraph } from '../src/core/impact/graph.js';
import { buildVerification, contextSelection, impactPaths, impactReport } from '../src/core/impact/report.js';
import { buildTraceIndex, listTargets, traceTarget } from '../src/core/impact/trace.js';
import { analyzeRepository } from '../src/core/repository/repositoryAnalyzer.js';

function project(contents) {
  const files = Object.entries(contents).map(([path, content]) => ({ path, content }));
  const analysis = analyzeRepository({ name: 'fixture', files });
  const index = buildTraceIndex(files);
  const trace = (request, options) => traceTarget(index, analysis, request, options);
  const paths = (request) => trace(request).findings.filter((f) => !f.virtual).map((f) => f.path).sort();
  const screens = (request) => trace(request).findings.filter((f) => f.screen).map((f) => f.path).sort();
  const find = (request, path) => trace(request).findings.find((f) => f.path === path);
  const checklist = (result) => buildVerification(result, analysis, Object.fromEntries(files.map((f) => [f.path, f])));
  return { analysis, index, trace, paths, screens, find, checklist };
}
const column = (table, name) => ({ kind: 'column', table, column: name });
const env = (key) => ({ kind: 'env', key });

const DRIZZLE_APP = {
  'server/schema.js': "import { pgTable, text } from 'drizzle-orm/pg-core';\nexport const secrets = pgTable('secrets', { id: text('id'), maskedPreview: text('masked_preview') });\nexport const llmKeys = pgTable('llm_keys', { id: text('id'), maskedPreview: text('masked_preview') });\n",
  'server/routes.js': "import { secrets, llmKeys } from './schema.js';\nexport async function vaultRoutes(app) {\n  app.get('/api/projects/:id/env', async () => db.select({ maskedPreview: secrets.maskedPreview }).from(secrets));\n  app.get('/api/projects/:id/llm', async () => db.select({ maskedPreview: llmKeys.maskedPreview }).from(llmKeys));\n}\n",
  'web/Vault.jsx': 'export default function Vault({ id }) { const rows = api(`/api/projects/${id}/env`); return <td>{rows.maskedPreview}</td>; }\n',
  'web/LlmKeys.jsx': 'export default function LlmKeys({ id }) { const rows = api(`/api/projects/${id}/llm`); return <td>{rows.maskedPreview}</td>; }\n',
  'web/App.jsx': "import { lazy } from 'react';\nconst Vault = lazy(() => import('./Vault.jsx'));\nexport default function App() { return <Vault />; }\n",
};

const PRISMA_APP = {
  'prisma/schema.prisma': 'model User {\n  id Int @id\n  firstName String @map("first_name")\n  apiKeyHash String\n  @@map("users")\n}\nmodel Post {\n  id Int @id\n  title String\n}\n',
  'server/db.js': "import { PrismaClient } from '@prisma/client';\nexport const prisma = new PrismaClient({ url: process.env.DATABASE_URL });\n",
  'server/users.js': "import { prisma } from './db.js';\nexport async function listUsers(req, res) { res.json(await prisma.user.findMany({ select: { firstName: true } })); }\nexport async function listPosts(req, res) { res.json(await prisma.post.findMany()); }\n",
  'server/router.js': "import express from 'express';\nimport { listUsers, listPosts } from './users.js';\nconst router = express.Router();\nrouter.get('/', listUsers);\nrouter.get('/posts', listPosts);\nexport default router;\n",
  'server/index.js': "import express from 'express';\nimport usersRouter from './router.js';\nconst app = express();\napp.use('/api/users', usersRouter);\napp.listen(process.env.PORT || 3000);\n",
  'client/useUsers.js': "import axios from 'axios';\nexport function useUsers() { return axios.get('/api/users'); }\nexport function usePosts() { return axios.get('/api/users/posts'); }\n",
  'client/UsersPage.jsx': "import { useUsers } from './useUsers.js';\nimport UserRow from './UserRow.jsx';\nexport default function UsersPage() { const rows = useUsers(); return rows.map((r) => <UserRow user={r} />); }\n",
  'client/UserRow.jsx': 'export default function UserRow({ user }) { return <td>{user.firstName}</td>; }\n',
  'client/PostsPage.jsx': "import { usePosts } from './useUsers.js';\nexport default function PostsPage() { const p = usePosts(); return <h1>{p.title}</h1>; }\n",
};

const SQL_APP = {
  'db/001.sql': 'CREATE TABLE accounts (\n  id int,\n  tax_id text,\n  name text\n);\nALTER TABLE accounts ADD COLUMN IF NOT EXISTS billing_email text;\nALTER TABLE accounts DROP COLUMN tax_id;\nCREATE TABLE plans (id int, name text);\n',
  'server/accounts.js': "const pool = require('./pool');\nconst find = (id) => pool.query('SELECT a.id, a.billing_email, p.name FROM accounts a JOIN plans p ON p.id = a.plan WHERE a.id = $1', [id]);\nconst all = () => pool.query('SELECT * FROM accounts');\nmodule.exports = { find, all };\n",
  'server/app.js': "const express = require('express');\nconst accounts = require('./accounts');\nconst { summarize } = require('./summarize');\nconst app = express();\napp.get('/accounts/:id', async (req, res) => res.json(await accounts.find(req.params.id)));\napp.get('/accounts', async (req, res) => res.json(await accounts.all()));\napp.post('/summary', async (req, res) => res.json(await summarize(req.body)));\n",
  'server/summarize.js': "const { SUMMARY_PROMPT } = require('./prompts');\nconst fs = require('fs');\nconst tone = fs.readFileSync('prompts/tone.md', 'utf8');\nexports.summarize = async () => client.chat({ system: SUMMARY_PROMPT + tone, key: process.env.OPENAI_API_KEY });\n",
  'server/prompts.js': "module.exports = {\n  SUMMARY_PROMPT: `You summarise the account notes in two short sentences for a busy manager.`,\n  OTHER_PROMPT: 'You translate the account notes into plain French for the support team.',\n};\n",
  'prompts/tone.md': 'Always write in a calm and friendly tone. Avoid jargon.\n',
  'web/Account.vue': "<template><p>{{ account.billing_email }}</p></template>\n<script setup>\nconst account = await fetch(`/accounts/${id}`).then((r) => r.json());\n</script>\n",
  'web/Summary.vue': "<template><p>{{ text }}</p></template>\n<script setup lang=\"ts\">\nconst text = await $fetch('/summary', { method: 'POST' });\n</script>\n",
  'jobs/export.py': "import os\nkey = os.environ['OPENAI_API_KEY']\n",
  '.env': 'OPENAI_API_KEY=sk-live-do-not-leak-1234\nUNUSED_KEY=quiet-value-5678\n',
};

describe('impact map: database columns', () => {
  it('follows a column through the API to the screen that shows it', () => {
    const app = project(DRIZZLE_APP);
    assert.deepEqual(app.paths(column('secrets', 'masked_preview')), ['server/routes.js', 'server/schema.js', 'web/App.jsx', 'web/Vault.jsx']);
    assert.deepEqual(app.screens(column('secrets', 'masked_preview')), ['web/App.jsx', 'web/Vault.jsx']);
    assert.match(app.find(column('secrets', 'masked_preview'), 'web/Vault.jsx').evidence, /Line 1: calls GET \/api\/projects\/:id\/env and uses maskedPreview/);
  });

  it('keeps columns with the same name in different tables apart', () => {
    const app = project(DRIZZLE_APP);
    assert.deepEqual(app.screens(column('llm_keys', 'masked_preview')), ['web/LlmKeys.jsx']);
    const sql = project(SQL_APP);
    assert.ok(sql.find(column('plans', 'name'), 'server/accounts.js').evidence.includes('plans.name'));
    assert.ok(sql.find(column('accounts', 'name'), 'server/accounts.js').evidence.includes('reads whole rows of accounts'));
  });

  it('reads Prisma models, mounted routers, and rows handed to a child component', () => {
    const app = project(PRISMA_APP);
    const request = column('users', 'first_name');
    assert.deepEqual(app.screens(request), ['client/UserRow.jsx', 'client/UsersPage.jsx']);
    assert.match(app.find(request, 'client/useUsers.js').evidence, /calls GET \/api\/users\./);
    assert.match(app.find(request, 'client/UserRow.jsx').evidence, /receives rows from client\/UsersPage\.jsx and uses firstName/);
    assert.ok(!app.paths(request).includes('client/PostsPage.jsx'));
  });

  it('reports whole-row reads as low priority and stops when no screen names the column', () => {
    const app = project(PRISMA_APP);
    assert.deepEqual(app.screens(column('Post', 'title')), ['client/PostsPage.jsx']);
    assert.equal(app.find(column('Post', 'title'), 'server/users.js').priority, 'Low');
    assert.deepEqual(app.screens(column('users', 'apiKeyHash')), []);
  });

  it('applies added and dropped columns from migrations', () => {
    const app = project(SQL_APP);
    assert.ok(app.trace(column('accounts', 'tax_id')).missing);
    assert.deepEqual(app.screens(column('accounts', 'billing_email')), ['web/Account.vue']);
  });

  it('does not treat a CREATE TABLE sample held in code as a reader of the column', () => {
    const app = project({
      'db/a.sql': 'CREATE TABLE users (id int, email text);',
      'src/sample.js': "export const SAMPLE = 'CREATE TABLE users (id int, email text);';\n",
      'src/Demo.jsx': "import { SAMPLE } from './sample.js';\nexport default function Demo() { return <pre>{SAMPLE}</pre>; }\n",
    });
    assert.deepEqual(app.screens(column('users', 'email')), []);
  });

  it('uses the public schema by default and says when a column is unknown', () => {
    const app = project(DRIZZLE_APP);
    assert.equal(app.trace({ ...column('secrets', 'masked_preview'), schema: 'public' }).missing, undefined);
    assert.deepEqual(app.trace({ ...column('secrets', 'nope'), name: 'secrets.nope' }), { missing: true, kind: 'column', name: 'secrets.nope' });
  });
});

describe('impact map: env keys', () => {
  const CONFIG_APP = {
    'server/config.js': "export function loadConfig(env = process.env) {\n  if (!env.MASTER_KEY) throw new Error('MASTER_KEY is required');\n  return { masterKey: env.MASTER_KEY, port: Number(env.PORT || 3001) };\n}\n",
    'server/crypto.js': "export function readKey(key) { if (key.length !== 32) throw new Error('MASTER_KEY must be 32 bytes'); return key; }\n",
    'server/routes.js': "export async function routes(app, { config }) {\n  app.get('/api/secret', async () => open(config.masterKey));\n  app.get('/api/port', async () => config.port);\n}\n",
    'web/Secret.jsx': "export default function Secret() { api('/api/secret'); return <p />; }\n",
    'web/Port.jsx': "export default function Port() { api('/api/port'); return <p />; }\n",
  };

  it('follows a key through a config object', () => {
    const app = project(CONFIG_APP);
    assert.deepEqual(app.screens(env('MASTER_KEY')), ['web/Secret.jsx']);
    assert.match(app.find(env('MASTER_KEY'), 'server/routes.js').evidence, /reads config\.masterKey, which is set from MASTER_KEY/);
  });

  it('lists a key named in a message for review without following it', () => {
    const app = project({ ...CONFIG_APP, 'web/Setup.jsx': "import { readKey } from '../server/crypto.js';\nexport default function Setup() { return <p>{readKey('x')}</p>; }\n" });
    const mention = app.find(env('MASTER_KEY'), 'server/crypto.js');
    assert.equal(mention.confidence, 'low');
    assert.ok(!app.paths(env('MASTER_KEY')).includes('web/Setup.jsx'));
  });

  it('follows a checked env object imported from another file', () => {
    const app = project({
      'src/env.ts': "import { z } from 'zod';\nexport const env = z.object({ RESEND_KEY: z.string(), CDN_URL: z.string() }).parse(process.env);\n",
      'src/Logo.tsx': "import { env } from './env';\nexport function Logo() { return <img src={env.CDN_URL} />; }\n",
      'src/mail.ts': "import { env } from './env';\nexport function sendMail() { return post(env.RESEND_KEY); }\n",
      'src/app/api/mail/[id]/route.ts': "import { sendMail } from '../../../../mail';\nexport async function POST() { return sendMail(); }\n",
      'src/SendButton.tsx': "export function SendButton({ id }) { return <button onClick={() => fetch(`/api/mail/${id}`, { method: 'POST' })} />; }\n",
      'src/ReadButton.tsx': 'export function ReadButton({ id }) { return <button onClick={() => fetch(`/api/mail/${id}`)} />; }\n',
    });
    assert.deepEqual(app.screens(env('RESEND_KEY')), ['src/SendButton.tsx']);
    assert.deepEqual(app.screens(env('CDN_URL')), ['src/Logo.tsx']);
    assert.match(app.find(env('RESEND_KEY'), 'src/mail.ts').evidence, /reads RESEND_KEY/);
  });

  it('finds keys in other languages and in client code', () => {
    const app = project({ ...SQL_APP, 'web/api.js': 'export const base = import.meta.env.VITE_API_URL;\n', 'web/Home.jsx': "import { base } from './api.js';\nexport default function Home() { return <a href={base} />; }\n" });
    assert.ok(app.paths(env('OPENAI_API_KEY')).includes('jobs/export.py'));
    assert.deepEqual(app.screens(env('OPENAI_API_KEY')), ['web/Summary.vue']);
    assert.deepEqual(app.screens(env('VITE_API_URL')), ['web/Home.jsx']);
  });

  it('never carries a value from a .env file, and keeps those files out of AI context', () => {
    const app = project(SQL_APP);
    const result = app.trace(env('OPENAI_API_KEY'));
    const report = impactReport(result, app.checklist(result));
    assert.ok(result.findings.some((f) => f.path === '.env'));
    assert.ok(!impactPaths(result).includes('.env'));
    assert.ok(!impactPaths(result).some((p) => p.startsWith('Env key')));
    assert.ok(!contextSelection(result, app.analysis).some((f) => f.path === '.env'));
    const everything = JSON.stringify([listTargets(app.index), result, report, [...app.index.scanned].map(([, f]) => f.units.map((u) => [...u.words, ...u.env.keys()]))]);
    assert.ok(!/do-not-leak|quiet-value/.test(everything));
  });
});

describe('impact map: prompts', () => {
  it('follows a prompt constant and a prompt file to their screens', () => {
    const app = project(SQL_APP), targets = listTargets(app.index).filter((t) => t.kind === 'prompt');
    assert.deepEqual(targets.map((t) => t.label), ['OTHER_PROMPT', 'SUMMARY_PROMPT', 'tone.md']);
    const byName = (label) => ({ id: targets.find((t) => t.label === label).id });
    assert.deepEqual(app.screens(byName('SUMMARY_PROMPT')), ['web/Summary.vue']);
    assert.deepEqual(app.screens(byName('tone.md')), ['web/Summary.vue']);
    assert.deepEqual(app.paths(byName('OTHER_PROMPT')), ['server/prompts.js']);
  });

  it('matches a Prompt Manager prompt by its text', () => {
    const app = project(SQL_APP);
    const request = { kind: 'prompt', name: 'Mine', texts: ['You summarise the account notes in two short sentences for a busy manager.', ''] };
    assert.deepEqual(app.screens(request), ['web/Summary.vue']);
    assert.deepEqual(app.trace({ ...request, texts: ['Nothing in this project contains this sentence at all.'] }), { missing: true, kind: 'prompt', name: 'Mine' });
  });
});

describe('impact map: result', () => {
  it('lists how many files use each target', () => {
    const uses = Object.fromEntries(listTargets(project(SQL_APP).index).map((t) => [t.id, t.uses]));
    assert.equal(uses['env:UNUSED_KEY'], 0);
    assert.equal(uses['env:OPENAI_API_KEY'], 2);
    assert.equal(uses['column:accounts.billing_email'], 1);
  });

  it('works with the graph, the checklist and the report used for files', () => {
    const app = project(DRIZZLE_APP), result = app.trace(column('secrets', 'masked_preview'), { critical: ['web/Vault.jsx'] });
    assert.deepEqual(result.metrics, { ...result.metrics, screens: 2, files: 2, tests: 0 });
    const graph = buildImpactGraph(result.findings);
    assert.equal(graph.nodes.find((n) => n.target).label, 'Column secrets.masked_preview');
    assert.equal(graph.nodes.find((n) => n.label === 'web/Vault.jsx').screen, true);
    assert.equal(result.findings.find((f) => f.path === 'web/Vault.jsx').priority, 'Critical');
    assert.ok(!app.checklist(result).inspect.some((p) => p.startsWith('Column')));
    assert.match(impactReport(result, app.checklist(result)), /## Screens\n- web\/Vault\.jsx: Line 1/);
  });

  it('keeps going past a file that cannot be parsed', () => {
    const app = project({ ...DRIZZLE_APP, 'web/Broken.jsx': 'export default function ( { <<<<' });
    assert.deepEqual(app.screens(column('secrets', 'masked_preview')), ['web/App.jsx', 'web/Vault.jsx']);
  });
});
