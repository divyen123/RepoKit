import assert from 'node:assert/strict';
import test from 'node:test';
import { createEstimator } from '../src/core/growth/estimate.js';
import { buildGrowthModel } from '../src/core/growth/model.js';
import { stepTitles } from '../src/core/growth/words.js';

const M = 1_000_000;
const read = (files) => {
  const model = buildGrowthModel(Object.entries(files).map(([path, content]) => ({ path, content }))), estimate = createEstimator(model);
  return { model, routes: model.routes.map((route) => ({ name: `${route.method} ${route.path}`, route, total: estimate(route, M), titles: [...stepTitles(route, estimate).values()] })) };
};

// One question, asked with every library: the newest 20 posts of an author. Without an index that reads the whole table.

const SQL = 'CREATE TABLE users (id serial PRIMARY KEY, email text UNIQUE);\nCREATE TABLE posts (id serial PRIMARY KEY, title text, author_id int REFERENCES users(id), created_at timestamptz);';
const DRIZZLE = `import { pgTable, serial, text, integer, timestamp } from 'drizzle-orm/pg-core';
export const users = pgTable('users', { id: serial('id').primaryKey(), email: text('email').unique() });
export const posts = pgTable('posts', { id: serial('id').primaryKey(), title: text('title'), authorId: integer('author_id').references(() => users.id), createdAt: timestamp('created_at') });`;
const app = (body, top = '') => `import express from 'express';\n${top}\nconst app = express();\napp.get('/posts/by/:id', async (req, res) => { ${body} });`;
const LIBRARIES = {
  pg: { 'schema.sql': SQL, 'app.js': app("const { rows } = await pool.query('SELECT * FROM posts WHERE author_id = $1 ORDER BY created_at DESC LIMIT 20', [req.params.id]); res.json(rows);", "import { pool } from './db.js';") },
  'postgres.js': { 'schema.sql': SQL, 'app.js': app('res.json(await sql`SELECT * FROM posts WHERE author_id = ${req.params.id} ORDER BY created_at DESC LIMIT 20`);', "import postgres from 'postgres';\nconst sql = postgres(process.env.DATABASE_URL);") },
  'better-sqlite3': { 'schema.sql': SQL, 'app.js': app("res.json(db.prepare('SELECT * FROM posts WHERE author_id = ? ORDER BY created_at DESC LIMIT 20').all(req.params.id));", "import Database from 'better-sqlite3';\nconst db = new Database('app.db');") },
  Drizzle: { 'schema.js': DRIZZLE, 'app.js': app('res.json(await db.select().from(posts).where(eq(posts.authorId, req.params.id)).orderBy(desc(posts.createdAt)).limit(20));', "import { desc, eq } from 'drizzle-orm';\nimport { db } from './db.js';\nimport { posts } from './schema.js';") },
  'Drizzle, relational': { 'schema.js': DRIZZLE, 'app.js': app('res.json(await db.query.posts.findMany({ where: eq(posts.authorId, req.params.id), orderBy: [desc(posts.createdAt)], limit: 20 }));', "import { desc, eq } from 'drizzle-orm';\nimport { db } from './db.js';\nimport { posts } from './schema.js';") },
  Prisma: { 'schema.prisma': 'model User {\n  id Int @id\n  posts Post[]\n  @@map("users")\n}\nmodel Post {\n  id Int @id\n  title String\n  authorId Int @map("author_id")\n  author User @relation(fields: [authorId], references: [id])\n  createdAt DateTime @map("created_at")\n  @@map("posts")\n}',
    'app.js': app("res.json(await prisma.post.findMany({ where: { authorId: Number(req.params.id) }, orderBy: { createdAt: 'desc' }, take: 20 }));", "import { PrismaClient } from '@prisma/client';\nconst prisma = new PrismaClient();") },
  Knex: { 'schema.sql': SQL, 'app.js': app("res.json(await knex('posts').where({ author_id: req.params.id }).orderBy('created_at', 'desc').limit(20));", "import knex from './knex.js';") },
  Kysely: { 'schema.sql': SQL, 'app.js': app("res.json(await db.selectFrom('posts').selectAll().where('author_id', '=', req.params.id).orderBy('created_at', 'desc').limit(20).execute());", "import { db } from './db.js';") },
  Supabase: { 'schema.sql': SQL, 'app.js': app("const { data } = await supabase.from('posts').select('*').eq('author_id', req.params.id).order('created_at', { ascending: false }).limit(20); res.json(data);", "import { createClient } from '@supabase/supabase-js';\nconst supabase = createClient('a', 'b');") },
  Mongoose: { 'post.js': "import { Schema, model } from 'mongoose';\nexport const Post = model('Post', new Schema({ title: String, author_id: { type: Schema.Types.ObjectId, ref: 'User' }, created_at: Date }));", 'app.js': app('res.json(await Post.find({ author_id: req.params.id }).sort({ created_at: -1 }).limit(20));', "import { Post } from './post.js';") },
  Sequelize: { 'post.js': "import { DataTypes, Sequelize } from 'sequelize';\nexport const Post = new Sequelize('x').define('Post', { title: DataTypes.STRING, author_id: DataTypes.INTEGER, created_at: DataTypes.DATE }, { tableName: 'posts', timestamps: false });", 'app.js': app("res.json(await Post.findAll({ where: { author_id: req.params.id }, order: [['created_at', 'DESC']], limit: 20 }));", "import { Post } from './post.js';") },
  TypeORM: { 'post.ts': "import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';\n@Entity('posts') export class Post { @PrimaryGeneratedColumn() id: number; @Column() author_id: number; @Column() created_at: Date; }", 'app.ts': app("res.json(await source.getRepository(Post).find({ where: { author_id: +req.params.id }, order: { created_at: 'DESC' }, take: 20 }));", "import { source } from './source';\nimport { Post } from './post';") },
};

