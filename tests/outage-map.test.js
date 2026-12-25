import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { buildTraceIndex } from '../src/core/impact/trace.js';
import { groupRoutes, layoutMap, relatedTo } from '../src/core/outage/layout.js';
import { buildOutageMap } from '../src/core/outage/outageMap.js';
import { needsOf, switchOff } from '../src/core/outage/switchOff.js';
import { explainEnd, explainRoute, explainWay, findProblems, fixList, namesOf, preview, summarize } from '../src/core/outage/words.js';
import { EXAMPLE_FILES, EXAMPLE_NAME } from '../src/data/outageExample.js';

const mapOf = (files) => buildOutageMap(buildTraceIndex(Object.entries(files).map(([path, content]) => ({ path, content }))));
/** How each route ends when a part is off, such as "reply 500". */
const breaksOf = (files) => Object.fromEntries(mapOf(files).routes.map(({ method, address, breaks }) => [`${method} ${address}`,
  Object.fromEntries(Object.entries(breaks).map(([part, { how, status }]) => [part.split('@')[0], [how, status].filter(Boolean).join(' ')]))]));

// Each case is one server route that needs its database. What does the browser get when the database is off?

const DB = "import pg from 'pg';\nexport const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });";
const express = (body, version = 5, extra = {}) => ({ 'package.json': `{ "dependencies": { "express": "^${version}.0.0", "pg": "^8.0.0" } }`, 'db.js': DB,
  'server.js': `import express from 'express';\nimport { db } from './db.js';\nconst app = express();\n${body}`, ...extra });
const fastify = (body, extra = {}) => ({ 'db.js': DB, 'server.js': `import Fastify from 'fastify';\nimport { db } from './db.js';\nconst app = Fastify();\n${body}`, ...extra });
const next = (body, extra = {}) => ({ 'db.js': DB, 'app/api/orders/route.js': `import { NextResponse } from 'next/server';\nimport { db } from '../../../db.js';\n${body}`, ...extra });

