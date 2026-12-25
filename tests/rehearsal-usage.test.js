import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readQuery } from '../src/core/impact/targets.js';
import { buildFilm } from '../src/core/rehearsal/film.js';
import { cutFilm } from '../src/core/rehearsal/stage.js';
import { findUsage } from '../src/core/rehearsal/usage.js';
import { findMigrationSets } from '../src/core/rehearsal/migrations.js';
import { buildFixList } from '../src/core/rehearsal/report.js';
import { followScreens, judgeFrame, markCuts, nameHistory, namesToFind, nameStatus, oldNames, turnsAt, usedBy, usersOf } from '../src/core/rehearsal/verdict.js';
import { describeFile, describeTurns, plainText, summarize } from '../src/core/rehearsal/words.js';
import { EXAMPLE_FILES, EXAMPLE_NAME } from '../src/data/rehearsalExample.js';

const CUSTOMERS = 'CREATE TABLE customers (id serial PRIMARY KEY, name text NOT NULL, phone_number text);';
const RENAMED = 'ALTER TABLE customers RENAME COLUMN name TO full_name;';

function rehearse(scripts, app) {
  const film = buildFilm(scripts.map((sql, i) => ({ path: `m/${i + 1}.sql`, title: `Step ${i + 1}`, sql }))), history = nameHistory(film);
  const usage = findUsage(Object.entries(app).map(([path, content]) => ({ path, content })), namesToFind(history));
  const at = (frame = film.frames.length - 1) => judgeFrame(film, history, usage, frame);
  const states = (frame) => Object.fromEntries(at(frame).map((f) => [f.path, f.state]));
  return { film, history, usage, at, states };
}

