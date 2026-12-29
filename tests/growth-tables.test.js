import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGrowthModel } from '../src/core/growth/model.js';

// The same two tables, written in every way that Growth Lab reads.

const read = (files) => buildGrowthModel(Object.entries(files).map(([path, content]) => ({ path, content })));
/** A table in one line, such as "posts(id, title) key(id) unique(slug) index(author_id) author_id→users". */
const describe = ({ tables }) => tables.filter((table) => table.known).map((table) => {
  const indexes = table.indexes.map((index) => `${index.primary ? 'key' : index.unique ? 'unique' : 'index'}(${index.columns.join()})`).sort().join(' ');
  return `${table.name}(${table.columns.map((column) => column.name).join()}) ${indexes}${table.foreignKeys.map((key) => ` ${key.columns.join()}→${key.to}${key.cascade ? '!' : ''}`).join('')}`;
}).sort();

const TABLES = ['posts(id,title,slug,author_id) index(author_id) key(id) unique(slug) author_id→users!', 'users(id,email) key(id) unique(email)'];
const SOURCES = {
  SQL: { 'schema.sql': `CREATE TABLE users (id serial PRIMARY KEY, email text NOT NULL UNIQUE);
    CREATE TABLE posts (id serial, title text, slug text, author_id int REFERENCES users(id) ON DELETE CASCADE, CONSTRAINT posts_pk PRIMARY KEY (id), UNIQUE (slug));
    CREATE INDEX CONCURRENTLY IF NOT EXISTS posts_author ON posts USING btree (author_id);` },
  'SQL in later migrations': { 'migrations/001_users.sql': 'CREATE TABLE "users" ("id" serial PRIMARY KEY, "mail" text);', 'migrations/002_posts.sql': `CREATE TABLE "posts" ("id" serial PRIMARY KEY, "title" text, "slug" text, "old" int);
    ALTER TABLE "posts" DROP COLUMN "old"; ALTER TABLE "posts" ADD COLUMN "author_id" int; ALTER TABLE "users" RENAME COLUMN "mail" TO "email";`,
    'migrations/003_keys.sql': `ALTER TABLE ONLY "posts" ADD CONSTRAINT "fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade; CREATE UNIQUE INDEX "a" ON "posts" ("slug"); CREATE UNIQUE INDEX "b" ON "users" ("email"); CREATE INDEX "c" ON "posts" ("author_id"); CREATE INDEX "d" ON "posts" ("title"); DROP INDEX "d";` },
  Drizzle: { 'schema.ts': `import { pgTable, serial, text, integer, index } from 'drizzle-orm/pg-core';
    export const users = pgTable('users', { id: serial('id').primaryKey(), email: text('email').notNull().unique() });
    export const posts = pgTable('posts', { id: serial('id').primaryKey(), title: text('title'), slug: text('slug').unique(), authorId: integer('author_id').references(() => users.id, { onDelete: 'cascade' }) }, (table) => [index('posts_author').on(table.authorId)]);` },
  Prisma: { 'prisma/schema.prisma': `datasource db {\n  provider = "postgresql"\n}
    model User {\n  id Int @id @default(autoincrement())\n  email String @unique\n  posts Post[]\n  @@map("users")\n}
    model Post {\n  id Int @id\n  title String?\n  slug String @unique\n  authorId Int @map("author_id")\n  author User @relation(fields: [authorId], references: [id], onDelete: Cascade)\n  @@index([authorId])\n  @@map("posts")\n}` },
  Knex: { 'migrations/1.js': `exports.up = async (knex) => {
      await knex.schema.createTable('users', (t) => { t.increments('id'); t.string('email').notNullable().unique(); });
      await knex.schema.createTable('posts', (t) => { t.increments('id'); t.string('title'); t.string('slug').unique(); t.integer('author_id').references('id').inTable('users').onDelete('CASCADE').index(); });
    };\nexports.down = async (knex) => { await knex.schema.dropTable('posts'); await knex.schema.dropTable('users'); };` },
  TypeORM: { 'user.entity.ts': "import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';\n@Entity('users') export class User { @PrimaryGeneratedColumn() id: number; @Column({ unique: true }) email: string; }",
    'post.entity.ts': `import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, Index } from 'typeorm';\nimport { User } from './user.entity';
    @Entity('posts') @Index(['author']) export class Post { @PrimaryGeneratedColumn() id: number; @Column() title: string; @Column({ unique: true }) slug: string; @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'author_id' }) author: User; }` },
};