test('understands one question in every library', () => {
  for (const [name, files] of Object.entries(LIBRARIES)) {
    const { routes: [route] } = read(files);
    assert.deepEqual([route?.name, route?.titles, Math.round(route?.total.read), Math.round(route?.total.returned)], ['GET /posts/by/:id', ['List `posts` by `author_id`, newest first, up to 20'], M, 20], name);
  }
  // Nothing describes the collections of the MongoDB driver, so the index may or may not be there.
  const { routes: [route] } = read({ 'app.js': app("res.json(await db.collection('posts').find({ author_id: req.params.id }).sort({ created_at: -1 }).limit(20).toArray());", "import { MongoClient } from 'mongodb';\nconst db = new MongoClient(process.env.MONGO_URL).db();") });
  assert.deepEqual([route.titles, route.total.read, route.total.maybe], [['List `posts` by `author_id`, newest first, up to 20'], 20, M]);
});

// One lookup, reached in every way that a server can offer it.

const LOOKUP = "pool.query('SELECT * FROM users WHERE id = $1', [id])", FIND = "import { pool } from '../db.js';\nexport const findUser = async (id) => (await pool.query('SELECT * FROM users WHERE id = $1', [id])).rows[0];";
const ROUTES = {
  'Express with a router': ['GET /api/users/:id', { 'src/server.js': "import express from 'express';\nimport users from './users.js';\nconst app = express();\napp.use('/api/users', users);", 'src/users.js': "import { Router } from 'express';\nimport { findUser } from './find.js';\nconst router = Router();\nrouter.get('/:id', async (req, res) => { res.json(await findUser(req.params.id)); });\nexport default router;" }],
  'Express with a controller class': ['GET /users/:id', { 'src/app.js': "import express from 'express';\nimport { findUser } from './find.js';\nclass Users { show = async (req, res) => { res.json(await findUser(req.params.id)); }; }\nconst users = new Users();\nexpress().route('/users/:id').get(wrap(users.show));" }],
  'Express without a name': ['GET /users/:id', { 'src/app.js': "import express from 'express';\nimport { findUser } from './find.js';\nexpress().get('/users/:id', async (req, res) => { res.json(await findUser(req.params.id)); }).listen(3000);" }],
  Fastify: ['GET /users/:id', { 'src/app.js': "import Fastify from 'fastify';\nimport { findUser } from './find.js';\nconst app = Fastify();\napp.route({ method: 'GET', url: '/users/:id', handler: async (request) => findUser(request.params.id) });" }],
  'Fastify with a plugin in place': ['GET /v1/users/:id', { 'src/app.js': "import Fastify from 'fastify';\nimport { findUser } from './find.js';\nconst app = Fastify();\napp.register(async (inner) => { inner.get('/users/:id', async (request) => findUser(request.params.id)); }, { prefix: '/v1' });" }],
  'Elysia with a group': ['GET /v1/users/:id', { 'src/app.js': "import { Elysia } from 'elysia';\nimport { findUser } from './find.js';\nnew Elysia({ prefix: '/v1' }).group('/users', (app) => app.get('/:id', ({ params }) => findUser(params.id))).get('/health', () => 'ok').listen(3000);" }],
  'Koa with a prefix': ['GET /v1/users/:id', { 'src/app.js': "import Router from '@koa/router';\nimport { findUser } from './find.js';\nconst router = new Router({ prefix: '/v1' });\nrouter.get('/users/:id', async (ctx) => { ctx.body = await findUser(ctx.params.id); });" }],
  'Hono with a group': ['GET /users/:id', { 'src/app.js': "import { Hono } from 'hono';\nimport { users } from './users.js';\nconst app = new Hono();\napp.route('/users', users);", 'src/users.js': "import { Hono } from 'hono';\nimport { findUser } from './find.js';\nexport const users = new Hono();\nusers.get('/:id', async (c) => c.json(await findUser(c.req.param('id'))));" }],
  'Hono in one chain': ['GET /v1/users/:id', { 'src/app.js': "import { Hono } from 'hono';\nimport { findUser } from './find.js';\nexport const api = new Hono().basePath('/v1')\n  .get('/health', (c) => c.text('ok'))\n  .get('/users/:id', async (c) => c.json(await findUser(c.req.param('id'))));" }],
  'Next.js route': ['GET /api/users/:id', { 'app/api/users/[id]/route.js': "import { findUser } from '../../../../src/find.js';\nexport async function GET(request, { params }) { const { id } = await params; return Response.json(await findUser(id)); }" }],
  'Next.js page': ['PAGE /users/:id', { 'app/users/[id]/page.jsx': "import { findUser } from '../../../src/find.js';\nexport default async function Page({ params }) { const user = await findUser((await params).id); return <h1>{user.email}</h1>; }" }],
  'Next.js page with a component': ['PAGE /me', { 'app/me/page.jsx': "import { Card } from '../../src/Card.jsx';\nexport default function Page() { return <main><Card id={1} /></main>; }", 'src/Card.jsx': "import { findUser } from './find.js';\nexport async function Card({ id }) { const user = await findUser(id); return <b>{user.email}</b>; }" }],
  'Next.js pages folder': ['PAGE /users/:id', { 'pages/users/[id].jsx': "import { findUser } from '../../src/find.js';\nexport async function getServerSideProps({ params }) { return { props: { user: await findUser(params.id) } }; }\nexport default function Page({ user }) { return <b>{user.email}</b>; }" }],
  'Next.js API folder': ['ALL /api/users/:id', { 'pages/api/users/[id].js': "import { findUser } from '../../../src/find.js';\nexport default async function handler(req, res) { res.json(await findUser(req.query.id)); }" }],
  'Server action': ['ACTION loadUser()', { 'app/actions.js': "'use server';\nimport { findUser } from '../src/find.js';\nexport async function loadUser(id) { return findUser(id); }" }],
  Remix: ['PAGE /users/:id', { 'package.json': '{ "dependencies": { "@remix-run/node": "2" } }', 'app/routes/users.$id.jsx': "import { json } from '@remix-run/node';\nimport { findUser } from '../../src/find.js';\nexport async function loader({ params }) { return json(await findUser(params.id)); }" }],
  SvelteKit: ['PAGE /users/:id', { 'src/routes/users/[id]/+page.server.js': "import { findUser } from '../../../find.js';\nexport const load = async ({ params }) => ({ user: await findUser(params.id) });" }],
  Nitro: ['GET /api/users/:id', { 'server/api/users/[id].get.js': "import { findUser } from '../../../src/find.js';\nexport default defineEventHandler(async (event) => findUser(getRouterParam(event, 'id')));" }],
  NestJS: ['GET /users/:id', { 'src/users.controller.ts': "import { Controller, Get, Param } from '@nestjs/common';\nimport { UsersService } from './users.service';\n@Controller('users') export class UsersController { constructor(private readonly users: UsersService) {}\n  @Get(':id') show(@Param('id') id: string) { return this.users.find(id); } }", 'src/users.service.ts': "import { Injectable } from '@nestjs/common';\nimport { findUser } from './find.js';\n@Injectable() export class UsersService { find(id: string) { return findUser(id); } }" }],
  tRPC: ['QUERY user.byId', { 'src/routers/user.ts': "import { z } from 'zod';\nimport { findUser } from '../find.js';\nimport { createTRPCRouter, publicProcedure } from '../trpc';\nexport const userRouter = createTRPCRouter({ byId: publicProcedure.input(z.object({ id: z.string() })).query(({ input }) => findUser(input.id)) });" }],
  GraphQL: ['QUERY user', { 'src/resolvers.js': "import { findUser } from './find.js';\nexport const resolvers = { Query: { user: (_, { id }) => findUser(id) } };" }],
};

