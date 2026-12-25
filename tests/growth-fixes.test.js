import assert from 'node:assert/strict';
import test from 'node:test';
import { createEstimator, MAX_ROWS, MIN_ROWS } from '../src/core/growth/estimate.js';
import { findFixes } from '../src/core/growth/fixes.js';
import { buildGrowthModel } from '../src/core/growth/model.js';
import { contextOf, explainStep, fixReport, fullNumber, shortNumber, stepTitles } from '../src/core/growth/words.js';
import { GROWTH_SAMPLE } from '../src/data/growthSample.js';

const M = MAX_ROWS;
const build = (files) => buildGrowthModel(Object.entries(files).map(([path, content]) => ({ path, content })));
const named = (model, name) => model.routes.find((route) => `${route.method} ${route.path}` === name);

const SQL = `CREATE TABLE users (id serial PRIMARY KEY, email text UNIQUE, name text);
CREATE TABLE posts (id serial PRIMARY KEY, title text, author_id int REFERENCES users(id), state text CHECK (state IN ('draft', 'live')), created_at timestamptz);`;
const route = (body, sql = SQL) => build({ 'schema.sql': sql, 'app.js': `import express from 'express';\nimport { pool } from './db.js';\nconst app = express();\napp.get('/x', async (req, res) => { ${body} });` });
const query = (text, sql) => route(`const { rows } = await pool.query(${JSON.stringify(text)}, [req.query.a]); res.json(rows);`, sql);
const codes = (model, options) => findFixes(model, options).map((fix) => fix.code);

test('suggests the index a query needs', () => {
  const index = (columns) => `CREATE INDEX posts_${columns.replace(/\W+/g, '_')}_idx ON posts (${columns});`;
  assert.deepEqual(codes(query('SELECT * FROM posts WHERE author_id = $1 ORDER BY created_at DESC LIMIT 20')), [index('author_id, created_at')]);
  assert.deepEqual(codes(query('SELECT * FROM posts ORDER BY created_at DESC LIMIT 20')), [index('created_at')]);
  assert.deepEqual(codes(query("SELECT * FROM posts WHERE state = 'live' ORDER BY created_at DESC LIMIT 20")), [index('state, created_at')]);
  assert.deepEqual(codes(query('SELECT count(*) FROM posts WHERE title = $1')), [index('title')]);
  assert.deepEqual(codes(query('SELECT * FROM users WHERE lower(email) = $1 LIMIT 1')), ['CREATE INDEX users_lower_email__idx ON users (lower(email));']);
  assert.deepEqual(codes(query('SELECT u.name, p.title FROM users u JOIN posts p ON p.author_id = u.id WHERE u.id = $1 LIMIT 50')), [index('author_id')]);
  assert.match(codes(query('SELECT * FROM posts WHERE title ILIKE $1 LIMIT 20')).join(), /USING gin \(title gin_trgm_ops\)/);
  // Nothing to add: the index is there, a unique key already leads to the row, or a column with two values would not help.
  assert.deepEqual(codes(query('SELECT * FROM posts WHERE author_id = $1 LIMIT 20', `${SQL}\nCREATE INDEX a ON posts (author_id, state);`)), []);
  assert.deepEqual(codes(query('SELECT * FROM posts WHERE id = $1')), []);
  assert.deepEqual(codes(query("SELECT count(*) FROM posts WHERE state = 'live'")), []);
});

test('writes the index the way the project does', () => {
  const app = (line, top) => `import express from 'express';\n${top}\nconst app = express();\napp.get('/x', async (req, res) => { res.json(${line}); });`;
  const cases = {
    "index('posts_author_id_idx').on(table.authorId)": { 'schema.js': "import { pgTable, serial, integer } from 'drizzle-orm/pg-core';\nexport const posts = pgTable('posts', { id: serial('id').primaryKey(), authorId: integer('author_id') });", 'app.js': app('await db.select().from(posts).where(eq(posts.authorId, 1)).limit(9)', "import { eq } from 'drizzle-orm';\nimport { db } from './db.js';\nimport { posts } from './schema.js';") },
    '@@index([authorId])': { 'schema.prisma': 'model Post {\n  id Int @id\n  authorId Int @map("author_id")\n}', 'app.js': app('await prisma.post.findMany({ where: { authorId: 1 }, take: 9 })', "import { prisma } from './db.js';") },
    'schema.index({ author: 1 })': { 'post.js': "import { Schema, model } from 'mongoose';\nexport const Post = model('Post', new Schema({ author: { type: Schema.Types.ObjectId, ref: 'User' } }));", 'app.js': app('await Post.find({ author: req.user.id }).limit(9)', "import { Post } from './post.js';") },
    "table.index(['author_id'])": { 'migrations/1.js': "exports.up = (knex) => knex.schema.createTable('posts', (t) => { t.increments('id'); t.integer('author_id'); });", 'app.js': app("await knex('posts').where({ author_id: 1 }).limit(9)", "import knex from './knex.js';") },
  };
  for (const [code, files] of Object.entries(cases)) assert.deepEqual(codes(build(files)), [code]);
});