test('reads the same tables from SQL, Drizzle, Prisma, Knex and TypeORM', () => {
  for (const [name, files] of Object.entries(SOURCES)) assert.deepEqual(describe(read(files)), TABLES, name);
});

test('reads Mongoose schemas and Sequelize models', () => {
  assert.deepEqual(describe(read({ 'models.js': `const { Schema, model } = require('mongoose');
    const userSchema = new Schema({ email: { type: String, unique: true }, role: { type: String, enum: ['admin', 'user'] } }, { timestamps: true });
    const taskSchema = new Schema({ title: String, owner: { type: Schema.Types.ObjectId, ref: 'User', index: true }, due: Date });\ntaskSchema.index({ owner: 1, due: -1 });
    module.exports = { User: model('User', userSchema), Task: model('Task', taskSchema) };` })),
  ['tasks(_id,title,owner,due) index(owner) index(owner,due) key(_id) owner→users', 'users(_id,email,role,createdAt,updatedAt) key(_id) unique(email)']);
  assert.deepEqual(describe(read({ 'models.js': `const { Sequelize, DataTypes } = require('sequelize'); const sequelize = new Sequelize('postgres://');
    const User = sequelize.define('User', { email: { type: DataTypes.STRING, unique: true } }, { timestamps: false });
    const Bill = sequelize.define('Bill', { total: DataTypes.INTEGER }, { timestamps: false, indexes: [{ fields: ['total'] }] });
    Bill.belongsTo(User, { foreignKey: 'userId' });` })), ['Bills(id,total,userId) index(total) key(id) userId→Users', 'Users(id,email) key(id) unique(email)']);
});

test('knows what each database does by itself', () => {
  const sql = 'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (id int PRIMARY KEY, a_id int, FOREIGN KEY (a_id) REFERENCES a(id));', indexesOf = (model) => model.tables.find((table) => table.id === 'b').indexes.map((index) => index.columns.join());
  const with_ = (driver) => read({ 'package.json': `{ "dependencies": { "${driver}": "^1.0.0" } }`, 'schema.sql': sql });
  assert.deepEqual(['pg', 'mysql2', 'better-sqlite3', 'mongoose'].map((driver) => with_(driver).dialect), ['postgres', 'mysql', 'sqlite', 'mongodb']);
  assert.deepEqual([indexesOf(with_('pg')), indexesOf(with_('mysql2'))], [['id'], ['id', 'a_id']]); // MySQL adds an index to every foreign key
});

test('keeps what matters about special indexes and columns', () => {
  const [table] = read({ 'schema.sql': `CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy');
    CREATE TABLE people (id int PRIMARY KEY, name text, mood mood, kind text CHECK (kind IN ('a', 'b')), gone_at timestamptz);
    CREATE INDEX by_name ON people (lower(name)); CREATE INDEX alive ON people (name) WHERE gone_at IS NULL; CREATE INDEX words ON people USING gin (name gin_trgm_ops);` }).tables;
  assert.deepEqual(table.columns.filter((column) => column.values).map((column) => [column.name, column.values]), [['mood', 3], ['kind', 2]]);
  assert.deepEqual(table.indexes.slice(1).map(({ columns, where, method }) => [columns.join(), where, method]), [['lower(name)', '', ''], ['name', 'gone_at is null', ''], ['name', '', 'gin']]);
});

test('reads enums from guarded blocks and later changes', () => {
  const [table] = read({ 'migrations/1.sql': `DO $$ BEGIN CREATE TYPE mood AS ENUM ('sad', 'ok'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    CREATE TABLE people (id int PRIMARY KEY, mood mood);`, 'migrations/2.sql': "ALTER TYPE mood ADD VALUE 'happy';" }).tables;
  assert.equal(table.columns.find((column) => column.name === 'mood').values, 3);
});