test('finds the routes of every framework and follows them to the database', () => {
  for (const [name, [expected, files]] of Object.entries(ROUTES)) {
    const { routes } = read({ 'db.js': "import pg from 'pg';\nexport const pool = new pg.Pool();", 'schema.sql': SQL, 'src/find.js': FIND, ...files });
    const found = routes.filter((route) => route.titles.length);
    assert.deepEqual(found.map((route) => [route.name, route.titles, route.total.read]), [[expected, ['Find one of `users` by `id`'], 1]], name);
  }
});

// What happens around a query: middleware, loops, checks on what visitors send, and code that no route reaches.

const server = (body, extra = {}) => read({ 'schema.sql': SQL, 'db.js': "import pg from 'pg';\nexport const pool = new pg.Pool();", 'server.js': `import express from 'express';\nimport { pool } from './db.js';\nconst app = express();\n${body}`, ...extra }).routes;

test('counts what middleware sends before a route', () => {
  const [open, closed] = server(`async function auth(req, res, next) { req.user = (await ${LOOKUP.replace('[id]', '[req.headers.id]')}).rows[0]; next(); }
    app.get('/open', (req, res) => { res.json({}); });\napp.get('/me', auth, (req, res) => { res.json(req.user); });`);
  assert.deepEqual([open.titles, closed.titles], [[], ['Find one of `users` by `id`']]);
  // In a chain, only what comes before a route counts.
  const chain = server(`const auth = async (c, next) => { await ${LOOKUP.replace('[id]', '[1]')}; await next(); };\nnew Hono().get('/open', (c) => c.json({})).use(auth).get('/me', (c) => c.json({}));`);
  assert.deepEqual(chain.map((route) => [route.name, route.titles.length]), [['GET /open', 0], ['GET /me', 1]]);
});

