import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePostgresSchema } from '../src/core/pgSchemaParser.js';
import { buildFilm, compareFrames, findInFilm, lifeOf } from '../src/core/rehearsal/film.js';
import { findCode, findMigrationSets } from '../src/core/rehearsal/migrations.js';
import { aimCamera, boundsOf, CARD, cardHeight, cutFilm, drawCell, isInView, layoutFilm, routeLink, stageAt } from '../src/core/rehearsal/stage.js';
import { describeChanges, plainText, screenName, sqlName, sqlTable, writeChange } from '../src/core/rehearsal/words.js';
import { isRollbackFile } from '../src/core/sqlText.js';

const film = (...scripts) => buildFilm(scripts.map((sql, i) => ({ path: `m/${i + 1}.sql`, title: `Step ${i + 1}`, version: `${i + 1}`, sql })));
const captions = (made) => made.frames.map((f) => plainText(describeChanges(f.changes)));
const columnsOf = (frame, name) => frame.tables.find((t) => t.name === name)?.columns.map((c) => c.name);
const CUSTOMERS = 'CREATE TABLE customers (id serial PRIMARY KEY, name text NOT NULL, email text);';

describe('migration files', () => {
  const file = (content = 'ALTER TABLE a ADD COLUMN b int;') => ({ content });

  it('orders them the way migration tools run them', () => {
    const order = (names) => findMigrationSets(Object.fromEntries(names.map((n) => [`db/migrations/${n}`, file()])))[0].migrations.map((m) => m.path.replace('db/migrations/', ''));
    assert.deepEqual(order(['10_c.sql', '2_b.sql', '1_a.sql']), ['1_a.sql', '2_b.sql', '10_c.sql']);
    assert.deepEqual(order(['V1_10__c.sql', 'V1_2__b.sql', 'V1__a.sql', 'R__view.sql']), ['V1__a.sql', 'V1_2__b.sql', 'V1_10__c.sql', 'R__view.sql']);
    assert.deepEqual(order(['20240102_b.sql', '20231231_a.sql', 'schema.sql']), ['schema.sql', '20231231_a.sql', '20240102_b.sql']);
  });

  it('reads one migration per folder and leaves rollbacks out', () => {
    const [prisma] = findMigrationSets({ 'prisma/migrations/20240102_add_plan/migration.sql': file(), 'prisma/migrations/20240101_init/migration.sql': file() });
    assert.equal(prisma.folder, 'prisma/migrations');
    assert.deepEqual(prisma.migrations.map((m) => [m.version, m.title]), [['20240101', 'Init'], ['20240102', 'Add plan']]);
    const [diesel] = findMigrationSets({ 'migrations/2024-01-02-000000_add_plan/up.sql': file(), 'migrations/2024-01-02-000000_add_plan/down.sql': file() });
    assert.deepEqual(diesel.migrations.map((m) => m.title), ['Add plan']);
    const [split] = findMigrationSets({ 'm/1_a.up.sql': file(), 'm/1_a.down.sql': file(), 'm/2024/2_b.sql': file() });
    assert.deepEqual(split.migrations.map((m) => m.title), ['A', 'B']);
    assert.deepEqual(['a/undo.sql', 'a/U2__drop.sql', 'a/2.rollback.sql', 'a/countdown.sql', 'a/users.sql'].map(isRollbackFile), [true, true, true, false, false]);
  });

  it('puts the migrations folder before other SQL, and skips SQL without tables', () => {
    const sets = findMigrationSets({ 'db/seed.sql': file('INSERT INTO a VALUES (1);'), 'db/schema/tables.sql': file(CUSTOMERS), 'supabase/migrations/20240101_init.sql': file(CUSTOMERS), 'src/a.js': file('ALTER TABLE a') });
    assert.deepEqual(sets.map((s) => s.folder), ['supabase/migrations', 'db/schema']);
    assert.deepEqual(findMigrationSets(null), []);
  });

  it('looks for queries in all other files', () => {
    const files = Object.fromEntries(['db/migrations/1_a.sql', 'db/migrations/1_a.down.sql', 'db/seed.sql', 'src/app.js', 'logo.png'].map((path) => [path, { path, content: /png/.test(path) ? undefined : path === 'db/seed.sql' ? 'INSERT INTO a VALUES (1);' : 'CREATE TABLE a (id int);' }]));
    assert.deepEqual(findCode(files, findMigrationSets(files)).map((f) => f.path), ['db/seed.sql', 'src/app.js']);
  });
});