const ROUTES = [
  ['Express: a catch block that sends 500', 'reply 500', express("app.get('/api/orders', async (req, res) => { try { const r = await db.query('x'); res.json(r.rows); } catch (e) { res.status(500).json({ error: e.message }); } });")],
  ['Express: a catch block that sends an empty list', 'hidden', express("app.get('/api/orders', async (req, res) => { try { const r = await db.query('x'); res.json(r.rows); } catch { res.json([]); } });")],
  ['Express: a list that is empty from the start', 'hidden', express("app.get('/api/orders', async (req, res) => { let rows = []; try { rows = (await db.query('x')).rows; } catch (e) { console.error(e); } res.json(rows); });")],
  ['Express: a write that failed and an answer that says it worked', 'hidden', express("app.post('/api/orders', async (req, res) => { try { await db.query('insert'); } catch (e) { console.error(e); } res.json({ saved: true }); });")],
  ['Express: status 200 with an error inside', 'soft', express("app.get('/api/orders', async (req, res) => { try { res.json((await db.query('x')).rows); } catch (e) { res.json({ error: e.message }); } });")],
  ['Express: a catch block that never answers', 'hang', express("app.get('/api/orders', async (req, res) => { try { res.json((await db.query('x')).rows); } catch (e) { console.error(e); } });")],
  ['Express 4: an error that nothing catches stops the server', 'crash', express("app.get('/api/orders', async (req, res) => { res.json((await db.query('x')).rows); });", 4)],
  ['Express 4: with express-async-errors', 'reply', express("import 'express-async-errors';\napp.get('/api/orders', async (req, res) => { res.json((await db.query('x')).rows); });", 4)],
  ['Express 4: with a wrapper', 'reply', express("app.get('/api/orders', asyncHandler(async (req, res) => { res.json((await db.query('x')).rows); }));", 4)],
  ['Express 5: an error that nothing catches', 'reply', express("app.get('/api/orders', async (req, res) => { res.json((await db.query('x')).rows); });")],
  ['Express: next(err)', 'reply 500', express("app.get('/api/orders', async (req, res, next) => { try { res.json((await db.query('x')).rows); } catch (e) { next(e); } });", 4)],
  ['Express: .then and .catch(next)', 'reply 500', express("app.get('/api/orders', (req, res, next) => { db.query('x').then((r) => res.json(r.rows)).catch(next); });", 4)],
  ['Express: a callback that sends the error', 'reply 500', express("app.get('/api/orders', (req, res) => { db.query('x', (err, r) => { if (err) return res.status(500).json({ error: 'x' }); res.json(r.rows); }); });")],
  ['Express: a callback that throws the error', 'crash', express("app.get('/api/orders', (req, res) => { db.query('x', (err, r) => { if (err) throw err; res.json(r.rows); }); });")],
  ['Express: a callback that never looks at the error', 'crash', express("app.get('/api/orders', (req, res) => { db.query('x', (err, r) => { res.json(r.rows); }); });")],
  ['Express: a helper that sends errors', 'reply 503', express("import { fail } from './fail.js';\napp.get('/api/orders', async (req, res) => { try { res.json((await db.query('x')).rows); } catch (e) { fail(res, 503, 'Database down'); } });", 5, { 'fail.js': 'export function fail(res, status, message) { return res.status(status).json({ error: message }); }' })],
  ['Express: a controller and a service in their own files', 'reply 502', express("import { list } from './controller.js';\napp.get('/api/orders', list);", 5, {
    'service.js': "import { db } from './db.js';\nexport const findOrders = async () => (await db.query('x')).rows;",
    'controller.js': "import * as service from './service.js';\nexport async function list(req, res) { try { res.json(await service.findOrders()); } catch (e) { res.status(502).json({ error: 'x' }); } }" })],
  ['Express: a service that hides the failure', 'hidden', express("import { findOrders } from './service.js';\napp.get('/api/orders', async (req, res) => { res.json(await findOrders()); });", 5, {
    'service.js': "import { db } from './db.js';\nexport async function findOrders() { try { return (await db.query('x')).rows; } catch (e) { console.error(e); return []; } }" })],
  ['Express: a class with a repository', 'reply', express("import { OrderRepo } from './repo.js';\nconst orders = new OrderRepo();\napp.get('/api/orders', async (req, res) => { res.json(await orders.all()); });", 5, {
    'repo.js': "import { db } from './db.js';\nexport class OrderRepo { async all() { return (await db.query('x')).rows; } }" })],
  ['Express: middleware that needs the database', 'reply 401', express("app.use(async (req, res, next) => { try { req.user = await db.query('x'); next(); } catch { res.status(401).json({ error: 'Sign in' }); } });\napp.get('/api/orders', (req, res) => { res.json([]); });")],
  ['Express: a list that a transaction fills', 'reply', express("app.post('/api/orders', async (req, res) => { const client = await db.connect(); try { await client.query('BEGIN'); res.json({ ok: true }); } finally { client.release(); } });")],
  ['Fastify: an error that nothing catches', 'reply', fastify("app.get('/api/orders', async () => (await db.query('x')).rows);")],
  ['Fastify: a catch block that returns an empty list', 'hidden', fastify("app.get('/api/orders', async () => { try { return (await db.query('x')).rows; } catch { return []; } });")],
  ['Fastify: a catch block that returns the error with status 200', 'soft', fastify("app.get('/api/orders', async () => { try { return (await db.query('x')).rows; } catch (e) { return { error: e.message }; } });")],
  ['Fastify: a status and an answer in two steps', 'reply 503', fastify("app.get('/api/orders', async (request, reply) => { try { return (await db.query('x')).rows; } catch { reply.code(503); return { error: 'Down' }; } });")],
  ['Fastify: the database as an option of a plugin', 'reply', { 'db.js': DB, 'server.js': "import Fastify from 'fastify';\nimport { db } from './db.js';\nimport { orderRoutes } from './routes.js';\nconst app = Fastify();\nawait app.register(orderRoutes, { db });", 'routes.js': "export async function orderRoutes(app, { db }) { app.get('/api/orders', async () => (await db.query('x')).rows); }" }],
  ['Fastify: a check before the handler', 'reply 401', fastify("app.decorate('signedIn', async (request, reply) => { try { await db.query('x'); } catch { return reply.code(401).send({ error: 'x' }); } });\napp.get('/api/orders', { preHandler: [app.signedIn] }, async () => []);")],
  ['Hono: a status as the second value', 'reply 500', { 'db.js': DB, 'server.js': "import { Hono } from 'hono';\nimport { db } from './db.js';\nconst app = new Hono();\napp.get('/api/orders', async (c) => { try { return c.json((await db.query('x')).rows); } catch (e) { return c.json({ error: 'x' }, 500); } });" }],
  ['Koa: a status and a body', 'reply 500', { 'db.js': DB, 'server.js': "import Router from '@koa/router';\nimport { db } from './db.js';\nconst router = new Router();\nrouter.get('/api/orders', async (ctx) => { try { ctx.body = (await db.query('x')).rows; } catch { ctx.status = 500; ctx.body = { error: 'x' }; } });" }],
  ['Koa: an empty body', 'hidden', { 'db.js': DB, 'server.js': "import Router from '@koa/router';\nimport { db } from './db.js';\nconst router = new Router();\nrouter.get('/api/orders', async (ctx) => { try { ctx.body = (await db.query('x')).rows; } catch { ctx.body = []; } });" }],
  ['Next.js: a route file that sends 500', 'reply 500', next("export async function GET() { try { return NextResponse.json((await db.query('x')).rows); } catch { return NextResponse.json({ error: 'x' }, { status: 500 }); } }")],
  ['Next.js: a route file that forgets the status', 'soft', next("export async function GET() { try { return NextResponse.json((await db.query('x')).rows); } catch { return NextResponse.json({ error: 'x' }); } }")],
  ['Next.js: a route file that sends an empty list', 'hidden', next("export const GET = async () => { try { return Response.json((await db.query('x')).rows); } catch { return Response.json([]); } };")],
  ['Next.js: a file in pages/api', 'reply 500', { 'db.js': DB, 'pages/api/orders.js': "import { db } from '../../db.js';\nexport default async function handler(req, res) { try { res.status(200).json((await db.query('x')).rows); } catch { res.status(500).end(); } }" }],
  ['SvelteKit: error()', 'reply 503', { 'db.js': DB, 'src/routes/api/orders/+server.js': "import { error, json } from '@sveltejs/kit';\nimport { db } from '../../../../db.js';\nexport async function GET() { try { return json((await db.query('x')).rows); } catch { error(503, 'Down'); } }" }],
  ['a cache in front of the database', 'works', { 'server.js': "import express from 'express';\nimport { createClient } from 'redis';\nconst cache = createClient(), app = express();\napp.get('/api/orders', async (req, res) => { let hit = null; try { hit = await cache.get('orders'); } catch {} if (hit) return res.json(JSON.parse(hit)); const rows = await load(); res.json(rows); });" }],
  ['a cache that is the only place with the data', 'hidden', { 'server.js': "import express from 'express';\nimport { createClient } from 'redis';\nconst cache = createClient(), app = express();\napp.get('/api/orders', async (req, res) => { let hits = []; try { hits = await cache.lRange('orders', 0, 9); } catch {} res.json(hits); });" }],
];