test('follows every kind of loop', () => {
  const start = "const { rows } = await pool.query('SELECT * FROM posts LIMIT 30'); const load = (id) => pool.query('SELECT * FROM users WHERE id = $1', [id]);";
  for (const loop of ['for (const post of rows) await load(post.author_id);', 'await Promise.all(rows.map((post) => load(post.author_id)));', 'await Promise.all(rows.map(async (post) => { await load(post.author_id); }));',
    'rows.forEach((post) => load(post.author_id));', 'for (let i = 0; i < rows.length; i++) await load(rows[i].author_id);', 'for await (const post of rows) await load(post.author_id);', 'let i = 0; while (i < rows.length) { await load(rows[i].author_id); i++; }', 'while (rows.length) await load(rows.pop().author_id);']) {
    const [route] = server(`app.get('/posts', async (req, res) => { ${start} ${loop} res.json(rows); });`);
    assert.deepEqual([route.titles.length, route.total.queries], [2, 31], loop);
  }
});

test('follows callbacks and promises of the older kind', () => {
  const LIST = 'SELECT * FROM posts LIMIT 30', ONE = 'SELECT * FROM users WHERE id = $1';
  for (const body of [
    `pool.query('${LIST}', (error, { rows }) => { rows.forEach((post) => { pool.query('${ONE}', [post.author_id], (error, found) => { post.author = found.rows[0]; }); }); });`,
    `const load = (sql, values) => new Promise((resolve, reject) => { pool.query(sql, values, (error, found) => { if (error) reject(error); else resolve(found.rows); }); }); for (const post of await load('${LIST}')) await load('${ONE}', [post.author_id]);`,
    `const load = util.promisify(pool.query).bind(pool); for (const post of (await load('${LIST}')).rows) await load('${ONE}', [post.author_id]);`,
    `db.each('${LIST}', (error, post) => { db.get('${ONE}', post.author_id, (error, user) => { post.author = user; }); }, () => res.end());`,
  ]) {
    const [route] = server(`app.get('/posts', async (req, res) => { ${body} });`);
    assert.deepEqual([route.titles, route.total.queries], [['List `posts`, up to 30', 'Find one of `users` by `id`'], 31], body);
  }
});