// What each database offers for a search. A wrong kind of index would do nothing.
const POSTS = 'CREATE TABLE posts (id int PRIMARY KEY, title varchar(200), body text, tags text[], spot geography, embedding vector(1536), big vector(3072), "authorName" text, data jsonb, day timestamp, author_id int);';
const search = (driver, text) => codes(build({ 'package.json': `{ "dependencies": { "${driver}": "1" } }`, 'schema.sql': POSTS, 'app.js': `import express from 'express';\nimport { pool } from './db.js';\nconst app = express();\napp.get('/x', async (req, res) => { res.json(await pool.query(${JSON.stringify(text)}, [req.query.a])); });` })).join('\n');

test('suggests a search index that the database has', () => {
  const LIKE = "SELECT id FROM posts WHERE title LIKE CONCAT('%', ?, '%') LIMIT 20";
  assert.match(search('pg', LIKE), /^CREATE EXTENSION IF NOT EXISTS pg_trgm;\nCREATE INDEX \w+ ON posts USING gin \(title gin_trgm_ops\);$/);
  assert.match(search('mysql2', LIKE), /^ALTER TABLE posts ADD FULLTEXT INDEX \w+ \(title\);$/);
  assert.match(search('better-sqlite3', LIKE), /^CREATE VIRTUAL TABLE posts_search USING fts5\(title, content='posts'\);\nINSERT INTO posts_search\(posts_search\) VALUES \('rebuild'\);$/);
  assert.match(search('pg', 'SELECT id FROM posts WHERE tags @> ARRAY[$1] LIMIT 20'), /USING gin \(tags\);$/);
  assert.match(search('pg', "SELECT id FROM posts WHERE to_tsvector('english', title) @@ plainto_tsquery($1) LIMIT 20"), /USING gin \(to_tsvector\('english', title\)\);$/);
  assert.match(search('pg', 'SELECT id FROM posts WHERE ST_DWithin(spot, $1, 500) LIMIT 20'), /USING gist \(spot\);$/);
  assert.match(search('mysql2', 'SELECT id FROM posts WHERE ST_Within(spot, ?) LIMIT 20'), /ADD SPATIAL INDEX \w+ \(spot\);$/);
  // Text that starts with something known only needs an ordinary index, written in the way that LIKE can use.
  const START = "SELECT id FROM posts WHERE title LIKE 'abc%' LIMIT 20";
  assert.deepEqual(['pg', 'mysql2', 'better-sqlite3'].map((driver) => search(driver, START).match(/\(.*\)/)[0]), ['(title text_pattern_ops)', '(title)', '(title COLLATE NOCASE)']);
});

