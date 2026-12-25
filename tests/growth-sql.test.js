import assert from 'node:assert/strict';
import test from 'node:test';
import { createEstimator, levelOf } from '../src/core/growth/estimate.js';
import { buildGrowthModel } from '../src/core/growth/model.js';
import { contextOf, explainStep, stepTitles } from '../src/core/growth/words.js';

// Every statement runs in one Express route. What does Growth Lab make of it, and does SQLite read the same tables in full?

const SCHEMA = `CREATE TABLE teams (id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, active BOOLEAN, role TEXT CHECK (role IN ('admin', 'member')), team_id INTEGER REFERENCES teams(id), created_at TEXT);
CREATE TABLE posts (id INTEGER PRIMARY KEY, author_id INTEGER REFERENCES users(id), title TEXT, views INTEGER, created_at TEXT);
CREATE INDEX posts_author_idx ON posts (author_id, created_at);
CREATE TABLE comments (id INTEGER PRIMARY KEY, post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE, body TEXT);`;
const M = 1_000_000;

const run = (body, schema = SCHEMA, options = {}) => {
  const model = buildGrowthModel([{ path: 'schema.sql', content: schema }, { path: 'app.js', content: `import express from 'express';\nimport { pool } from './db.js';\nconst app = express();\napp.get('/x', async (req, res) => { ${body} });` }]);
  const estimate = createEstimator(model, options), [route] = model.routes, total = estimate(route, M);
  return { model, route, estimate, total, titles: [...stepTitles(route, estimate).values()], parts: [...total.steps.values()].flatMap((step) => step.parts) };
};
/** What makes the first query of a route slow, or why it is fine. */
const explain = ({ route, estimate, total }) => explainStep(route.steps[0], total.steps.get(route.steps[0].id), contextOf(route, estimate)).map((reason) => reason.text);
const query = (sql, options) => run(`const { rows } = await pool.query(${JSON.stringify(sql)}, [req.query.a, req.query.b]); res.json(rows);`, SCHEMA, options);

// Statement, what it does in words, rows read and rows sent back when every table holds a million rows.
const STATEMENTS = [
  ['SELECT * FROM users', 'List `users`', M, M],
  ['SELECT * FROM users LIMIT 20', 'List `users`, up to 20', 20, 20],
  ['SELECT * FROM users ORDER BY created_at LIMIT 20', 'List `users`, oldest first, up to 20', M, 20],
  ['SELECT * FROM users WHERE id = ?', 'Find one of `users` by `id`', 1, 1],
  ['SELECT * FROM users WHERE email = ?', 'Find one of `users` by `email`', 1, 1],
  ['SELECT * FROM users WHERE name = ?', 'List `users` by `name`', M, 10_000],
  ['SELECT * FROM users WHERE name = ? LIMIT 1', 'Find one of `users` by `name`', M, 1],
  ['SELECT * FROM users WHERE lower(email) = ?', 'Find one of `users` by `lower(email)`', M, 1],
  ["SELECT * FROM users WHERE name LIKE '%' || ? || '%'", 'List `users` by `name`', M, 10_000],
  ["SELECT * FROM users WHERE role = 'member'", 'List `users` by `role`', M, M / 2],
  ["SELECT * FROM users WHERE role = 'admin'", 'List `users` by `role`', M, 10], // a project has few admins, however many users
  ['SELECT * FROM users WHERE id IN (1, 2, 3)', 'List `users` by `id`', 3, 3],
  ['SELECT * FROM users WHERE id = ? OR email = ?', 'List `users` by `id` or `email`', 2, 2],
  ['SELECT * FROM users WHERE id = ? OR name = ?', 'List `users` by `id` or `name`', M, 10_001],
  ['SELECT * FROM posts WHERE author_id = ?', 'List `posts` by `author_id`', 10_000, 10_000],
  ['SELECT * FROM posts WHERE author_id = ? ORDER BY created_at DESC LIMIT 20', 'List `posts` by `author_id`, newest first, up to 20', 20, 20],
  ['SELECT * FROM posts WHERE author_id = ? ORDER BY views DESC LIMIT 20', 'List `posts` by `author_id`, sorted by `views`, up to 20', 10_000, 20],
  ['SELECT * FROM posts WHERE created_at > ?', 'List `posts` by `created_at`', M, 333_333],
  ['SELECT count(*) FROM posts WHERE author_id = ?', 'Count `posts` by `author_id`', 10_000, 1],
  ['SELECT DISTINCT title FROM posts', 'List each different `title` in `posts`', M, 100], // one value fits one row in a hundred
  ['SELECT * FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = ?', 'List `posts` with `users` by `id`', 2, 1],
  ['SELECT * FROM posts p JOIN comments c ON c.post_id = p.id WHERE p.id = ?', 'List `posts` with `comments` by `id`', M + 1, 10_000],
  ['SELECT * FROM users u LEFT JOIN posts p ON p.author_id = u.id WHERE u.id = ?', 'List `users` with `posts` by `id`', 10_001, 10_000],
  ['SELECT * FROM users WHERE id IN (SELECT author_id FROM posts WHERE id = ?)', 'Find one of `users` by `id`', 2, 1],
  ['SELECT * FROM users ORDER BY random() LIMIT 1', 'Find one of `users`, in random order', M, 1],
  ['UPDATE users SET name = ? WHERE id = ?', 'Update `users` by `id`', 1, 0],
  ['UPDATE users SET active = 0', 'Update `users`, every row', M, 0],
  ['DELETE FROM comments WHERE id = ?', 'Delete from `comments` by `id`', 1, 0],
  ['DELETE FROM posts WHERE id = ?', 'Delete from `posts` by `id`', M + 1, 0],
  ['INSERT INTO users (email) VALUES (?)', 'Add to `users`', 0, 0],
];