describe('migration film', () => {
  it('shows one step for each change to a table', () => {
    const made = film(CUSTOMERS, `ALTER TABLE customers RENAME COLUMN name TO full_name;
ALTER TABLE customers DROP COLUMN email;`, 'CREATE INDEX customers_name ON customers (full_name);');
    assert.deepEqual(captions(made), ['No table changes', 'Creates customers with 3 columns', 'Renames name to full_name in customers', 'Drops email from customers', 'No table changes']);
    assert.deepEqual(made.scenes.map((s) => [s.first, s.last]), [[1, 1], [2, 3], [4, 4]]);
    assert.deepEqual(made.frames.map((f) => columnsOf(f, 'customers')), [undefined, ['id', 'name', 'email'], ['id', 'full_name', 'email'], ['id', 'full_name'], ['id', 'full_name']]);
  });

  it('keeps the identity of renamed tables and columns, and leaves earlier frames alone', () => {
    const made = film(CUSTOMERS, 'ALTER TABLE customers RENAME TO clients; ALTER TABLE clients RENAME name TO full_name;');
    const [, before, renamed, after] = made.frames;
    assert.equal(before.tables[0].uid, after.tables[0].uid);
    assert.equal(before.tables[0].columns[1].uid, after.tables[0].columns[1].uid);
    assert.deepEqual([before, renamed, after].map((f) => `${f.tables[0].name}.${f.tables[0].columns[1].name}`), ['customers.name', 'clients.name', 'clients.full_name']);
  });

  it('points at the lines of each statement, past comments', () => {
    const made = film(`/* Two
lines */
-- one more
${CUSTOMERS}

ALTER TABLE customers
  ADD COLUMN plan text;`);
    assert.deepEqual(made.frames.slice(1).map((f) => [f.line, f.endLine]), [[4, 4], [6, 7]]);
  });

  it('joins a row of new columns or links into one step', () => {
    const made = film(CUSTOMERS, `CREATE TABLE orders (id int PRIMARY KEY, customer_id int, shop_id int);
CREATE TABLE shops (id int PRIMARY KEY);
ALTER TABLE orders ADD CONSTRAINT a FOREIGN KEY (customer_id) REFERENCES customers(id);
ALTER TABLE orders ADD CONSTRAINT b FOREIGN KEY (shop_id) REFERENCES shops(id);
ALTER TABLE orders ADD COLUMN total int;
ALTER TABLE orders ADD COLUMN note text;
ALTER TABLE shops ADD COLUMN note text;`);
    assert.deepEqual(captions(made).slice(4), ['Adds 2 links between tables', 'Adds total and note to orders', 'Adds note to shops']);
    assert.equal(made.frames.at(-1).links.length, 2);
  });

  it('follows links through renames and drops', () => {
    const made = film(CUSTOMERS, 'CREATE TABLE orders (id int, customer_id int REFERENCES customers(id));', 'ALTER TABLE customers RENAME COLUMN id TO customer_id;', 'ALTER TABLE orders DROP CONSTRAINT orders_customer_id_fkey;');
    assert.deepEqual(made.frames.map((f) => f.links.map((l) => `${l.from}>${l.to}`)), [[], [], ['orders.customer_id>customers.id'], ['orders.customer_id>customers.customer_id'], []]);
    assert.equal(captions(made).at(-1), 'Removes the link from orders.customer_id to customers.customer_id');
    assert.equal(captions(film(CUSTOMERS, 'CREATE TABLE orders (id int, customer_id int REFERENCES customers(id));', 'DROP TABLE customers CASCADE;')).at(-1), 'Drops the table customers');
  });

  it('describes what changed about a column', () => {
    const made = film('CREATE TABLE orders (id int, total int, note text);', `ALTER TABLE orders ALTER COLUMN total TYPE numeric(10,2) USING total::numeric;
ALTER TABLE orders ALTER COLUMN total SET NOT NULL;
ALTER TABLE orders ALTER COLUMN note SET DEFAULT 'none';
ALTER TABLE orders ADD COLUMN paid boolean DEFAULT false, DROP COLUMN note;`);
    assert.deepEqual(captions(made).slice(2), ['Changes total in orders from int to numeric(10,2)', 'Makes total in orders required', "Sets the default of note in orders to 'none'", 'Drops note from orders and adds paid to orders']);
  });

  it('reads DO blocks, quoted names and other schemas, and skips function bodies', () => {
    const made = film(`CREATE TABLE "public"."User" ("createdAt" timestamptz, "user-id" text);
CREATE TABLE "order items" (id int);
CREATE TABLE billing.invoices (id int);
DO $$ BEGIN ALTER TABLE "User" ADD COLUMN "plan" text; EXCEPTION WHEN duplicate_column THEN null; END $$;
CREATE FUNCTION touch() RETURNS trigger AS $body$ BEGIN CREATE TABLE inside (id int); DROP TABLE "User"; RETURN NEW; END; $body$ LANGUAGE plpgsql;
CREATE TEMP TABLE scratch (id int);
ALTER TABLE billing.invoices SET SCHEMA archive;`);
    assert.deepEqual(made.frames.at(-1).tables.map((t) => t.id), ['public.User', 'public.order items', 'archive.invoices']);
    assert.deepEqual(columnsOf(made.frames.at(-1), 'User'), ['createdAt', 'user-id', 'plan']);
    assert.equal(captions(made).at(-1), 'Renames the table billing.invoices to archive.invoices');
  });

  it('reads the way MySQL and SQLite write changes', () => {
    const made = film("CREATE TABLE `customers` (`id` int unsigned NOT NULL AUTO_INCREMENT, `name` varchar(50) NOT NULL, PRIMARY KEY (`id`), KEY `by_name` (`name`)) ENGINE=InnoDB COMMENT='it\\'s';",
      'ALTER TABLE `customers` CHANGE COLUMN `name` `full_name` varchar(80) NOT NULL, ADD INDEX `x` (`full_name`);\nALTER TABLE `customers` MODIFY `full_name` text;\nRENAME TABLE `customers` TO `clients`;',
      'CREATE TABLE `new_clients` (`id` int PRIMARY KEY);\nINSERT INTO `new_clients` SELECT `id` FROM `clients`;\nDROP TABLE `clients`;\nALTER TABLE `new_clients` RENAME TO `clients`;');
    assert.deepEqual(made.frames[1].tables[0].columns.map((c) => [c.name, c.primaryKey]), [['id', true], ['name', false]]);
    assert.deepEqual(captions(made).slice(2), ['Renames name to full_name in customers and changes full_name in customers from varchar(50) to varchar(80)',
      'Changes full_name in customers from varchar(80) to text and makes full_name in customers optional', 'Renames the table customers to clients',
      'Creates new_clients with 1 column', 'Drops the table clients', 'Renames the table new_clients to clients']);
  });

  it('assumes tables the history changes but never creates', () => {
    const made = film('ALTER TABLE legacy ADD COLUMN plan text;', 'ALTER TABLE legacy DROP COLUMN fax;', 'ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;');
    assert.deepEqual(made.frames.map((f) => columnsOf(f, 'legacy')), [['fax'], ['fax', 'plan'], ['plan'], ['plan']]);
    assert.ok(made.frames.every((f) => f.tables.length === 1 && !f.notes.length));
  });

  it('copies columns for CREATE TABLE AS and LIKE', () => {
    const made = film(CUSTOMERS, 'CREATE TABLE backup AS SELECT * FROM customers;\nCREATE TABLE twin (LIKE customers INCLUDING ALL, extra int);');
    assert.deepEqual(columnsOf(made.frames.at(-1), 'backup'), ['id', 'name', 'email']);
    assert.deepEqual(columnsOf(made.frames.at(-1), 'twin').sort(), ['email', 'extra', 'id', 'name']);
    assert.equal(new Set(made.frames.at(-1).tables.flatMap((t) => t.columns.map((c) => c.uid))).size, 10);
  });

  it('explains steps that cannot run, and warns about a required column without a default', () => {
    const notes = (...scripts) => film(...scripts).frames.flatMap((f) => f.notes.map((n) => `${n.tone}: ${n.text}`));
    assert.deepEqual(notes(CUSTOMERS, 'ALTER TABLE customers RENAME COLUMN name TO full_name;', 'ALTER TABLE customers DROP COLUMN name;'), ['stop: customers.name was renamed to full_name in “Step 2”, so this step cannot run.']);
    assert.deepEqual(notes(CUSTOMERS, 'ALTER TABLE customers DROP COLUMN nickname;'), ['stop: customers has no column nickname at this point, so this step cannot run.']);
    assert.deepEqual(notes(CUSTOMERS, 'DROP TABLE customers;', 'ALTER TABLE customers ADD COLUMN a int;'), ['stop: customers was dropped in “Step 2”, so this step cannot run.']);
    assert.deepEqual(notes(CUSTOMERS, CUSTOMERS), ['stop: The table customers already exists, so this step cannot run.']);
    assert.deepEqual(notes(CUSTOMERS, 'ALTER TABLE customers ADD COLUMN plan text NOT NULL;'), ['warn: Fails if customers already has rows: plan is required and has no default.']);
    assert.deepEqual(notes(CUSTOMERS, "ALTER TABLE customers DROP COLUMN IF EXISTS x, ADD COLUMN IF NOT EXISTS name text; DROP TABLE IF EXISTS nothing; CREATE TABLE IF NOT EXISTS customers (id int); ALTER TABLE customers ADD COLUMN plan text NOT NULL DEFAULT 'free';"), []);
    assert.deepEqual(notes(`${CUSTOMERS} ALTER TABLE customers ADD COLUMN plan text NOT NULL;`), []);
  });

  it('plays a draft after the last migration without touching the film', () => {
    const made = film(CUSTOMERS), size = made.frames.length;
    const draft = (sql) => buildFilm([{ title: 'Your change', path: '', sql }], made);
    const next = draft('ALTER TABLE customers DROP COLUMN email; CREATE TABLE notes (id int);');
    assert.deepEqual(captions(next).slice(size), ['Drops email from customers', 'Creates notes with 1 column']);
    assert.deepEqual([made.frames.length, columnsOf(made.frames.at(-1), 'customers')], [size, ['id', 'name', 'email']]);
    assert.equal(draft('ALTER TABLE customerz DROP COLUMN email;').frames.at(-1).notes[0].text, 'There is no table customerz at this point, so this step cannot run.');
    // The same draft gives the same ids, so the diagram does not jump while someone types.
    assert.deepEqual(next.frames.at(-1).tables.map((t) => t.uid), draft('ALTER TABLE customers DROP COLUMN email; CREATE TABLE notes (id int, body text);').frames.at(-1).tables.map((t) => t.uid));
  });

  it('says when a drop needs CASCADE', () => {
    const start = `${CUSTOMERS} CREATE TABLE orders (id int, customer_id int REFERENCES customers (id));`, notes = (sql) => film(start, sql).frames.at(-1).notes.map((n) => n.text);
    assert.deepEqual(notes('DROP TABLE customers;'), ['orders.customer_id still points at customers, so this step fails without CASCADE.']);
    assert.deepEqual(notes('ALTER TABLE customers DROP COLUMN id;'), ['orders.customer_id still points at customers.id, so this step fails without CASCADE.']);
    for (const sql of ['DROP TABLE customers CASCADE;', 'DROP TABLE customers, orders;', 'DROP TABLE orders;', 'ALTER TABLE customers DROP COLUMN email;', 'ALTER TABLE orders DROP COLUMN customer_id;']) assert.deepEqual(notes(sql), [], sql);
  });

  it('tells the life of a table or column', () => {
    const made = film(CUSTOMERS, 'ALTER TABLE customers RENAME name TO full_name; ALTER TABLE customers ADD COLUMN phone text;', 'ALTER TABLE customers DROP COLUMN full_name;'), [table] = made.frames[1].tables;
    const life = (uid) => lifeOf(made, uid).map((s) => `${s.frame} ${plainText(describeChanges(s.changes))}`), uid = (name) => findInFilm(made, table.columns.find((c) => c.name === name)?.uid || table.uid, 1).column?.uid || table.uid;
    assert.deepEqual(life(uid('name')), ['1 Creates customers with 3 columns', '2 Renames name to full_name in customers', '4 Drops full_name from customers']);
    assert.deepEqual(life(table.uid), ['1 Creates customers with 3 columns']);
    assert.deepEqual(life(made.frames[3].tables[0].columns.at(-1).uid), ['3 Adds phone to customers']);
    const [now, gone] = [2, 4].map((at) => findInFilm(made, uid('name'), at));
    assert.deepEqual([now.column.name, now.isHere, gone.column.name, gone.isHere, findInFilm(made, 'nothing', 1)], ['full_name', true, 'full_name', false, null]);
  });

  it('ends where the database schema page ends', () => {
    const sql = `${CUSTOMERS} CREATE TABLE orders (id int, customer_id int REFERENCES customers(id), note text); ALTER TABLE orders RENAME note TO memo; ALTER TABLE customers DROP COLUMN email; DROP TABLE IF EXISTS x, y;`;
    const names = (tables) => tables.map((t) => [t.id, t.columns.map((c) => `${c.name} ${c.type}`)]);
    assert.deepEqual(names(film(sql).frames.at(-1).tables), names(parsePostgresSchema(sql).tables));
  });
});