test('follows transactions, whatever their connection is called', () => {
  const USER = { 'user.ts': "import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';\n@Entity('users') export class User { @PrimaryGeneratedColumn() id: number; @Column() email: string; }" };
  for (const [body, files] of [
    ["await knex.transaction(async (work) => { await work('users').where({ id: req.query.id }).first(); });", { 'schema.sql': SQL }],
    ['await sql.begin(async (work) => { await work`SELECT * FROM users WHERE id = ${req.query.id}`; });', { 'schema.sql': SQL }],
    ["await db.tx(async (work) => { await work.oneOrNone('SELECT * FROM users WHERE id = $<id>', { id: req.query.id }); });", { 'schema.sql': SQL }],
    ['await source.transaction(async (work) => { await work.findOneBy(User, { id: req.query.id }); });', USER],
    ['await source.manager.getRepository(User).findOneBy({ id: req.query.id });', USER],
  ]) {
    const { routes: [route] } = read({ ...files, 'app.ts': `import express from 'express';\nimport { User } from './user';\nconst app = express();\napp.get('/me', async (req, res) => { ${body} res.end(); });` });
    assert.deepEqual([route.titles, route.total.read], [['Find one of `users` by `id`'], 1], body);
  }
  const { routes: [save] } = read({ ...USER, 'app.ts': "import express from 'express';\nimport { User } from './user';\nexpress().post('/me', async (req, res) => { await source.transaction(async (em) => { const user = await em.findOneBy(User, { id: 1 }); user.email = req.body.email; await em.save(user); }); });" });
  assert.deepEqual(save.titles, ['Find one of `users` by `id`', 'Add or update a row in `users`']);
});

test('believes checks on what visitors send', () => {
  const rows = (check) => server(`app.get('/posts', async (req, res) => { ${check} const { rows } = await pool.query('SELECT * FROM posts LIMIT $1', [limit]); res.json(rows); });`, { 'rules.js': "import { z } from 'zod';\nexport const page = z.object({ limit: z.coerce.number().int().min(1).max(40).default(10) });" })[0].total.returned;
  assert.equal(rows('const limit = Math.min(req.query.limit, 40);'), 40);
  assert.equal(rows("const { page } = await import('./rules.js'); const { limit } = page.parse(req.query);"), 40);
  assert.equal(rows('const limit = Number(req.query.limit);'), 100); // a guess
});