test('counts the rows of SQL statements', () => {
  for (const [sql, title, read, returned] of STATEMENTS) {
    const { total, titles } = query(sql);
    assert.deepEqual([titles.join(), Math.round(total.read), Math.round(total.returned)], [title, read, returned], sql);
  }
});

test('reads whole tables exactly where SQLite does', async (t) => {
  const sqlite = await import('node:sqlite').catch(() => null);
  if (!sqlite) return t.skip('This version of Node has no SQLite.');
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec(SCHEMA);
  for (const [sql] of STATEMENTS) {
    const names = new Map([...sql.matchAll(/\b(?:from|join|update)\s+(\w+)(?:\s+(?!where|limit|order|on|set|join|left)(\w+))?/gi)].map(([, table, alias]) => [alias || table, table]));
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((row) => row.detail);
    const scans = [...new Set(plan.filter((line) => line.startsWith('SCAN')).map((line) => names.get(line.split(' ')[1]) || line.split(' ')[1]))].sort();
    assert.deepEqual([...new Set(query(sql).parts.filter((part) => part.how === 'scan').map((part) => part.table))].sort(), scans, `${sql}\n${plan.join('\n')}`);
  }
});

test('reads an index in order when that ends early', () => {
  const read = (sql, options) => Math.round(query(sql, options).total.read);
  assert.equal(read('SELECT * FROM users ORDER BY id DESC LIMIT 20'), 20);
  assert.equal(read('SELECT * FROM users ORDER BY id LIMIT 20 OFFSET 400'), 420); // skipped rows are read too
  assert.equal(read('SELECT * FROM users WHERE active = 1 LIMIT 10'), 20); // every second row fits
  assert.equal(read('SELECT max(id) FROM posts'), 1);
  assert.equal(read('SELECT max(views) FROM posts'), M);
  assert.equal(read('SELECT * FROM posts p JOIN users u ON u.id = p.author_id ORDER BY p.id DESC LIMIT 10'), 20);
  assert.equal(read('SELECT id, (SELECT count(*) FROM posts p WHERE p.author_id = u.id) FROM users u LIMIT 10'), 10_010); // ten counts
  assert.equal(read('SELECT id, (SELECT count(*) FROM posts) FROM users LIMIT 10'), M + 10); // the same count once
  assert.equal(read('WITH recent AS (SELECT * FROM posts ORDER BY id DESC LIMIT 5) SELECT * FROM recent r JOIN users u ON u.id = r.author_id'), 10);
  assert.equal(read('SELECT id FROM users UNION ALL SELECT id FROM posts'), 2 * M);
  // A table that is smaller than the limit is read whole. That is not for lack of an index.
  const { route, estimate } = query('SELECT * FROM users ORDER BY id LIMIT 100 OFFSET 5000'), [{ parts: [part] }] = estimate(route, 1500).steps.values();
  assert.deepEqual([part.how, part.early, part.read], ['index', true, 1500]);
});