describe('rehearsal stage', () => {
  const made = film(`${CUSTOMERS} CREATE TABLE orders (id int, customer_id int REFERENCES customers (id));`, 'ALTER TABLE customers ADD COLUMN phone text; ALTER TABLE customers DROP COLUMN name; ALTER TABLE customers ALTER COLUMN email SET NOT NULL;', 'DROP TABLE orders;');
  const rows = (stage, name) => stage.tables.find((t) => t.name === name).rows.map((r) => `${r.name} ${r.state}`);
  const uidOf = (name, column) => { const t = made.frames[2].tables.find((x) => x.name === name); return column ? t.columns.find((c) => c.name === column).uid : t.uid; };

  it('cuts the film by step or by migration', () => {
    assert.deepEqual(cutFilm(made, 'step').map((c) => [c.from, c.at, c.scene]), [[0, 0, -1], [0, 1, 0], [1, 2, 0], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 6, 2]]);
    assert.deepEqual(cutFilm(made, 'migration').map((c) => [c.from, c.at, c.scene]), [[0, 0, -1], [0, 2, 0], [2, 5, 1], [5, 6, 2]]);
  });

  it('shows what changed, with dropped columns still in their place', () => {
    assert.deepEqual(rows(stageAt(made, 2, 5, []), 'customers'), ['id same', 'name dropped', 'email changed', 'phone added']);
    assert.deepEqual(rows(stageAt(made, 4, 5, []), 'customers'), ['id same', 'email changed', 'phone same']);
    const gone = stageAt(made, 5, 6, []);
    assert.deepEqual([gone.tables.map((t) => `${t.name} ${t.state}`), gone.links.map((l) => l.state)], [['customers same', 'orders dropped'], ['dropped']]);
    assert.deepEqual([stageAt(made, 1, 2, []).links.map((l) => l.state), stageAt(made, 0, 0, []).tables], [['added'], []]);
  });

  it('keeps names on the stage that are gone but still in use', () => {
    const column = { kind: 'column', label: 'customers.name', tableUid: uidOf('customers'), columnUid: uidOf('customers', 'name'), since: 4, sure: false, files: ['a.js', 'A.jsx'], screens: ['A.jsx'] };
    const table = { kind: 'table', label: 'orders', tableUid: uidOf('orders'), columnUid: '', since: 6, sure: true, files: ['b.js'], screens: [] }, older = { ...column, label: 'customers.title', since: 2, sure: true, files: ['A.jsx', 'B.jsx'], screens: ['A.jsx', 'B.jsx'] };
    const stage = stageAt(made, 6, 6, [column, table, older]), { old } = stage.tables[0].rows.at(-1);
    assert.deepEqual([old.labels, old.sure, old.files, old.screens], [['customers.name', 'customers.title'], true, ['A.jsx', 'B.jsx', 'a.js'], ['A.jsx', 'B.jsx']], 'two old names of one column share a mark, and nobody counts twice');
    assert.deepEqual(rows(stage, 'customers'), ['id same', 'email same', 'phone same', 'name ghost']);
    assert.deepEqual(stage.tables.map((t) => `${t.name} ${t.state} ${t.rows.length}`), ['customers same 4', 'orders ghost 0']);
  });

  it('gives every table one place for the whole film, and puts the tables of a draft beside them', () => {
    const places = layoutFilm(made), [customers, orders] = [places[uidOf('customers')], places[uidOf('orders')]];
    assert.ok(orders.x >= customers.x + CARD.width, 'a table stands to the right of the one it points at');
    assert.equal(customers.height, cardHeight(5), 'the height has room for the most columns, and one that is gone');
    const draft = buildFilm([{ title: 'Your change', path: '', sql: 'CREATE TABLE notes (id int); CREATE TABLE tags (id int);' }], made), more = layoutFilm(draft, places);
    const [notes, tags] = ['notes', 'tags'].map((name) => more[draft.frames.at(-1).tables.find((t) => t.name === name).uid]);
    assert.deepEqual(Object.fromEntries(Object.keys(places).map((uid) => [uid, more[uid]])), places);
    assert.ok(notes.x > orders.x && tags.x === notes.x && tags.y >= notes.y + notes.height);
  });

  it('shows the whole stage while it is big enough to read, and else goes where something happens', () => {
    const view = { width: 1056, height: 740 }, small = { x: 0, y: 0, width: 500, height: 300 }, large = { x: 0, y: 0, width: 4000, height: 3000 }, spot = (x, y) => ({ x, y, width: 236, height: 200 });
    const middle = (camera, area) => [(area.x + area.width / 2) * camera.zoom + camera.x, (area.y + area.height / 2) * camera.zoom + camera.y].map(Math.round);
    const whole = aimCamera(view, small, spot(0, 0));
    assert.deepEqual([whole.isWhole, middle(whole, small)], [true, [528, 328]], 'in the middle of the free space above the caption');
    const close = aimCamera(view, large, spot(2000, 1500));
    assert.deepEqual([close.isWhole, close.zoom, middle(close, spot(2000, 1500))], [false, 0.66, [528, 328]]);
    const corner = aimCamera(view, large, spot(0, 0)), end = aimCamera(view, large, spot(3764, 2800));
    assert.deepEqual([corner.x, corner.y], [28, 28], 'it does not look past the first table');
    assert.deepEqual([4000 * end.zoom + end.x, 3000 * end.zoom + end.y].map(Math.round), [1028, 628], 'nor past the last one');
    assert.deepEqual([isInView(view, corner, spot(300, 0)), isInView(view, corner, spot(2000, 0))], [true, false]);
    assert.ok(aimCamera(view, large, { x: 0, y: 0, width: 2500, height: 400 }).zoom < 0.5, 'a change in many tables is shown from further away');
  });

  it('draws the links and the small pictures of the film strip', () => {
    const places = layoutFilm(made), cuts = cutFilm(made, 'step'), kinds = (cut) => Object.entries(drawCell(made, cut, places)).filter(([, path]) => path).map(([kind, path]) => `${kind} ${path.split('M').length - 1}`);
    assert.deepEqual([kinds(cuts[0]), kinds(cuts[2]), kinds(cuts[3]), kinds(cuts[6])], [[], ['same 1', 'added 1'], ['same 1', 'changed 1'], ['same 1', 'dropped 1']]);
    const { tables, links: [link] } = stageAt(made, 1, 2, []), boxes = new Map(tables.map((t) => [t.uid, { ...places[t.uid], rows: t.rows }]));
    const [from, to] = [boxes.get(link.table), boxes.get(link.target)];
    assert.match(routeLink(link, boxes), new RegExp(`^M${from.x} ${from.y + CARD.head + 1.5 * CARD.row}C.* ${to.x + CARD.width} ${to.y + CARD.head + 0.5 * CARD.row}$`));
    const all = boundsOf(Object.values(places));
    assert.deepEqual([all.x, all.x + all.width], [to.x, from.x + CARD.width]);
  });
});