for (const [name, expected, files] of ROUTES) {
  test(`a route without its database. ${name}`, () => {
    assert.deepEqual(Object.values(breaksOf(files)).map((breaks) => Object.values(breaks)), [[expected]]);
  });
}

const APP = {
  'package.json': '{ "dependencies": { "express": "^5.0.0", "pg": "^8.0.0", "openai": "^4.0.0" } }',
  'server/db.js': DB,
  'server/app.js': `import express from 'express';
import OpenAI from 'openai';
import { db } from './db.js';
const app = express(), openai = new OpenAI();
app.get('/api/orders', async (req, res) => { res.json((await db.query('select')).rows); });
app.get('/api/totals', async (req, res) => { try { res.json((await db.query('sum')).rows); } catch { res.json([]); } });
app.post('/api/summary', async (req, res) => { const answer = await openai.chat.completions.create({}); res.json({ text: answer }); });
app.get('/api/health', (req, res) => { res.json({ ok: true }); });
app.listen(3000);`,
  'src/api.js': `export async function request(path, options) {
  const res = await fetch('/api' + path, options);
  if (!res.ok) throw new Error('Request failed');
  return res.json();
}`,
  'src/Orders.jsx': `import { request } from './api.js';
export default function Orders() {
  const [error, setError] = useState('');
  async function load() { try { setOrders(await request('/orders')); } catch (e) { setError(e.message); } }
  return <button onClick={load}>{error}</button>;
}`,
  'src/Totals.jsx': `import { request } from './api.js';
export default function Totals() {
  const [error, setError] = useState('');
  const load = () => request('/totals').then(setTotals).catch((e) => setError(e.message));
  return <button onClick={load}>{error}</button>;
}`,
  'src/Summary.jsx': `import { request } from './api.js';
export default function Summary() {
  const ask = async () => { try { setText(await request('/summary', { method: 'POST' })); } catch { /* later */ } };
  return <button onClick={ask}>Ask</button>;
}`,
};
const statesOf = (map, off) => Object.fromEntries([...switchOff(map, off).screens].map(([id, { state }]) => [id.split('/').pop(), state]));
const idOf = (map, name) => map.parts.find((part) => part.name === name).id;

test('The map lists the parts, the routes and the screens of an app', () => {
  const map = mapOf(APP);
  assert.deepEqual(map.parts.map(({ name, kind, path, line, isLinked }) => ({ name, kind, path, line, isLinked })), [
    { name: 'The server', kind: 'server', path: '', line: 0, isLinked: true },
    { name: 'PostgreSQL', kind: 'database', path: 'server/db.js', line: 2, isLinked: true },
    { name: 'OpenAI', kind: 'service', path: 'server/app.js', line: 4, isLinked: true },
  ]);
  assert.deepEqual(map.routes.map(({ method, address }) => `${method} ${address}`).sort(), ['GET /api/health', 'GET /api/orders', 'GET /api/totals', 'POST /api/summary']);
  assert.deepEqual(map.screens.map(({ name, kind }) => `${name} ${kind}`), ['Orders screen', 'Summary screen', 'Totals screen']);
  assert.deepEqual(map.requests.map(({ label }) => label).sort(), ['GET /api/orders', 'GET /api/totals', 'POST /api/summary'], 'the fetch inside the helper is not a request of its own');
  assert.ok(!JSON.stringify(map).includes('Request failed'), 'the map holds no source code');
});