test('follows filters and limits that a helper puts together', () => {
  const MODELS = "const { Schema, model } = require('mongoose');\nconst task = new Schema({ title: String, owner: { type: Schema.Types.ObjectId, ref: 'User' }, open: Boolean, tags: [String], members: [{ user: Schema.Types.ObjectId }] });\ntask.index({ owner: 1 });\nmodule.exports = { Task: model('Task', task) };";
  const ask = (body) => { const { routes: [route] } = read({ 'models.js': MODELS, 'app.js': `const express = require('express');\nconst { Task } = require('./models');\nconst pageOf = (query) => ({ take: Math.min(Number(query.limit) || 20, 50) });\nconst mine = (user) => ({ owner: user.id, open: true });\nconst app = express();\napp.get('/tasks', async (req, res) => { ${body} });` }); return [route.titles.at(-1), Math.round(route.total.read)]; };
  assert.deepEqual(ask('const { take } = pageOf(req.query); res.json(await Task.find(mine(req.user)).limit(take));'), ['List `tasks` by `owner` and `open`, up to 50', 100]);
  // `null` is a filter, but a value that is missing is not.
  assert.deepEqual(ask('res.json(await Task.find({ owner: null }).limit(5));')[0], 'List `tasks` by `owner`, up to 5');
  assert.deepEqual(ask('res.json(await Task.find({ owner: undefined }).limit(5));'), ['List `tasks`, up to 5', 5]);
  assert.deepEqual(ask("res.json(await Task.find({ owner: { $in: ['a', 'b'] } }).limit(5));")[0], 'List `tasks` by `owner`, up to 5');
  // Every way to look inside lists, and a rule that has to be worked out for each document.
  assert.deepEqual(ask('res.json(await Task.findOne({ members: { $elemMatch: { user: req.user.id } } }));'), ['Find one of `tasks` by `members.user`', M]);
  assert.deepEqual(ask('res.json(await Task.findOne({ tags: { $all: [req.query.tag] } }));'), ['Find one of `tasks` by `tags`', M]);
  assert.deepEqual(ask("res.json(await Task.find({ $expr: { $eq: [{ $month: '$due' }, 5] } }).limit(5));")[0], 'List `tasks` by `due`, up to 5');
});

test('follows the stages of a MongoDB pipeline that find rows by themselves', () => {
  const ask = (stages) => { const { routes: [route] } = read({ 'app.js': app(`res.json(await db.collection('notes').aggregate(${stages}).toArray());`, "import { MongoClient } from 'mongodb';\nconst db = new MongoClient('x').db();") }); return [route.titles[0], route.total.read]; };
  assert.deepEqual(ask("[{ $vectorSearch: { path: 'vec', queryVector: req.body.v, limit: 5 } }]"), ['List `notes`, the closest `vec` first, up to 5', 5]);
  assert.deepEqual(ask("[{ $geoNear: { near: req.body.p, key: 'place' } }, { $limit: 5 }]"), ['List `notes`, the closest `place` first, up to 5', 5]);
  assert.deepEqual(ask("[{ $search: { text: { query: 'x', path: 'title' } } }, { $limit: 5 }]"), ['List `notes`, up to 5', 5]);
  assert.deepEqual(ask('[{ $sample: { size: 5 } }]'), ['List `notes`, up to 5', 5]);
});

test('keeps the place of routes that a function puts together', () => {
  const [route] = server("app.use('/api', makeUsers(pool));\nfunction makeUsers(db) { const router = express.Router(); router.get('/users/:id', async (req, res) => { res.json(await db.query('SELECT * FROM users WHERE id = $1', [req.params.id])); }); return router; }");
  assert.deepEqual([route.name, route.titles], ['GET /api/users/:id', ['Find one of `users` by `id`']]);
});