/** One Express route per query, and one screen per route. */
function sqlApp(queries, screens) {
  return { 'server/app.js': `const { pool } = require('./pool');\nconst app = require('express')();\n${Object.entries(queries).map(([name, sql]) => `app.get('/api/${name}', async (req, res) => res.json((await pool.query(\`${sql}\`)).rows));`).join('\n')}\n`,
    ...Object.fromEntries(Object.entries(screens).map(([name, body]) => [`web/${name}.jsx`, `export default function ${name}() {\n  const rows = useFetch('/api/${name.toLowerCase()}');\n  return rows.map((c) => <p>${body}</p>);\n}\n`])) };
}

describe('queries', () => {
  const read = (sql) => readQuery(sql, new Map([['customers', [{ id: 'customers', name: 'customers', columns: new Map(['id', 'name', 'full_name'].map((name) => [name, { name }])) }]]]))
    .filter((u) => u.column).map((u) => `${u.column.name}${u.confidence === 'high' ? '' : '?'}`);

  it('does not take a new output name, a parameter or quoted text for a column', () => {
    assert.deepEqual(read('SELECT id, full_name AS name FROM customers'), ['id', 'full_name']);
    assert.deepEqual(read('SELECT full_name AS "name" FROM customers ORDER BY name'), ['full_name']);
    assert.deepEqual(read("UPDATE customers SET full_name = :name WHERE id = 'name'"), ['id', 'full_name']);
    assert.deepEqual(read('SELECT upper(name) AS name FROM customers'), ['name']);
    assert.deepEqual(read('SELECT c.name AS name FROM customers c'), ['name']);
    assert.deepEqual(read('SELECT name FROM (SELECT full_name AS name FROM customers) x'), ['name?', 'full_name']);
    assert.deepEqual(read('SELECT CAST(id AS name), name FROM customers'), ['id', 'name']);
  });

  it('reads a table that is joined right after one without an alias', () => {
    const tables = new Map(['orders', 'customers', 'cities'].map((name) => [name, [{ id: name, name, columns: new Map([['id', { name: 'id' }]]) }]]));
    const joined = (sql) => [...new Set(readQuery(sql, tables).map((u) => u.table.id))];
    assert.deepEqual(joined('SELECT orders.id FROM orders JOIN customers ON customers.id = orders.customer JOIN cities c ON c.id = customers.city'), ['orders', 'customers', 'cities']);
    assert.deepEqual(joined('SELECT o.id FROM orders o LEFT JOIN customers AS who ON who.id = o.customer'), ['orders', 'customers']);
  });
});

describe('old names', () => {
  it('knows when a name is here, gone or still to come', () => {
    const { history } = rehearse([CUSTOMERS, RENAMED, 'ALTER TABLE customers DROP COLUMN phone_number;'], {});
    const status = (column) => [0, 1, 2, 3].map((at) => nameStatus(history.columns.get(`public.customers.${column}`), at, at));
    assert.deepEqual(status('name'), ['later', 'here', 'gone', 'gone']);
    assert.deepEqual(status('full_name'), ['later', 'later', 'here', 'here']);
    assert.deepEqual(status('phone_number'), ['later', 'here', 'here', 'gone']);
  });

  it('turns a screen red when its query uses an old column, and tells what the column is called now', () => {
    const { at, states } = rehearse([CUSTOMERS, RENAMED], sqlApp({ old: 'SELECT id, name FROM customers', fine: 'SELECT id, full_name AS name FROM customers' }, { Old: '{c.id}', Fine: '{c.name}' }));
    assert.deepEqual(states(1), { 'server/app.js': 'waiting', 'web/Fine.jsx': 'waiting', 'web/Old.jsx': 'works' });
    assert.deepEqual(states(2), { 'server/app.js': 'broken', 'web/Old.jsx': 'broken', 'web/Fine.jsx': 'works' });
    const { old: [name], since } = at().find((f) => f.path === 'web/Old.jsx');
    assert.deepEqual([name.label, name.now, name.since, since], ['customers.name', { table: 'customers', column: 'full_name' }, 2, 2]);
    assert.deepEqual(name.steps.map((s) => `${s.path}:${s.line} ${s.text}`), ['server/app.js:3 names customers.name in SQL', 'web/Old.jsx:2 calls GET /api/old']);
    assert.deepEqual(oldNames(at()).map((o) => [o.label, o.sure, o.files]), [['customers.name', true, ['server/app.js', 'web/Old.jsx']]]);
  });

  it('points at a column list that several queries share, and only blames the query that breaks', () => {
    const page = (name, path) => `export default function ${name}() { return useFetch('/api/${path}').map((r) => <p>{r.id}</p>); }\n`;
    const app = { 'server/columns.js': "export const TIMES = 'created_at, updated_at';\n", 'web/Orders.jsx': page('Orders', 'orders'), 'web/Refunds.jsx': page('Refunds', 'refunds'),
      'server/app.js': "import { TIMES } from './columns.js';\napp.get('/api/orders', async (q, r) => r.json(await db.query(`SELECT id, ${TIMES} FROM orders`)));\napp.get('/api/refunds', async (q, r) => r.json(await db.query(`SELECT id, ${TIMES} FROM refunds`)));\n" };
    const tables = ['orders', 'refunds'].map((name) => `CREATE TABLE ${name} (id int, created_at date, updated_at date);`).join(' ');
    const renamed = rehearse([tables, 'ALTER TABLE orders RENAME COLUMN created_at TO made_at;'], app);
    assert.deepEqual(renamed.states(), { 'server/app.js': 'broken', 'server/columns.js': 'broken', 'web/Orders.jsx': 'broken', 'web/Refunds.jsx': 'works' });
    const steps = (path) => renamed.at().find((f) => f.path === path).old[0].steps.map((s) => `${s.path}:${s.line} ${s.text}`);
    assert.deepEqual(steps('web/Orders.jsx'), ['server/app.js:2 names orders.created_at in SQL', 'web/Orders.jsx:1 calls GET /api/orders']);
    assert.deepEqual(steps('server/columns.js'), ['server/columns.js:1 names orders.created_at for a query']);
    // The list does not name the table, so it can stay as it is when the table gets another name.
    assert.deepEqual(rehearse([tables, 'ALTER TABLE orders RENAME TO purchases;'], app).states(), { 'server/app.js': 'broken', 'web/Orders.jsx': 'broken', 'web/Refunds.jsx': 'works' });
  });

  it('is only sure about whole rows when the name says enough', () => {
    const app = sqlApp({ list: 'SELECT * FROM customers' }, { List: '{c.name}' });
    app['web/Phone.jsx'] = "export default function Phone() {\n  const rows = useFetch('/api/list');\n  return rows.map((c) => <Row key={c.id} c={c} />);\n}\nfunction Row({ c }) {\n  return <p>{c.phone_number}</p>;\n}\n";
    app['web/Form.jsx'] = "export default function Form() {\n  useFetch('/api/list');\n  return <input name=\"name\" />;\n}\n";
    const { at, states } = rehearse([CUSTOMERS, RENAMED, 'ALTER TABLE customers DROP COLUMN phone_number;'], app);
    assert.deepEqual(states(3), { 'web/Phone.jsx': 'broken', 'web/List.jsx': 'check', 'server/app.js': 'works', 'web/Form.jsx': 'works' });
    assert.equal(at().find((f) => f.path === 'web/Phone.jsx').old[0].now, null);
  });

  it('reads what the schema in the code says', () => {
    const drizzle = (columns, select = '') => ({
      'server/schema.ts': `import { pgTable, text } from 'drizzle-orm/pg-core';\nexport const customers = pgTable('customers', {\n  id: text('id'),\n  ${columns},\n});\n`,
      'server/routes.ts': `import { customers } from './schema';\napp.get('/api/list', async () => db.select(${select}).from(customers));\n`,
      'web/List.tsx': "export default function List() {\n  const rows = useFetch('/api/list');\n  return rows.map((c) => <p>{c.name}</p>);\n}\n",
    });
    const last = (app) => rehearse([CUSTOMERS, RENAMED], app).states();
    // Drizzle asks for every column it lists, so a stale schema breaks each query that reads whole rows.
    assert.deepEqual(last(drizzle("name: text('name')")), { 'server/routes.ts': 'broken', 'server/schema.ts': 'broken', 'web/List.tsx': 'broken' });
    // The code can keep its own name for a renamed column.
    assert.deepEqual(last(drizzle("name: text('full_name')")), { 'server/routes.ts': 'works', 'server/schema.ts': 'works', 'web/List.tsx': 'works' });
    assert.deepEqual(last(drizzle("fullName: text('full_name')", '{ name: customers.fullName }')), { 'server/routes.ts': 'works', 'server/schema.ts': 'works', 'web/List.tsx': 'works' });
    assert.equal(last(drizzle("fullName: text('full_name')"))['web/List.tsx'], 'check');
    const prisma = rehearse([CUSTOMERS, RENAMED, 'DROP TABLE customers;'], {
      'prisma/schema.prisma': 'model Customer {\n  id Int @id\n  name String\n  @@map("customers")\n}\n',
      'server/app.js': "import { PrismaClient } from '@prisma/client';\nconst prisma = new PrismaClient();\napp.get('/api/list', async (q, r) => { r.json(await prisma.customer.findMany()); });\napp.get('/api/total', async (q, r) => { r.json(await prisma.customer.count()); });\n",
      'web/List.jsx': "export default function List() { return useFetch('/api/list').map((c) => <p>{c.id}</p>); }\n",
      'web/Total.jsx': "export default function Total() { return <p>{useFetch('/api/total')}</p>; }\n",
    });
    assert.deepEqual([prisma.states(2)['web/List.jsx'], prisma.states(2)['web/Total.jsx'], prisma.states(3)['web/Total.jsx']], ['broken', 'works', 'broken']);
  });

  it('follows query builders in screens, and the new names they give', () => {
    const screen = (name, chain, body = '{q.name}') => [`web/${name}.jsx`, `import { supabase } from './client';\nexport default function ${name}() {\n  const q = supabase.from('customers')${chain};\n  return <p>${body}</p>;\n}\n`];
    const { states } = rehearse([CUSTOMERS, RENAMED], Object.fromEntries([
      screen('Reads', ".select('id, name')"), screen('Filters', ".select('id').eq('name', 'x')", '{q.id}'), screen('Writes', '.insert({ name: 1 })', ''),
      screen('Renames', ".select('id, name:full_name')"), screen('Label', ".select('id, full_name')", '<input name="name" />'), screen('Everything', ".select('*')"),
    ]));
    assert.deepEqual(states(), { 'web/Filters.jsx': 'broken', 'web/Reads.jsx': 'broken', 'web/Writes.jsx': 'broken', 'web/Everything.jsx': 'check', 'web/Label.jsx': 'works', 'web/Renames.jsx': 'works' });
  });

  it('reports a renamed table once, with the columns that also changed', () => {
    const { at, states } = rehearse([CUSTOMERS, 'ALTER TABLE customers RENAME TO clients; ALTER TABLE clients RENAME COLUMN phone_number TO phone;'], {
      ...sqlApp({ total: 'SELECT count(*) FROM customers', phones: 'SELECT id, phone_number FROM customers' }, { Total: '{c.count}', Phones: '{c.phone_number}' }),
      'jobs/report.py': 'cur.execute("SELECT phone_number FROM customers")\n',
      'db/seed.sql': "-- demo\nINSERT INTO customers (id, name)\nVALUES (1, 'x');\n",
    });
    assert.ok(Object.values(states()).every((state) => state === 'broken'));
    const old = (path) => at().find((f) => f.path === path).old.map((o) => [o.label, o.now?.column || o.now?.table]);
    assert.deepEqual(old('web/Total.jsx'), [['customers', 'clients']]);
    assert.deepEqual(old('web/Phones.jsx'), [['customers', 'clients'], ['customers.phone_number', 'phone']]);
    assert.deepEqual([old('jobs/report.py'), old('db/seed.sql')], [[['customers', 'clients'], ['customers.phone_number', 'phone']], [['customers', 'clients']]]);
  });

  it('forgives a table that is rebuilt inside one migration, or replaced by a view', () => {
    const app = sqlApp({ list: 'SELECT id, name FROM customers' }, { List: '{c.name}' });
    const rebuilt = rehearse([CUSTOMERS, 'CREATE TABLE next (id int, name text); DROP TABLE customers; ALTER TABLE next RENAME TO customers;'], app);
    assert.deepEqual(rebuilt.film.frames.slice(1).map((f) => rebuilt.states(f.index)['web/List.jsx']), ['works', 'works', 'works', 'works']);
    const viewed = rehearse([CUSTOMERS, 'ALTER TABLE customers RENAME TO clients; CREATE VIEW customers AS SELECT id, name FROM clients;'], app);
    assert.equal(viewed.states()['web/List.jsx'], 'works');
  });

  it('says which migration breaks or helps a screen', () => {
    const { film, history, usage } = rehearse([CUSTOMERS, RENAMED, 'ALTER TABLE customers ADD COLUMN plan_name text;'],
      sqlApp({ old: 'SELECT name FROM customers', plan: 'SELECT plan_name FROM customers' }, { Old: '{c.name}', Plan: '{c.plan_name}' }));
    const statesAt = followScreens(film, history, usage);
    const none = { broken: [], check: [], fixed: [], ready: [] };
    assert.deepEqual([0, 1, 2, 3].map((at) => turnsAt(statesAt, Math.max(0, at - 1), at)),
      [none, { ...none, ready: ['web/Old.jsx'] }, { ...none, broken: ['web/Old.jsx'] }, { ...none, ready: ['web/Plan.jsx'] }]);
    for (const { index } of film.frames) assert.deepEqual(Object.fromEntries(statesAt(index)), Object.fromEntries(judgeFrame(film, history, usage, index).filter((f) => f.screen).map((f) => [f.path, f.state])));
  });

  it('leaves tests, example SQL and names it cannot look up alone', () => {
    const { usage } = rehearse(['CREATE TABLE customers (id int, "rate (%" int);'], {
      'tests/a.test.js': "it('x', () => pool.query('SELECT id FROM customers'));\n",
      'src/example.js': "export const EXAMPLE = 'CREATE TABLE customers (id int);';\n",
    });
    assert.deepEqual(usage.tables, {});
  });
});

describe('the example workshop', () => {
  const [{ migrations }] = findMigrationSets(EXAMPLE_FILES), film = buildFilm(migrations), history = nameHistory(film), last = film.frames.length - 1;
  const usage = findUsage(Object.values(EXAMPLE_FILES).filter((f) => !migrations.some((m) => m.path === f.path)), namesToFind(history));
  const at = (frame) => judgeFrame(film, history, usage, frame), file = (name, frame = last) => at(frame).find((f) => f.path.includes(name));
  const uid = (table, column) => { const t = film.frames[last].tables.find((x) => x.name === table); return column ? t.columns.find((c) => c.name === column).uid : t.uid; };

  it('has screens of every kind, and one that breaks for a while', () => {
    assert.deepEqual(at(last).filter((f) => f.screen).map((f) => `${f.path.slice(10, -4)} ${f.state}`),
      ['CustomerList broken', 'DropOff broken', 'InvoiceList broken', 'PriceList check', 'CustomerPage works', 'FrontDesk works', 'JobBoard works', 'Mechanics works']);
    assert.deepEqual(film.frames.filter(({ index }) => file('FrontDesk', index)?.state === 'broken').map((f) => film.scenes[f.scene].name), ['0007_drop_colors']);
    assert.deepEqual(film.frames.flatMap((f) => f.notes), []);
  });

  it('marks the cuts where screens turn, step by step or one migration at a time', () => {
    const statesAt = followScreens(film, history, usage), marks = (by) => markCuts(film, cutFilm(film, by), statesAt);
    const told = (by) => marks(by).flatMap((m, i) => describeTurns(m.turns).filter((t) => t.tone !== 'good' || /again/.test(t.text)).map((t) => `${i} ${t.text}`));
    assert.deepEqual(told('step'), ['10 CustomerList stops working.', '13 PriceList may stop working.', '15 InvoiceList stops working.', '16 FrontDesk stops working.', '17 FrontDesk works again.', '18 DropOff stops working.']);
    assert.deepEqual(told('migration'), ['5 CustomerList stops working.', '6 InvoiceList stops working.', '6 PriceList may stop working.', '7 FrontDesk stops working.', '8 FrontDesk works again.', '9 DropOff stops working.']);
    assert.deepEqual(marks('migration').map((m) => m.broken + m.check), [0, 0, 0, 0, 0, 1, 3, 4, 3, 4]);
    assert.deepEqual(describeTurns({ broken: ['a/A.jsx', 'a/B.jsx', 'a/C.jsx', 'a/D.jsx', 'a/E.jsx'], check: [], fixed: [], ready: [] }), [{ tone: 'stop', text: 'A, B, C and 2 more stop working.' }]);
  });

  it('says what each file asks for', () => {
    const say = (name, frame) => plainText(describeFile(file(name, frame)));
    assert.equal(say('CustomerList'), 'Asks for customers.name, now full_name');
    assert.equal(say('DropOff'), 'Asks for repairs, now jobs');
    assert.equal(say('PriceList'), 'May ask for parts.price, which is gone');
    assert.equal(say('routes/customers'), 'Asks for customers.name and invoices.amount_due');
    assert.equal(say('CustomerPage'), 'Reads customers');
    assert.equal(say('CustomerPage', 1), 'Needs customers.email and customers.full_name, which come later');
    assert.equal(summarize(at(last), false), 'After the last migration, 3 of 8 screens use names that are gone.');
    assert.equal(summarize([], false), 'No screen in this project reads these tables.');
    assert.equal(summarize([{ screen: true, state: 'works' }], true), 'With your change, the only screen still works.');
  });

  it('finds who uses a column, and what a screen uses', () => {
    const users = (id, frame = last) => usersOf(film, history, usage, id, frame).map((u) => `${u.path.split('/').at(-1)} ${u.label} ${u.state}`);
    // Screens come first, then the other files, each with the broken ones on top.
    assert.deepEqual(users(uid('customers', 'full_name')), ['CustomerList.jsx customers.name broken', 'CustomerPage.jsx customers.full_name works', 'customers.js customers.name broken']);
    assert.deepEqual(users(uid('customers', 'full_name'), 1), ['CustomerPage.jsx customers.full_name waiting', 'CustomerList.jsx customers.name works', 'customers.js customers.full_name waiting']);
    assert.deepEqual(users(uid('jobs')).filter((u) => /jsx/.test(u)), ['DropOff.jsx repairs broken', 'InvoiceList.jsx jobs works', 'JobBoard.jsx jobs works']);
    const used = usedBy(history, usage, 'web/pages/CustomerList.jsx', last);
    assert.deepEqual([used.has(uid('customers')), used.has(uid('customers', 'full_name')), used.has(uid('customers', 'email')), used.has(uid('bikes'))], [true, true, false, false]);
  });

  it('writes a fix list with one entry per old name', () => {
    const text = buildFixList({ project: EXAMPLE_NAME, film, judged: at(last), draft: ' ALTER TABLE bikes DROP COLUMN brand; ' });
    assert.match(text, /^# Code that still uses old database names in bike-workshop\n\nAfter 9 migrations, 3 screens and 2 other files ask for names that are gone, and 1 screen may\.\n/);
    assert.match(text, /## customers\.name is now customers\.full_name\n\nChanged by `db\/migrations\/0005_full_name\.sql`\.\n\n- \[ \] `server\/routes\/customers\.js:7` names customers\.name in SQL\n/);
    assert.match(text, /## repairs is now jobs\n/);
    assert.match(text, /## parts\.price was dropped\n[\s\S]*check first[\s\S]*Screens to check afterwards: PriceList \(`web\/pages\/PriceList\.jsx`\)/);
    assert.match(text, /```sql\nALTER TABLE bikes DROP COLUMN brand;\n```\n$/);
    const next = buildFilm([{ title: 'Your change', path: '', sql: 'ALTER TABLE bikes DROP COLUMN brand;' }], film), names = nameHistory(next);
    const ending = judgeFrame(next, names, usage, next.frames.length - 1);
    assert.match(buildFixList({ project: '', film: next, judged: ending, draft: 'ALTER TABLE bikes DROP COLUMN brand;' }), /^# Code that still uses old database names\n\nAfter 9 migrations and the draft below, /);
  });
});