test('Switching a part off breaks only what needs it', () => {
  const map = mapOf(APP), postgres = idOf(map, 'PostgreSQL'), openai = idOf(map, 'OpenAI');
  assert.deepEqual(statesOf(map, []), { 'Orders.jsx': 'fine', 'Summary.jsx': 'fine', 'Totals.jsx': 'fine' });
  assert.deepEqual(statesOf(map, [postgres]), { 'Orders.jsx': 'shows', 'Summary.jsx': 'fine', 'Totals.jsx': 'hides' });
  assert.deepEqual(statesOf(map, [openai]), { 'Orders.jsx': 'fine', 'Summary.jsx': 'hides', 'Totals.jsx': 'fine' });
  assert.deepEqual(statesOf(map, [postgres, openai]), { 'Orders.jsx': 'shows', 'Summary.jsx': 'hides', 'Totals.jsx': 'hides' });
  assert.deepEqual(statesOf(map, ['server']), { 'Orders.jsx': 'shows', 'Summary.jsx': 'hides', 'Totals.jsx': 'shows' }, 'without a server, the empty list is not sent either');
  const { counts, routes } = switchOff(map, [postgres]);
  assert.deepEqual(counts, { routes: 2, hides: 1, unsure: 0, shows: 1, fine: 1 });
  assert.equal(routes.get(map.routes.find((r) => r.address === '/api/health').id), null);
  assert.equal(switchOff(map, ['server']).counts.routes, 4);
});

test('A screen that cannot know about the failure points at the line of the server that hides it', () => {
  const map = mapOf(APP), [found] = switchOff(map, [idOf(map, 'PostgreSQL')]).screens.get('src/Totals.jsx').cases;
  assert.equal(found.label, 'GET /api/totals');
  assert.deepEqual([found.ends[0].verdict, found.ends[0].why, found.ends[0].path, found.ends[0].line], ['hides', 'server', 'server/app.js', 6]);
});

test('A request goes to its route through a shared helper, a base address and a proxy', () => {
  const screen = (code) => ({ ...express("app.get('/api/orders/:id', async (req, res) => { res.json((await db.query('x')).rows); });"), 'src/Orders.jsx': `import axios from 'axios';\n${code}\nexport default function Orders({ id }) { const load = () => ask(id); return <button onClick={load} />; }` });
  for (const code of ['const ask = (id) => axios.get(`/api/orders/${id}`);', "const ask = (id) => fetch('/api/orders/' + id);", "const api = axios.create({ baseURL: '/api' });\nconst ask = (id) => api.get(`/orders/${id}`);",
    "const API = import.meta.env.VITE_API_URL;\nconst ask = (id) => fetch(`${API}/orders/${id}`);", "const API = 'http://localhost:3000/api';\nconst ask = (id) => fetch(`${API}/orders/${id}`);", "const ask = (id) => axios({ url: `/api/orders/${id}`, method: 'get' });"]) {
    assert.deepEqual(mapOf(screen(code)).requests.map(({ label, routes }) => [label, routes.length]), [['GET /api/orders/:id', 1]], code);
  }
});

// Every app asks for its orders through a helper of its own. The call in the screen has to find the right route, on a
// server that also answers at the base address. The last three must not be linked to it.

const CHECKED = "if (!r.ok) throw new Error('bad'); return r.json();";
const CLIENT = "import axios from 'axios';\nconst client = axios.create({ baseURL: '/api' });\n";
const byFetch = (address, before = '') => `${before}export const api = async (path, query) => { const r = await fetch(${address}); ${CHECKED} };`;
const SHOP = { ...express(`const send = async (req, res) => { res.json((await db.query('x')).rows); };
app.get('/', (req, res) => res.send('running'));\napp.get('/api', (req, res) => res.send('running'));
app.get('/api/orders', send);\napp.post('/api/orders', send);\napp.get('/api/orders/:id', send);\napp.get('/api/orders/:id/notes', send);`),
  'src/config.js': "export const BASE = '/api', PATHS = { orders: '/orders' };" };