test('takes what-if settings into account', () => {
  const sql = 'SELECT * FROM posts WHERE author_id = ?', read = (options, statement = sql) => Math.round(query(statement, options).total.read);
  assert.deepEqual([0.001, 0.01, 0.1].map((share) => read({ share })), [1000, 10_000, 100_000]);
  assert.equal(read({ small: ['users'] }, 'SELECT * FROM users'), 100);
  assert.equal(read({ fixes: [{ kind: 'index', table: 'users', columns: ['name'] }] }, 'SELECT * FROM users WHERE name = ?'), 10_000);
  assert.equal(read({ fixes: [{ kind: 'limit', at: 'app.js:4' }] }, 'SELECT * FROM users'), 50);
  // Indexes of a table that the project does not describe are assumed to exist, until someone says otherwise.
  const unseen = query('SELECT * FROM invoices WHERE customer_id = ?').total;
  assert.deepEqual([unseen.read, unseen.maybe], [10_000, M]);
  assert.equal(read({ unseen: 'missing' }, 'SELECT * FROM invoices WHERE customer_id = ?'), M);
});

test('multiplies queries inside loops', () => {
  const { total, titles } = run(`const { rows } = await pool.query('SELECT * FROM posts WHERE author_id = $1 LIMIT 50', [req.user.id]);
    for (const post of rows) post.comments = (await pool.query('SELECT * FROM comments WHERE post_id = $1', [post.id])).rows;
    res.json(rows);`);
  assert.deepEqual(titles, ['List `posts` by `author_id`, up to 50', 'List `comments` by `post_id`']);
  assert.deepEqual([total.queries, total.read, total.level], [51, 50 * M + 50, 2]);
});

test('counts the heavier side of an if once', () => {
  const { total } = run("const { rows } = req.query.id ? await pool.query('SELECT * FROM users WHERE id = $1', [req.query.id]) : await pool.query('SELECT * FROM users'); res.json(rows);");
  assert.equal(total.read, M);
  assert.deepEqual([...total.steps.values()].map((step) => step.skipped), ['choice', false]);
});

test('does not count what only runs after a failure', () => {
  const LOAD = "await pool.query('SELECT * FROM users WHERE id = $1', [req.query.id]);", LOG = "await pool.query('SELECT * FROM posts');";
  for (const body of [`try { ${LOAD} } catch (error) { ${LOG} }`, `try { ${LOAD} } catch { ${LOG} } finally { res.end(); }`, `${LOAD.slice(0, -1)}.catch(async () => { ${LOG} });`]) {
    const { total } = run(body);
    assert.deepEqual([total.read, total.queries, [...total.steps.values()].map((step) => step.skipped)], [1, 1, [false, 'failure']], body);
  }
});

test('counts a retry once, and work that repeats until it is done', () => {
  const ONE = "await pool.query('SELECT * FROM users WHERE id = $1', [1])";
  assert.equal(run(`for (let attempt = 0; attempt < 5; attempt++) { try { const { rows } = ${ONE}; return res.json(rows); } catch (error) { if (attempt === 4) throw error; } }`).total.queries, 1);
  // Nobody can tell how many rounds this takes, so one is counted and the page says so.
  const rounds = run("let found; do { found = await pool.query('DELETE FROM posts WHERE id IN (SELECT id FROM posts LIMIT 500) RETURNING id'); } while (found.rowCount > 0); res.end();");
  assert.equal(rounds.total.queries, 1);
  assert.match(explain(rounds).join(' '), /Repeats until it is done \(loop on line \d+\)\. One round is counted/);
});