test('finds callers behind a helper that adds the start of a path', () => {
  const ROUTES = "app.get('/api/v1/orders', async (req, res) => { res.json(await pool.query('SELECT * FROM posts')); });\napp.get('/api/v1/orders/:id', async (req, res) => { res.json(await pool.query('SELECT * FROM posts WHERE id = $1', [req.params.id])); });";
  const API = "import axios from 'axios';\nconst api = axios.create({ baseURL: '/api/v1' });\nexport const orders = () => api.get('/orders');\nexport const order = (id) => api.get(`/orders/${id}`);";
  assert.deepEqual(server(ROUTES, { 'web/api.js': API }).map(({ route }) => route.callers), [[{ path: 'web/api.js', line: 3 }], [{ path: 'web/api.js', line: 4 }]]);
  // A plain fetch('/orders') asks for exactly that path.
  assert.deepEqual(server(ROUTES, { 'web/api.js': "export const orders = () => fetch('/orders');" })[0].route.callers, []);
});

test('lists jobs that no route calls, but not helpers or tests', () => {
  const names = server(`app.get('/users', async (req, res) => { res.json(await list()); });\nasync function list() { return (await pool.query('SELECT * FROM users')).rows; }`, {
    'jobs/clean.js': "import { pool } from '../db.js';\nconst old = () => pool.query('SELECT id FROM posts');\nexport async function clean() { for (const post of (await old()).rows) await pool.query('DELETE FROM posts WHERE id = $1', [post.id]); }",
    'tests/list.test.js': "import { pool } from '../db.js';\nexport async function reset() { await pool.query('DELETE FROM users'); }",
  });
  assert.deepEqual(names.map((route) => route.name), ['GET /users', 'FUNCTION clean()']);
});

test('says which routes send SQL that cannot be read', () => {
  const { model, routes } = read({ 'schema.sql': SQL, 'app.js': `import express from 'express';
import { pool } from './db.js';
import { buildReport } from './report.js';
const app = express();
app.get('/health', (req, res) => res.send('ok'));
app.get('/report', async (req, res) => {
  res.json(await pool.query(buildReport(req.query)));
});
app.get('/both', async (req, res) => {
  await pool.query('SELECT * FROM users LIMIT 5');
  res.json(await pool.query(buildReport(req.query)));
});`, 'report.js': "import { parts } from 'somewhere';\nexport const buildReport = (query) => parts(query).join(' ');" });
  assert.deepEqual(routes.map(({ name, route }) => [name, route.steps.length, route.unread]), [['GET /health', 0, []], ['GET /report', 0, [{ path: 'app.js', line: 7 }]], ['GET /both', 1, [{ path: 'app.js', line: 11 }]]]);
  assert.deepEqual(model.unread, [{ path: 'app.js', line: 7 }, { path: 'app.js', line: 11 }]);
});

test('gives each call to the closest route', () => {
  const [search, one] = server(`app.get('/posts/search', async (req, res) => { res.json((await pool.query('SELECT * FROM posts')).rows); });\napp.get('/posts/:id', async (req, res) => { res.json((await pool.query('SELECT * FROM posts WHERE id = $1', [req.params.id])).rows[0]); });`,
    { 'web/Search.jsx': "export function Search() { const run = () => fetch('/posts/search').then((r) => r.json()); return <button onClick={run}>Go</button>; }" });
  assert.deepEqual([search.route.callers.map((caller) => caller.path), one.route.callers], [['web/Search.jsx'], []]);
});

test('leaves the database catalogue and secrets out of its answer', () => {
  const { model } = read({ 'schema.sql': SQL, 'server.js': "import express from 'express';\nimport { pool } from './db.js';\nexpress().get('/health', async (req, res) => { await pool.query('SELECT 1'); await pool.query('SELECT * FROM pg_stat_activity'); await pool.query(\"SELECT * FROM users WHERE email = 'root@secret.example'\"); res.json({}); });" });
  assert.equal(model.routes[0].steps.length, 1);
  assert.doesNotMatch(JSON.stringify(model), /secret\.example|pg_stat/);
});