const HELPERS = [
  ['a client with a base', `${CLIENT}export const api = (path) => client.get(path);`, "api('/orders')", 'GET /api/orders'],
  ['a client called with an object', `${CLIENT}export const api = (path) => client({ url: path, method: 'get' });`, "api('/orders')", 'GET /api/orders'],
  ['a client that gets its base later', "import axios from 'axios';\naxios.defaults.baseURL = '/api';\nexport const api = axios;", "api.get('/orders')", 'GET /api/orders'],
  ['a client whose addresses have no first slash', "import ky from 'ky';\nconst client = ky.create({ prefixUrl: '/api' });\nexport const api = (path) => client.get(path).json();", "api('orders')", 'GET /api/orders'],
  ['a class that makes its client', "import axios from 'axios';\nclass Api { constructor() { this.http = axios.create({ baseURL: '/api' }); } get(path) { return this.http.get(path); } }\nexport const api = new Api();", "api.get('/orders')", 'GET /api/orders'],
  ['a helper inside a helper', `${CLIENT}const send = (path) => client.get(path);\nexport const api = (path) => send(path);`, "api('/orders')", 'GET /api/orders'],
  ['an object of helpers', `${CLIENT}export const api = { get: (path) => client.get(path), post: (path, body) => client.post(path, body) };`, "api.post('/orders', {})", 'POST /api/orders'],
  ['a helper that always posts', `${CLIENT}export const api = (path, body) => client.post(path, body);`, "api('/orders', {})", 'POST /api/orders'],
  ['a method given as text', `export const api = async (path, method) => { const r = await fetch(\`/api\${path}\`, { method }); ${CHECKED} };`, "api('/orders', 'POST')", 'POST /api/orders'],
  ['a template', byFetch('`/api${path}`'), "api('/orders')", 'GET /api/orders'],
  ['a template with a query', byFetch('`/api${path}?${query}`'), "api('/orders', 'page=2')", 'GET /api/orders'],
  ['two settings', byFetch('`${START}${END}${path}`', "const START = '/a', END = 'pi';\n"), "api('/orders')", 'GET /api/orders'],
  ['a setting from another file', byFetch('BASE + path', "import { BASE } from './config.js';\n"), "api('/orders')", 'GET /api/orders'],
  ['a list of addresses in another file', byFetch('`${BASE}${PATHS.orders}`', "import { BASE, PATHS } from './config.js';\n"), 'api()', 'GET /api/orders'],
  ['new URL()', byFetch('new URL(path, BASE)', 'const BASE = import.meta.env.VITE_API;\n'), "api('/orders')", 'GET /api/orders'],
  ['a function that builds the address', byFetch('link(path)', 'const link = (path) => `/api${path}`;\n'), "api('/orders')", 'GET /api/orders'],
  ['an id that is given', `${CLIENT}export const api = (id) => client.get(\`/orders/\${id}/notes\`);`, "api('5')", 'GET /api/orders/:id/notes'],
  ['an address with an id', byFetch('`/api${path}`'), 'api(`/orders/${id}`)', 'GET /api/orders/:id'],
  ['a query that is given', `${CLIENT}export const api = (query = '') => client.get(\`/orders\${query}\`);`, "api('?page=2')", 'GET /api/orders'],
  ['another server', "import axios from 'axios';\nconst client = axios.create({ baseURL: 'https://api.github.com' });\nexport const api = (path) => client.get(path);", "api('/orders')", 'GitHub'],
  ['another base', byFetch('`/v2${path}`'), "api('/orders')", 'outside GET /v2/orders'],
  ['a text that is no address', byFetch("HOOK, { method: 'POST', body: path }", 'const HOOK = import.meta.env.VITE_HOOK;\n'), "api('orders')", 'VITE_HOOK'],
];

for (const [name, helper, call, expected] of HELPERS) {
  test(`a request through a helper: ${name}`, () => {
    const map = mapOf({ ...SHOP, 'src/http.js': helper, 'src/Orders.jsx': `import { api } from './http.js';\nexport default function Orders({ id }) { const [error, setError] = useState(''); const load = async () => { try { await ${call}; } catch (e) { setError(e.message); } }; return <button onClick={load}>{error}</button>; }` });
    const goals = map.requests.flatMap(({ routes }) => routes.map((id) => map.routes.find((route) => route.id === id))).map(({ method, address, path }) => `${path ? '' : 'outside '}${method} ${address}`);
    assert.deepEqual([...goals, ...map.direct.map(({ part }) => map.parts.find(({ id }) => id === part).name)], [expected]);
    assert.deepEqual([...new Set([...map.requests, ...map.direct].flatMap(({ ends }) => Object.values(ends).flat()).map(({ verdict }) => verdict))], ['shows']);
  });
}

test('A server outside the project is on the map with the addresses that are used', () => {
  const map = mapOf({ 'src/Orders.jsx': "export default function Orders() { const load = async () => { try { await fetch('/api/orders'); } catch { setError('No connection'); } }; return <button onClick={load} />; }" });
  assert.deepEqual(map.routes.map(({ id, path }) => [id, path]), [['outside GET /api/orders', '']]);
  assert.deepEqual(statesOf(map, ['server']), { 'Orders.jsx': 'hides' }, 'the error page of a host does not throw');
});