test('groups by days, categories and rows', () => {
  const groups = (sql) => Math.round(query(sql).total.returned);
  assert.equal(groups("SELECT date_trunc('day', created_at) AS day, count(*) FROM posts GROUP BY day"), 730); // two years of days
  assert.equal(groups("SELECT date_trunc('month', created_at), count(*) FROM posts GROUP BY 1"), 24);
  assert.equal(groups('SELECT role, count(*) FROM users GROUP BY role'), 2);
  assert.equal(groups('SELECT DISTINCT role FROM users'), 2);
  assert.equal(groups('SELECT author_id, count(*) FROM posts GROUP BY author_id'), M);
});

test('keeps the limit behind SQL that it does not know', () => {
  for (const sql of ['SELECT id FROM posts ORDER BY created_at IS NULL, created_at LIMIT 5', 'SELECT id FROM posts ORDER BY views = $1 DESC, id LIMIT 5', "SELECT id FROM posts WHERE title GLOB 'a*' LIMIT 5", 'SELECT id FROM posts WHERE created_at ISNULL LIMIT 5', 'SELECT id FROM posts WHERE created_at NOTNULL LIMIT 5',
    'SELECT id FROM posts WHERE (created_at, created_at) OVERLAPS ($1, $2) LIMIT 5', 'SELECT id FROM posts WHERE title SIMILAR TO $1 LIMIT 5', 'SELECT id FROM posts WHERE views & 4 = 4 LIMIT 5', "SELECT id FROM posts WHERE created_at AT TIME ZONE 'UTC' > $1 LIMIT 5", 'SELECT id FROM posts WHERE views = $1 FOR UPDATE SKIP LOCKED LIMIT 5',
    'SELECT id FROM posts INDEXED BY a WHERE views = 1 LIMIT 5', 'SELECT id FROM posts USE INDEX (a) WHERE views = 1 LIMIT 5', 'SELECT id FROM posts WITH (NOLOCK) WHERE views = 1 ORDER BY id OFFSET 0 ROWS FETCH NEXT 5 ROWS ONLY', 'SELECT TOP 5 id FROM posts WHERE views = 1', 'SELECT id, rank() OVER w FROM posts WINDOW w AS (PARTITION BY views) LIMIT 5',
    'SELECT id FROM posts ORDER BY embedding <-> $1::vector LIMIT 5', 'SELECT id, embedding <=> $1 AS distance FROM posts ORDER BY distance LIMIT 5', 'SELECT id FROM posts ORDER BY -views LIMIT 5', 'SELECT id FROM posts ORDER BY CASE WHEN views > 1 THEN 0 ELSE 1 END LIMIT 5', 'SELECT id FROM posts LIMIT LEAST($1, 5)']) {
    const { total, titles } = query(sql);
    assert.equal(total.returned, 5, sql);
    assert.match(titles.join(), /^List `posts`.*up to 5$/, sql);
  }
});

test('tells a calculated order from a column', () => {
  const order = (sql) => query(sql).titles[0].split(', ').slice(1, -1).join(', ');
  assert.equal(order('SELECT id FROM posts ORDER BY views * $1 DESC LIMIT 5'), 'sorted by a calculated value');
  assert.equal(order('SELECT id, similarity(title, $1) AS score FROM posts ORDER BY score DESC LIMIT 5'), 'sorted by a calculated value');
  assert.equal(order('SELECT id FROM posts ORDER BY lower(title) LIMIT 5'), 'sorted by `lower(title)`'); // an index can hold this one
  assert.equal(order('SELECT id, embedding <=> $1 AS distance FROM posts ORDER BY distance LIMIT 5'), 'the closest `embedding` first');
  assert.equal(order('SELECT id FROM posts ORDER BY random() LIMIT 5'), 'in random order');
  assert.equal(order('SELECT id, views AS seen FROM posts ORDER BY seen LIMIT 5'), 'sorted by `views`');
  const [reason] = explain(query('SELECT id FROM posts ORDER BY views * $1 LIMIT 5'));
  assert.match(reason, /^Sorts by a calculated value, so every row of `posts` is read/);
});