describe('rehearsal words', () => {
  it('quotes only the names that need it', () => {
    assert.deepEqual(['full_name', 'createdAt', 'order', 'a"b'].map(sqlName), ['full_name', '"createdAt"', '"order"', '"a""b"']);
    assert.deepEqual([sqlTable({ schema: 'public', name: 'user' }), sqlTable({ schema: 'billing', name: 'invoices' })], ['"user"', 'billing.invoices']);
  });

  it('writes the SQL of a change that is picked in the diagram', () => {
    const table = { schema: 'public', name: 'order' }, column = { name: 'note' };
    assert.equal(writeChange(table, column, {}), 'ALTER TABLE "order" DROP COLUMN note;');
    assert.equal(writeChange(table, column, { rename: 'Memo' }), 'ALTER TABLE "order" RENAME COLUMN note TO "Memo";');
    assert.equal(writeChange(table, null, { isLinked: true }), 'DROP TABLE "order" CASCADE;');
    assert.equal(writeChange({ schema: 'shop', name: 'orders' }, null, { rename: 'sales' }), 'ALTER TABLE shop.orders RENAME TO sales;');
  });

  it('counts what does not fit in a caption, and tells first what can break the code', () => {
    const names = (count, start = 'column') => Array.from({ length: count }, (_, i) => `${start}_${i + 1}`), adds = (table, count) => `ALTER TABLE ${table} ${names(count).map((name) => `ADD COLUMN ${name} int`).join(', ')};`;
    const tables = (count) => names(count, 'table').map((name) => `CREATE TABLE ${name} (id int);`).join(' ');
    const tell = (...scripts) => { const made = film(...scripts), { first, last } = made.scenes.at(-1); return plainText(describeChanges(compareFrames(made.frames[first - 1], made.frames[last]))); };
    assert.equal(tell(CUSTOMERS, adds('customers', 4)), 'Adds column_1, column_2, column_3 and column_4 to customers');
    assert.equal(tell(CUSTOMERS, adds('customers', 11)), 'Adds column_1, column_2, column_3 and 8 more columns to customers');
    assert.equal(tell(tables(12)), 'Creates table_1, table_2, table_3 and 9 more tables');
    assert.equal(tell(tables(3), 'DROP TABLE table_1; DROP TABLE table_3;'), 'Drops the tables table_1 and table_3');
    assert.equal(tell(CUSTOMERS, 'ALTER TABLE customers ADD COLUMN phone text; ALTER TABLE customers DROP COLUMN email; ALTER TABLE customers RENAME TO clients;'), 'Renames the table customers to clients, drops email from clients and adds phone to clients');
    assert.equal(tell(tables(4), `${names(3, 'table').map((name) => adds(name, 9)).join(' ')} DROP TABLE table_4; CREATE TABLE extra (id int);`), 'Drops the table table_4, creates extra with 1 column and adds 27 columns to 3 tables');
    assert.equal(tell(`${tables(1)} ${adds('table_1', 9)}`, names(9).map((name) => `ALTER TABLE table_1 RENAME COLUMN ${name} TO new_${name};`).join(' ')), 'Renames 9 columns in table_1');
  });

  it('names a screen after its folder when the file name says nothing', () => {
    assert.deepEqual(['src/Customers.jsx', 'app/customers/page.tsx', 'src/routes/orders/+page.svelte', 'app/customers/layout.tsx', 'index.jsx'].map(screenName), ['Customers', 'customers', 'orders', 'customers layout', 'index']);
  });
});