test('SQLite runs what is suggested for it, and uses it', async (t) => {
  const sqlite = await import('node:sqlite').catch(() => null);
  if (!sqlite) return t.skip('This version of Node has no SQLite.');
  const TABLE = 'CREATE TABLE posts (id INTEGER PRIMARY KEY, title TEXT, author_id INTEGER, created_at TEXT, data TEXT);';
  for (const [text, asked = text] of [["SELECT * FROM posts WHERE title LIKE 'abc%' LIMIT 20"], ['SELECT * FROM posts WHERE author_id = ? ORDER BY created_at DESC LIMIT 20'], ['SELECT * FROM posts WHERE lower(title) = ? LIMIT 20'], ["SELECT * FROM posts WHERE data->>'kind' = ? LIMIT 20"], ['SELECT * FROM posts WHERE created_at BETWEEN ? AND ? LIMIT 20'],
    ["SELECT * FROM posts WHERE date(created_at) = ? LIMIT 20", 'SELECT * FROM posts WHERE created_at >= ? AND created_at < ? LIMIT 20'], ["SELECT * FROM posts WHERE title LIKE '%' || ? || '%' LIMIT 20", 'SELECT rowid FROM posts_search WHERE posts_search MATCH ? LIMIT 20']]) {
    const db = new sqlite.DatabaseSync(':memory:'), [code] = codes(build({ 'package.json': '{ "dependencies": { "better-sqlite3": "1" } }', 'schema.sql': TABLE, 'app.js': `import express from 'express';\nexpress().get('/x', (req, res) => { res.json(db.prepare(${JSON.stringify(text)}).all(req.query.a, req.query.b)); });` }));
    db.exec(TABLE);
    db.exec(code);
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${asked}`).all().map((row) => row.detail).join('\n');
    assert.match(plan, /^(?:SEARCH posts USING INDEX posts_\w+_idx|SCAN posts_search VIRTUAL TABLE INDEX \d+:M)/, `${text}\n${code}\n${plan}`);
    assert.doesNotMatch(plan, /TEMP B-TREE/, text); // the index also keeps the order
  }
});

test('suggests an index that leads to the closest rows first', () => {
  const near = (sign, column = 'embedding') => search('pg', `SELECT id FROM posts ORDER BY ${column} ${sign} $1 LIMIT 5`);
  for (const [sign, ops] of [['<->', 'l2'], ['<=>', 'cosine'], ['<#>', 'ip'], ['<+>', 'l1']]) assert.match(near(sign), new RegExp(`USING hnsw \\(embedding vector_${ops}_ops\\);$`));
  assert.match(near('<=>', 'big'), /USING hnsw \(\(big::halfvec\(3072\)\) halfvec_cosine_ops\);$/); // an index on a plain vector stops at 2,000 numbers
  assert.match(near('<->', 'spot'), /USING gist \(spot\);$/);
  // Only the distance itself, nearest first and with a limit, can come from such an index.
  assert.equal(search('pg', 'SELECT id FROM posts ORDER BY 1 - (embedding <=> $1) DESC LIMIT 5'), '');
  assert.equal(search('pg', 'SELECT id FROM posts ORDER BY embedding <=> $1 DESC LIMIT 5'), '');
});

test('suggests an index on what a query compares', () => {
  const index = (where, driver = 'pg') => search(driver, `SELECT id FROM posts WHERE ${where} LIMIT 20`).match(/posts (\(.*\));$/)?.[1];
  assert.equal(index("data->>'kind' = $1"), "((data->>'kind'))");
  assert.equal(index('lower("authorName") = $1'), '(lower("authorName"))');
  assert.equal(index('lower(title) = ?', 'mysql2'), '((lower(title)))'); // MySQL wants brackets around every expression
  assert.equal(index('"authorName" = $1'), '("authorName")');
  // A day is easier to find as a range on the plain column. A month in any year is not.
  assert.deepEqual([index('date(day) = $1'), index("date_trunc('month', day) = $1"), index('extract(month FROM day) = $1')], ['(day)', '(day)', undefined]);
  const [fix] = findFixes(query('SELECT * FROM posts WHERE date(created_at) = $1 LIMIT 20'));
  assert.match(fix.notes.join(' '), /compare created_at with a start and an end/);
  // The answer of these can change, so no index can hold it.
  assert.deepEqual([index("concat(title, body) = $1"), index("day AT TIME ZONE $1 = now()")], [undefined, undefined]);
  assert.match(index('day BETWEEN $1 AND $2'), /^\(day\)$/);
});

test('one index covers both orders of two exact columns, and an OR takes one for each side', () => {
  const both = (a, b) => `const { rows } = await pool.query('SELECT * FROM posts WHERE ${a} = $1 AND ${b} = $2 LIMIT 5', [req.query.a, req.query.b]);`;
  assert.equal(codes(route(`{ ${both('title', 'author_id')} } { ${both('author_id', 'title')} } res.end();`)).length, 1);
  const [either] = findFixes(query('SELECT * FROM posts WHERE title = $1 OR author_id = $1 LIMIT 20'));
  assert.deepEqual([either.title, either.code.split('\n').length], ['Add indexes on posts (title) and (author_id)', 2]);
});

test('suggests an index for the few admins, but not for a flag that splits a table in two', () => {
  const USERS = 'CREATE TABLE users (id serial PRIMARY KEY, role text CHECK (role IN (\'admin\', \'member\')), is_admin boolean);', ask = (where) => codes(query(`SELECT id FROM users WHERE ${where} LIMIT 5000`, USERS));
  assert.deepEqual([ask("role = 'admin'").length, ask('is_admin = true').length], [1, 1]);
  assert.deepEqual([ask("role = 'member'"), ask('is_admin = false'), ask('role = $1')], [[], [], []]);
});

test('writes indexes for MongoDB that MongoDB understands', () => {
  const ask = (body, more = '') => codes(build({ 'models.js': `const { Schema, model } = require('mongoose');\nconst team = new Schema({ name: String, place: Object, members: [{ user: Schema.Types.ObjectId }] });\n${more}\nmodule.exports = { Team: model('Team', team) };`,
    'app.js': `const express = require('express');\nconst { Team } = require('./models');\nconst app = express();\napp.get('/x', async (req, res) => { res.json(await Team.find(${body}).limit(9)); });` }));
  assert.deepEqual(ask("{ 'members.user': req.user.id }"), ["schema.index({ 'members.user': 1 })"]);
  assert.deepEqual(ask('{ name: { $regex: req.query.q } }'), ["schema.index({ name: 'text' })"]);
  assert.deepEqual(ask('{ place: { $geoWithin: req.body } }'), ["schema.index({ place: '2dsphere' })"]);
  // These are there already, and only help the searches they are made for.
  assert.deepEqual(ask('{ place: { $geoWithin: req.body } }', "team.index({ place: '2dsphere' });"), []);
  assert.deepEqual(ask('{ name: req.query.q }', "team.index({ name: 'text' });"), ['schema.index({ name: 1 })']);
  const driver = build({ 'package.json': '{ "dependencies": { "mongodb": "6" } }', 'app.js': "import express from 'express';\nimport { MongoClient } from 'mongodb';\nconst db = new MongoClient('x').db();\nexpress().get('/x', async (req, res) => { res.json(await db.collection('teams').find({ 'members.user': req.query.id }).limit(9).toArray()); });" });
  assert.deepEqual(codes(driver), ["db.collection('teams').createIndex({ 'members.user': 1 })"]);
});

test('reads a partial index in place of suggesting one', () => {
  const PART = "CREATE UNIQUE INDEX a ON posts (title) WHERE state = 'live';", ask = (state) => query(`SELECT * FROM posts WHERE title = $1 AND state = '${state}' LIMIT 1`, `${SQL}\n${PART}`);
  assert.deepEqual([codes(ask('live')), codes(ask('draft')).length], [[], 1]);
  const model = ask('draft'), estimate = createEstimator(model), [only] = model.routes, { steps } = estimate(only, M);
  assert.match(explainStep(only.steps[0], steps.get(only.steps[0].id), contextOf(only, estimate))[0].text, /^The index on \(`title`\) only covers some rows/);
});

test('suggests limits, one query instead of many, and pages without skipping', () => {
  assert.deepEqual(codes(query('SELECT * FROM users')), ['LIMIT 50']);
  // One row needs no limit, and neither does a list that already has one.
  assert.deepEqual([codes(query('SELECT * FROM users WHERE id = $1')), codes(query('SELECT * FROM users LIMIT 100'))], [[], []]);
  const loop = route("const { rows } = await pool.query('SELECT * FROM posts ORDER BY id LIMIT 40'); for (const post of rows) post.author = (await pool.query('SELECT * FROM users WHERE id = $1', [post.author_id])).rows[0]; res.json(rows);");
  const [batch] = findFixes(loop);
  assert.deepEqual([batch.kind, batch.code, batch.routes[0].queries], ['batch', 'WHERE id = ANY($1)', [41, 2]]);
  const pages = route("const { rows } = await pool.query('SELECT * FROM posts ORDER BY id DESC LIMIT 30 OFFSET $1', [req.query.page * 30]); res.json(rows);");
  assert.deepEqual(codes(pages), ['WHERE id < $1 ORDER BY id DESC LIMIT 30']);
});

test('every suggestion makes at least one route much lighter', () => {
  const model = buildGrowthModel(GROWTH_SAMPLE.files), fixes = findFixes(model);
  assert.ok(fixes.length > 5);
  assert.equal(fixes.filter((fix) => fix.needs).length, 1); // an index for a sorted list that first needs a limit
  for (const fix of fixes) {
    const first = fixes.filter((other) => other.id === fix.needs), before = createEstimator(model, { fixes: first }), after = createEstimator(model, { fixes: [...first, fix] });
    for (const { id, read } of fix.routes) {
      const found = model.routes.find((item) => item.id === id), [old, now] = [before(found, M), after(found, M)];
      assert.deepEqual([Math.round(old.read), Math.round(now.read)], read.map(Math.round));
      assert.ok(now.read < old.read || now.queries < old.queries || now.returned < old.returned, `${fix.id} ${found.path}`);
    }
  }
  // The fix that makes routes lightest comes first, and one that needs another follows it.
  const place = fixes.findIndex((fix) => fix.needs);
  assert.deepEqual([fixes[place - 1].id, fixes[0].title], [fixes[place].needs, 'Limit how many rows of customers come back']);
  // All of them together leave no route heavy.
  const all = createEstimator(model, { fixes });
  assert.deepEqual(model.routes.filter((item) => all(item, M).level === 2).map((item) => item.path), []);
});

test('the example shop shows good and bad habits', () => {
  const model = buildGrowthModel(GROWTH_SAMPLE.files), estimate = createEstimator(model);
  const levels = (rows) => Object.fromEntries(model.routes.map((item) => [`${item.method} ${item.path}`, estimate(item, rows).level]));
  assert.deepEqual(Object.values(levels(MIN_ROWS)).filter((level) => level === 2), [], 'every route is fine with a hundred rows');
  assert.deepEqual(levels(M), { 'GET /api/products': 0, 'GET /api/products/search': 2, 'GET /api/products/:id': 2, 'GET /api/orders': 2, 'POST /api/orders': 0, 'GET /api/admin/customers': 2, 'GET /api/admin/orders': 1, 'DELETE /api/admin/customers/:id': 2 });
  assert.deepEqual(model.unread, []);
});

test('explains each query in plain words', () => {
  const model = buildGrowthModel(GROWTH_SAMPLE.files), estimate = createEstimator(model);
  const explain = (name) => {
    const found = named(model, name), { steps } = estimate(found, M), titles = stepTitles(found, estimate), context = contextOf(found, estimate);
    return found.steps.map((step) => [titles.get(step.id), ...explainStep(step, steps.get(step.id), context).map((reason) => reason.text)]);
  };
  assert.deepEqual(explain('GET /api/orders'), [
    ['Find one of `sessions` by `token`', 'Finds `sessions` by a unique key.'],
    ['List `orders` by `customer_id`, newest first, up to 20', 'No index on `customer_id`, so every row of `orders` is read to find 10,000 matches.'],
    ['List `order_items` by `order_id`', 'No index on `order_id`, so every row of `order_items` is read each time to find 500 matches.', 'No limit, so all matches come back.', 'Runs 20 times, once for each row of `orders` loaded before (loop on line 13).'],
  ]);
  assert.match(explain('DELETE /api/admin/customers/:id')[0].join(' '), /looks for rows of `orders` that point at it/);
  assert.deepEqual([fullNumber(1234.4), fullNumber(21_000_001), fullNumber(1.2e10), shortNumber(10_000)], ['1,234', '21,000,001', '12 billion', '10K']);
});

test('writes a report that keeps file contents out', () => {
  const model = buildGrowthModel(GROWTH_SAMPLE.files), report = fixReport(GROWTH_SAMPLE.name, model, findFixes(model), createEstimator(model));
  assert.match(report, /^# Growth Lab: Corner Shop\n/);
  assert.match(report, /5 of 8 routes get heavy\./);
  assert.match(report, /\d\. \*\*Add an index on orders \(customer_id, created_at\)\*\* \(helps 2 routes\)/);
  assert.doesNotMatch(report, /process\.env|req\.cookies|undefined|NaN/);
});

test('says when a table is not described by the project', () => {
  const model = query('SELECT * FROM invoices WHERE customer_id = $1'), [index, limit] = findFixes(model).sort((a, b) => a.kind.localeCompare(b.kind));
  assert.deepEqual([index.blind, index.code, limit.code], [true, 'CREATE INDEX invoices_customer_id_idx ON invoices (customer_id);', 'LIMIT 50']);
  assert.match(index.notes.join(), /may already be there/);
});