test('uses an index only where the database would', () => {
  const read = (sql, index) => Math.round(run(`res.json((await pool.query(${JSON.stringify(sql)}, [req.query.a])).rows);`, `${SCHEMA}\n${index}`).total.read);
  // An index on part of a table helps queries that ask for that part.
  const ACTIVE = 'CREATE INDEX a ON users (name) WHERE active = true;';
  for (const wanted of ['active = true', 'active', 'active IS TRUE', 'NOT active = false']) assert.equal(read(`SELECT * FROM users WHERE name = $1 AND ${wanted}`, ACTIVE), 10_000, wanted);
  for (const other of ['team_id IS NOT NULL', 'active = false', 'NOT active', 'active = $1']) assert.equal(read(`SELECT * FROM users WHERE name = $1 AND ${other}`, ACTIVE), M, other);
  const OPEN = "CREATE INDEX a ON users (name) WHERE role <> 'member';";
  assert.deepEqual(["role = 'guest'", "role <> 'member'", "role IN ('guest', 'admin')", "role = 'member'", "role IN ('guest', 'member')", 'role = $1'].map((part) => read(`SELECT * FROM users WHERE name = $1 AND ${part}`, OPEN) < M), [true, true, true, false, false, false]);
  // One on `lower(name)` does not help `name`, and one on a piece of JSON does not help another piece.
  assert.equal(read('SELECT * FROM users WHERE lower(name) = $1', 'CREATE INDEX a ON users USING btree (lower((name)::text));'), 10_000);
  assert.equal(read('SELECT * FROM users WHERE name = $1', 'CREATE INDEX a ON users (lower(name));'), M);
  const JSON_KEY = "CREATE INDEX a ON users ((name->>'kind'));";
  assert.deepEqual([read("SELECT * FROM users WHERE name->>'kind' = $1", JSON_KEY), read("SELECT * FROM users WHERE name->>'size' = $1", JSON_KEY)], [10_000, M]);
  // An index of words does not help LIKE, and `= ANY(list)` skips a search index that `@>` uses.
  const WORDS = 'CREATE FULLTEXT INDEX a ON posts (title);', LIST = 'CREATE INDEX a ON posts USING gin (title);';
  assert.deepEqual([read("SELECT * FROM posts WHERE MATCH (title) AGAINST ('a')", WORDS), read("SELECT * FROM posts WHERE title LIKE '%a%'", WORDS)], [10_000, M]);
  assert.deepEqual([read('SELECT * FROM posts WHERE title @> ARRAY[$1]', LIST), read('SELECT * FROM posts WHERE $1 = ANY(title)', LIST)], [10_000, M]);
  // The closest rows come first in an index made for that.
  assert.equal(read('SELECT id FROM posts ORDER BY embedding <=> $1 LIMIT 5', 'CREATE INDEX a ON posts USING hnsw (embedding vector_cosine_ops);'), 5);
  assert.equal(read('SELECT id FROM posts ORDER BY embedding <=> $1 LIMIT 5', ''), M);
});

test('understands limits that visitors choose', () => {
  const list = (limit) => run(`const limit = ${limit}; const { rows } = await pool.query('SELECT * FROM users LIMIT $1', [limit]); res.json(rows);`).total.returned;
  assert.equal(list('Math.min(Number(req.query.limit) || 20, 100)'), 100);
  assert.equal(list('Number(req.query.limit) || 20'), 20);
  assert.equal(list('req.query.limit'), 100); // nothing says how many, so 100 is assumed
});