test('A database or service that the browser calls directly breaks its screen', () => {
  const map = mapOf({ 'src/db.js': "import { createClient } from '@supabase/supabase-js';\nexport const supabase = createClient(import.meta.env.VITE_URL, 'key');",
    'src/Good.jsx': "import { supabase } from './db.js';\nexport function Good() { const [error, setError] = useState(''); const load = async () => { const { data, error } = await supabase.from('orders').select(); if (error) return setError(error.message); setOrders(data); }; return <button onClick={load}>{error}</button>; }",
    'src/Bad.jsx': "import { supabase } from './db.js';\nexport function Bad() { const load = async () => { const { data } = await supabase.from('orders').select(); setOrders(data ?? []); }; return <button onClick={load} />; }",
    'src/Rates.jsx': "export function Rates() { const load = async () => { try { const r = await fetch('https://api.stripe.com/v1/rates'); if (!r.ok) throw new Error('x'); } catch (e) { toast.error('No rates'); } }; return <button onClick={load} />; }" });
  assert.deepEqual(map.parts.map(({ name }) => name).sort(), ['Stripe', 'Supabase'], 'without a route there is no server to switch off');
  assert.deepEqual(statesOf(map, [idOf(map, 'Supabase')]), { 'Bad.jsx': 'hides', 'Good.jsx': 'shows', 'Rates.jsx': 'fine' });
  assert.deepEqual(statesOf(map, [idOf(map, 'Stripe')]), { 'Bad.jsx': 'fine', 'Good.jsx': 'fine', 'Rates.jsx': 'shows' });
  assert.equal(switchOff(map, [idOf(map, 'Supabase')]).screens.get('src/Bad.jsx').cases[0].ends[0].why, 'ignored');
});

test('The database behind an ORM gets its real name', () => {
  const app = (extra) => mapOf({ 'server.js': "import express from 'express';\nimport { db } from './db.js';\nconst app = express();\napp.get('/api/orders', async (req, res) => { res.json(await db.order.findMany()); });", ...extra }).parts.filter(({ kind }) => kind === 'database').map(({ name }) => name);
  const prisma = "import { PrismaClient } from '@prisma/client';\nexport const db = new PrismaClient();";
  assert.deepEqual(app({ 'db.js': prisma, 'prisma/schema.prisma': 'datasource db {\n  provider = "mysql"\n}' }), ['MySQL']);
  assert.deepEqual(app({ 'db.js': prisma }), ['Database']);
  assert.deepEqual(app({ 'db.js': "import pg from 'pg';\nimport { drizzle } from 'drizzle-orm/node-postgres';\nconst pool = new pg.Pool();\nexport const db = drizzle(pool);" }), ['PostgreSQL']);
});

test('Files that are not followed are "not sure", and calls that lead nowhere are listed', () => {
  const map = mapOf({ ...express("app.get('/api/orders', async (req, res) => { res.json((await db.query('x')).rows); });"),
    'src/Orders.vue': "<script setup>\nasync function load() { await fetch('/api/orders'); }\n</script>\n<template><button @click=\"load\" /></template>",
    'worker.js': "import { db } from './db.js';\nexport async function clean() { await db.query('delete'); }" });
  const [{ cases, state }] = switchOff(map, [idOf(map, 'PostgreSQL')]).screens.values();
  assert.equal(state, 'unsure');
  assert.equal(cases[0].ends[0].why, 'component');
  assert.deepEqual(map.parts.find((part) => part.name === 'PostgreSQL').loose, [{ path: 'worker.js', line: 2 }]);
});

test('A call in a catch or finally block belongs to its route', () => {
  const route = "app.post('/api/orders', async (request, reply) => { const client = await db.connect(); try { return await client.query('x'); } catch { await client.query('ROLLBACK').catch(() => {}); return reply.code(400).send({ error: 'x' }); } finally { await client.end().catch(() => {}); } });";
  const map = mapOf(fastify(route)), [{ breaks }] = map.routes;
  assert.deepEqual(map.parts.find((part) => part.name === 'PostgreSQL').loose, []);
  assert.deepEqual(Object.values(breaks).map(({ how, status }) => [how, status]), [['reply', null]], 'the connection is made before the try block');
  assert.deepEqual(breaksOf(fastify(route.replace('await db.connect()', 'db'))), { 'POST /api/orders': { PostgreSQL: 'reply 400' } });
});

test('Test files are not part of the app', () => {
  const map = mapOf({ ...APP, 'tests/app.test.js': "import { db } from '../server/db.js';\ntest('x', async () => { await db.query('x'); await fetch('/api/orders'); });" });
  assert.ok(!JSON.stringify(map).includes('app.test.js'));
});