test('reads indexes on expressions and for searches', () => {
  const indexes = (sql) => read({ 'schema.sql': `CREATE TABLE a (id int PRIMARY KEY, title text, data jsonb, spot geography);\n${sql}` }).tables.flatMap((table) => table.indexes.filter((index) => !index.primary).map(({ columns, method }) => [columns.join(), method]));
  assert.deepEqual(indexes("CREATE INDEX x ON a ((data->>'kind'));"), [["data->>'kind'", '']]);
  assert.deepEqual(indexes('CREATE INDEX x ON public.a USING btree (lower((title)::text) text_pattern_ops);'), [['lower(title)', '']]);
  assert.deepEqual(indexes('CREATE FULLTEXT INDEX x ON a (title); CREATE SPATIAL INDEX y ON a (spot);'), [['title', 'fulltext'], ['spot', 'spatial']]);
  assert.deepEqual(read({ 'schema.sql': 'CREATE VIRTUAL TABLE notes USING fts5(title, body);' }).tables.map((table) => [table.name, table.columns.map((column) => column.name), table.indexes.map((index) => index.columns.join())]), [['notes', ['title', 'body'], ['rowid']]]);
});

test('knows what a partial index covers in every library', () => {
  const where = (files) => read(files).tables[0].indexes.filter((index) => !index.primary).map((index) => index.where);
  const MONGOOSE = (rule) => ({ 'models.js': `const { Schema, model } = require('mongoose');\nconst s = new Schema({ email: String, isDeleted: Boolean });\ns.index({ email: 1 }, { partialFilterExpression: ${rule} });\nmodule.exports = model('User', s);` });
  assert.deepEqual(where(MONGOOSE('{ isDeleted: false }')), ['isDeleted = false']);
  assert.deepEqual(where(MONGOOSE("{ email: { $exists: true }, isDeleted: { $eq: 'no' } }")), ["email is not null and isDeleted = 'no'"]);
  assert.deepEqual(where(MONGOOSE("{ email: { $type: 'string' } }")), ['some documents']); // MongoDB skips this one for ordinary lookups
  assert.deepEqual(where({ 'models.js': "const { Sequelize, DataTypes } = require('sequelize'); const db = new Sequelize('x');\ndb.define('User', { email: DataTypes.STRING, gone: DataTypes.BOOLEAN }, { indexes: [{ fields: ['email'], where: { gone: false } }] });" }), ['gone = false']);
  assert.deepEqual(where({ 'user.ts': "import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';\n@Entity('users') @Index(['email'], { where: 'gone = false' }) export class User { @PrimaryGeneratedColumn() id: number; @Column() email: string; @Column() gone: boolean; }" }), ['gone = false']);
});

test('leaves out rollbacks, tests and tables that were dropped', () => {
  const names = (files) => read(files).tables.map((table) => table.name).sort();
  assert.deepEqual(names({ 'migrations/1.up.sql': 'CREATE TABLE a (id int); CREATE TABLE b (id int);', 'migrations/1.down.sql': 'DROP TABLE a; DROP TABLE b;', 'migrations/2.up.sql': 'DROP TABLE b;' }), ['a']);
  assert.deepEqual(names({ 'schema.sql': 'CREATE TABLE a (id int);', 'tests/fixtures/other.test.sql': 'CREATE TABLE z (id int);' }).includes('a'), true);
});

test('files with very long words are read quickly', () => {
  const art = `export const art = "${'a'.repeat(400_000)}";`, start = performance.now();
  assert.deepEqual(describe(read({ 'art.js': art, 'schema.js': `import { pgTable, serial } from 'drizzle-orm/pg-core';\nexport const users = pgTable('users', { id: serial('id').primaryKey() });\n${art}` })), ['users(id) key(id)']);
  assert.ok(performance.now() - start < 3000, 'a search that starts again at every letter would take minutes');
});