test('finds the values that come with some SQL', () => {
  const LIST = 'SELECT * FROM users ORDER BY id LIMIT';
  for (const body of [
    `const rows = db.prepare('${LIST} ?').all(20);`, // better-sqlite3
    `const rows = db.prepare('${LIST} @most').all({ most: 20 });`,
    `const { results: rows } = await env.DB.prepare('${LIST} ?1').bind(20).all();`, // D1
    `const [rows] = await pool.execute('${LIST} :most', { most: 20 });`, // mysql2
    `const [rows] = await pool.execute('${LIST} ?', [String(20)]);`,
    `const rows = await db.any('${LIST} $<most>', { most: 20 });`, // pg-promise
    `const rows = await db.any('${LIST} $/most/', { most: 20 });`,
    `const rows = await db.any('${LIST} $1', 20);`,
    `const rows = await sequelize.query('${LIST} $most', { bind: { most: 20 } });`,
    `const rows = await sql('${LIST} $1', [20]);`, // Neon
    // After a list of unknown length, the values are counted from the end.
    'const { where, values } = filters(req.query); const { rows } = await pool.query(`SELECT * FROM users WHERE ${where} ORDER BY id LIMIT ? OFFSET ?`, [...values, 20, 40]);',
    'const parts = [], values = []; for (const key of Object.keys(req.query)) { parts.push(`${key} = ?`); values.push(req.query[key]); } values.push(20); const { rows } = await pool.query(`SELECT * FROM users WHERE ${parts.join(\' AND \')} LIMIT ?`, values);',
    // A value that is only sometimes there belongs to a piece of SQL that is left out as well.
    "const parts = [], values = []; if (req.query.name) { parts.push('name = ?'); values.push(req.query.name); } values.push(20); const { rows } = await pool.query(`SELECT * FROM users ${parts.length ? 'WHERE ' + parts.join(' AND ') : ''} ORDER BY id LIMIT ?`, values);",
  ]) assert.deepEqual(run(`${body} res.json(rows);`).route.steps[0].query.limit, { n: 20, asked: false }, body);
  assert.equal(query("SELECT * FROM users WHERE id = $1::int AND name <> $tag$ LIMIT $2 $tag$").total.returned, 1);
});

test('blames the visitor only for limits that come with the request', () => {
  const reason = (limit) => { const { route, estimate, total } = run(`const [rows] = await pool.query('SELECT * FROM users LIMIT ?', [${limit}]); res.json(rows);`), [step] = route.steps; return explainStep(step, total.steps.get(step.id), contextOf(route, estimate))[0]; };
  assert.deepEqual(reason('req.query.limit'), { tone: 'warn', text: 'The visitor picks the limit, and nothing stops a very large one. 100 is assumed.' });
  assert.deepEqual(reason('settings.pageSize'), { tone: 'info', text: 'The size of its limit could not be read from the code. 100 is assumed.' });
});

test('reads SQL that is put together from pieces', () => {
  const list = (body) => { const { total, titles } = run(`${body} res.json(rows);`), [step] = total.steps.values(); return [titles.join(), Math.round(total.read), step.unsure]; };
  // Conditions that are only sometimes there are not counted on.
  assert.deepEqual(list("const parts = [], values = []; if (req.query.name) { values.push(req.query.name); parts.push(`name = $${values.length}`); } const where = parts.length ? `WHERE ${parts.join(' AND ')}` : ''; const { rows } = await pool.query(`SELECT * FROM users ${where} ORDER BY id LIMIT 50`, values);"),
    ['List `users`, sorted by `id`, up to 50', 50, false]);
  assert.deepEqual(list("let sql = 'SELECT * FROM users WHERE 1=1'; if (req.query.team) sql += ' AND team_id = $1'; sql += ' LIMIT 20'; const { rows } = await pool.query(sql, [req.query.team]);"), ['List `users`, up to 20', 20, false]);
  assert.deepEqual(list('const { rows } = await pool.query(`SELECT * FROM users ORDER BY ${req.query.sort} ${req.query.way} LIMIT 20`);'), ['List `users`, sorted by a column that is chosen elsewhere, up to 20', M, false]);
  // With a filter that cannot be read, nothing is claimed, unless another filter already narrows things down.
  assert.deepEqual(list('const { rows } = await pool.query(`SELECT * FROM users WHERE ${buildFilter(req.query)}`);'), ['List `users`', 0, true]);
  assert.deepEqual(list('const { rows } = await pool.query(`SELECT * FROM users ${buildFilter(req.query)} LIMIT 5`);'), ['List `users`, up to 5', 5, true]);
  assert.deepEqual(list('const { rows } = await pool.query(`SELECT * FROM posts WHERE author_id = $1 ${more(req.query)}`, [req.user.id]);'), ['List `posts` by `author_id`', 10_000, false]);
});

test('rates routes and spreads the points of a curve evenly', () => {
  assert.deepEqual([levelOf({ read: 900, queries: 3, returned: 20 }), levelOf({ read: 5000, queries: 3, returned: 20 }), levelOf({ read: 5, queries: 5000, returned: 20 })], [0, 1, 2]);
});