test('The words are plain and the list of fixes names every place once', () => {
  const map = mapOf(APP), off = [idOf(map, 'PostgreSQL'), idOf(map, 'OpenAI')], state = switchOff(map, off);
  assert.equal(summarize(map, [], switchOff(map, [])), 'Everything is on.');
  assert.equal(summarize(map, off, state), 'With PostgreSQL and OpenAI off, 2 screens hide it and 1 tells the user.');
  assert.equal(summarize(map, ['server'], switchOff(map, ['server'])), 'With the server off, 1 screen hides it and 2 tell the user.');
  const list = fixList(map, off, state, 'shop');
  assert.match(list, /^# Hidden failures in shop\n/);
  assert.equal(list.match(/- \[ \]/g).length, 2);
  assert.match(list, /## Totals\n\n- \[ \] \*\*server\/app\.js:6\*\*: The server hides the failure\./);
  assert.match(list, /## Summary\n\n- \[ \] \*\*src\/Summary\.jsx:3\*\*: The error is caught and dropped\./);
  assert.ok(!list.includes('## Orders'), 'a screen that tells the user needs no fix');
  for (const why of ['empty', 'logged', 'replaced', 'quiet', 'unshown', 'unchecked', 'ignored', 'floating', 'uncaught', 'query', 'blank', 'server', 'waiting']) {
    const { title, text, fix } = explainEnd({ why, name: 'useOrders' });
    assert.ok(title && text && fix && !`${title}${text}${fix}`.includes('{'), why);
  }
  assert.equal(explainRoute({ how: 'reply', status: 503 }).title, 'Answers with an error (503)');
});

const layoutOf = (map, off, options = {}) => layoutMap(map, { state: switchOff(map, off), off, ...options });
const wire = ({ wires }, from, to) => wires.find((w) => w.from === from && w.to === to)?.state;

test('The layout keeps its order, whatever is switched off', () => {
  const map = mapOf(APP), postgres = idOf(map, 'PostgreSQL'), on = layoutOf(map, []), off = layoutOf(map, [postgres]);
  const places = ({ nodes }) => nodes.map(({ id, type, x, y }) => ({ id, type, x, y }));
  assert.deepEqual(places(on), places(off));
  assert.deepEqual(on.nodes.map(({ type }) => type), ['part', 'part', 'part', 'routes', 'screen', 'screen', 'screen']);
  for (const [i, node] of on.nodes.entries()) {
    const next = on.nodes[i + 1];
    if (next?.type === node.type) assert.ok(next.y >= node.y + node.height, `${next.id} does not cover ${node.id}`);
  }
  assert.ok(on.wires.every((w) => w.state === null && on.nodes.some(({ id }) => id === w.from) && on.nodes.some(({ id }) => id === w.to)));
});

test('The lines show where a failure goes and how it ends', () => {
  const map = mapOf(APP), postgres = idOf(map, 'PostgreSQL'), all = layoutOf(map, [postgres]), group = 'routes:server/app.js';
  assert.equal(wire(all, postgres, group), 'down');
  assert.equal(wire(all, 'server', group), null);
  assert.deepEqual(['Orders', 'Totals', 'Summary'].map((name) => wire(all, group, `src/${name}.jsx`)), ['shows', 'hides', null]);
  const broken = layoutOf(map, [postgres], { onlyBroken: true });
  assert.deepEqual(broken.nodes.map(({ id }) => id).sort(), [postgres, group, 'src/Orders.jsx', 'src/Totals.jsx'].sort());
  assert.equal(layoutOf(map, [], { onlyBroken: true }).nodes.length, 7, 'without a failure there is nothing to leave out');
  const closed = all.nodes.find(({ id }) => id === group), opened = layoutOf(map, [postgres], { open: [group] }).nodes.find(({ id }) => id === group);
  assert.ok(opened.height > closed.height + 3 * 20, 'an open file has room for its four addresses');
});

test('On a phone, each part is joined to the screens that need it', () => {
  const map = mapOf(APP), postgres = idOf(map, 'PostgreSQL'), { nodes, wires } = layoutOf(map, [postgres], { isNarrow: true });
  assert.ok(nodes.every(({ type }) => type !== 'routes'));
  assert.ok(Math.max(...nodes.map(({ x, width }) => x + width)) < 430, 'it fits on a phone in a readable size');
  assert.deepEqual(wires.filter(({ from }) => from === postgres).map(({ to, state }) => [to, state]).sort(), [['src/Orders.jsx', 'shows'], ['src/Totals.jsx', 'hides']]);
  assert.equal(wires.filter(({ from }) => from === 'server').length, 3);
});

test('Choosing something lights up only what belongs to it', () => {
  const map = mapOf(APP), postgres = idOf(map, 'PostgreSQL'), openai = idOf(map, 'OpenAI'), group = 'routes:server/app.js';
  const near = (id) => [...relatedTo(map, groupRoutes(map), id)].sort();
  assert.deepEqual(needsOf(map, 'src/Summary.jsx').map(({ name }) => name), ['The server', 'OpenAI']);
  assert.deepEqual(near('src/Summary.jsx'), ['server', openai, group, 'src/Summary.jsx'].sort());
  assert.deepEqual(near(postgres), [postgres, group, 'src/Orders.jsx', 'src/Totals.jsx'].sort());
  assert.equal(near(group).length, 7);
  assert.equal(near('server').length, 5);
});

test('Each step of a failure is explained', () => {
  const map = mapOf(APP), steps = (off, screen) => {
    const state = switchOff(map, off);
    return explainWay(map, state, state.screens.get(screen).cases[0]).map(({ code = '', text, path = '', line = '' }) => `${code} ${text} ${path}:${line}`.trim());
  };
  assert.deepEqual(steps([idOf(map, 'PostgreSQL')], 'src/Totals.jsx'), ['PostgreSQL is off. :', 'GET /api/totals answers as if nothing had happened. server/app.js:6', 'The screen sends this request. src/Totals.jsx:4']);
  assert.deepEqual(steps(['server'], 'src/Orders.jsx'), ['The server is off. :', 'GET /api/orders gets no answer. src/Orders.jsx:4']);
  const direct = mapOf({ 'src/Rates.jsx': "export function Rates() { const load = async () => { await fetch('https://api.stripe.com/v1/rates'); }; return <button onClick={load} />; }" });
  const state = switchOff(direct, ['Stripe']);
  assert.deepEqual(explainWay(direct, state, state.screens.get('src/Rates.jsx').cases[0]).map(({ text }) => text), ['Stripe is off.', 'The screen calls it directly.']);
});

test('Two connections to the same kind of database have different names', () => {
  const map = mapOf({ ...express("import { log } from './log.js';\napp.get('/api/orders', async (req, res) => { res.json((await db.query('x')).rows); });\napp.get('/api/logs', async (req, res) => { res.json((await log.query('x')).rows); });"), 'log.js': DB.replace('db =', 'log =') });
  assert.deepEqual(namesOf(map.parts).sort(), ['PostgreSQL (db)', 'PostgreSQL (log)', 'the server']);
});

test('The example shop shows every kind of outcome', () => {
  const map = mapOf(Object.fromEntries(Object.entries(EXAMPLE_FILES).map(([path, { content }]) => [path, content])));
  const line = (name) => { const off = [idOf(map, name)]; return summarize(map, off, switchOff(map, off)); };
  assert.deepEqual(['The server', 'Redis', 'PostgreSQL', 'Stripe', 'Resend', 'OpenAI'].map(line), [
    'With the server off, 3 screens hide it and 3 tell the user.', 'With Redis off, no screen is affected.', 'With PostgreSQL off, 3 screens hide it and 2 tell the user.',
    'With Stripe off, 1 screen tells the user.', 'With Resend off, 1 screen hides it.', 'With OpenAI off, 1 screen hides it.']);
  assert.deepEqual(['Redis', 'PostgreSQL', 'Stripe'].map((name) => preview(switchOff(map, [idOf(map, name)]))), [
    { isBad: false, text: 'No screen needs it' }, { isBad: true, text: '3 screens would hide it' }, { isBad: false, text: 'The user would be told' }]);
  assert.deepEqual(findProblems(map, switchOff(map, [idOf(map, 'PostgreSQL')])).map(({ end, screens }) => [end.why, ...screens.values()]), [['server', 'Orders'], ['unchecked', 'Reviews'], ['floating', 'Account']]);
  assert.equal(EXAMPLE_NAME, 'corner-shop');
});

test('RepoKit itself tells the user, whichever of its parts fails', () => {
  const root = new URL('../', import.meta.url);
  const paths = ['src', 'apps/server/src'].flatMap((folder) => readdirSync(new URL(folder, root), { recursive: true }).map((name) => `${folder}/${name.replaceAll('\\', '/')}`));
  // The folders in src/core make no requests, so reading them would only cost time.
  const code = paths.filter((path) => /\.jsx?$/.test(path) && !/^src\/(?:core\/.+\/|data\/)/.test(path));
  const map = mapOf(Object.fromEntries(code.map((path) => [path, readFileSync(new URL(path, root), 'utf8')])));
  const places = (verdict) => map.parts.flatMap(({ id, name }) => findProblems(map, switchOff(map, [id]), verdict).map(({ end }) => `${name} off: ${end.path}:${end.line}`));
  assert.ok(map.parts.some(({ name }) => name === 'PostgreSQL') && places('shows').length > 20, 'the requests are found');
  assert.deepEqual([places('hides'), places('unsure')], [[], []]);
});
