import { literal, nameOf, walk } from '../repository/sourceAnalysis.js';
import { isRollbackFile, withoutRollbacks } from '../sqlText.js';
import { callChain, isCall, isFunction, isMember, keyName, lastName, lineOf, memberName, plainText, properties, returned, unwrap } from './ast.js';
import { applySql } from './ddl.js';
import { tokenize, writeTokens } from './sql.js';
import { columnOf, createTables, plural } from './tables.js';

// Finds every table a project describes, in SQL files, Drizzle, Prisma, Mongoose, Sequelize or TypeORM.

const DEFINES = /\w*[tT]able(?:Creator)?\s*\(|\bSchema\s*(?:<[^>]*>)?\s*\(|\.define\s*\(|\.init\s*\(|@Entity\b|create\s+(?:table|unique|index|type)\b|\.collection\s*\(/;
const lowerFirst = (text) => text[0].toLowerCase() + text.slice(1);
const lineAt = (text, at) => text.slice(0, at).split('\n').length;
const isTrue = (node) => node?.type === 'BooleanLiteral' && node.value;
const listed = (node) => (unwrap(node)?.type === 'ArrayExpression' ? unwrap(node).elements.filter(Boolean) : []);

/** Columns named in `[table.projectId, table.userId]`, `table.createdAt.desc()` or `['projectId']`. */
const columnNames = (nodes) => nodes.map((node) => {
  let value = unwrap(node);
  while (isCall(value) && isMember(value.callee)) value = unwrap(value.callee.object);
  return isMember(value) ? memberName(value) : plainText(value);
});

function readDrizzle(tables, project, path) {
  const symbol = (name) => { const found = project.locate(path, name); return found?.path ? `${found.path}\0${found.name}` : ''; };

  function readColumn(table, prop, node) {
    const chain = callChain(node);
    if (!chain) return;
    const name = plainText(chain.args[0]) || prop, line = lineOf(node), options = properties(chain.args.find((arg) => arg.type === 'ObjectExpression'));
    const has = (method) => chain.calls.find((call) => call.name === method);
    const values = chain.name === 'boolean' || literal(options.get('mode')) === 'boolean' ? 2 : tables.enums.get(symbol(chain.name)) || listed(options.get('enum')).length;
    const size = unwrap(options.get('dimensions'))?.value; // of a vector
    tables.addColumn(table, name, { type: size ? `${chain.name}(${size})` : chain.name, values, line, prop });
    if (has('primaryKey')) tables.addIndex(table, { columns: [name], primary: true, path, line });
    if (has('unique')) tables.addIndex(table, { columns: [name], unique: true, path, line });
    const reference = has('references'), target = returned(reference?.args[0]);
    if (isMember(target)) {
      const cascade = literal(properties(reference.args[1]).get('onDelete')) === 'cascade';
      tables.pending.push(() => tables.addForeignKey(table, { columns: [name], to: tables.symbols.get(symbol(nameOf(target.object))), toColumns: [memberName(target)], cascade }));
    }
  }

  /** `index('name').on(table.a, table.b)`, `primaryKey({ columns: […] })` and the like. */
  function readExtra(table, node) {
    const chain = callChain(node);
    if (!chain) return;
    const on = chain.calls.find((call) => call.name === 'on' || call.name === 'using' || call.name === 'onOnly');
    const config = properties(chain.args[0]);
    const nodes = on ? on.args.filter((arg) => !literal(arg)) : listed(config.get('columns'));
    const columns = columnNames(nodes).map((name, i) => columnOf(table, name) || expression(table, nodes[i])).filter(Boolean);
    const where = chain.calls.find((call) => call.name === 'where');
    if (chain.name === 'foreignKey') {
      const target = unwrap(listed(config.get('foreignColumns'))[0]);
      if (isMember(target)) tables.pending.push(() => tables.addForeignKey(table, { columns, to: tables.symbols.get(symbol(nameOf(target.object))) }));
    } else if (/^(?:primaryKey|unique|uniqueIndex|index)$/.test(chain.name)) {
      const method = on?.name === 'using' ? literal(on.args[0]) || '' : '';
      tables.addIndex(table, { name: plainText(chain.args[0]) || '', columns, primary: chain.name === 'primaryKey', unique: /^unique/.test(chain.name),
        method: method === 'btree' ? '' : method, where: where ? expression(table, where.args[0], true) || 'some rows' : '', path, line: lineOf(node) });
    }
  }

  /** sql`lower(${table.email})` as `lower(email)`. */
  function expression(table, node, isFilter = false) {
    let value = unwrap(node);
    while (isCall(value) && isMember(value.callee)) value = unwrap(value.callee.object);
    if (value?.type !== 'TaggedTemplateExpression') return null;
    const text = value.quasi.quasis.map((part, i) => {
      const inside = unwrap(value.quasi.expressions[i]);
      return part.value.raw + (isMember(inside) ? columnOf(table, memberName(inside)) || '' : '');
    }).join('');
    return isFilter ? text.replace(/\s+/g, ' ').trim().toLowerCase() : writeTokens(tokenize(text));
  }

  walk(project.program(path), (node) => {
    if (node.type !== 'VariableDeclarator' || node.id.type !== 'Identifier' || !isCall(unwrap(node.init))) return;
    const chain = callChain(node.init), [first, second, third] = chain?.args || [];
    if (/Enum$/.test(chain?.name || '') && literal(first) && listed(second).length) tables.enums.set(`${path}\0${node.id.name}`, listed(second).length);
    if (!/table$/i.test(chain?.name || '') || !literal(first) || !second) return;
    const schema = isMember(chain.base.callee) ? project.declared(path).get(lastName(chain.base.callee.object)) : null;
    const prefix = schema && literal(callChain(schema.init)?.args[0]);
    const table = tables.define(prefix && prefix !== 'public' ? `${prefix}.${literal(first)}` : literal(first), { path, line: lineOf(node), style: 'drizzle', symbol: node.id.name,
      dialect: /^mysql/.test(chain.name) ? 'mysql' : /^sqlite/.test(chain.name) ? 'sqlite' : 'postgres' });
    tables.symbols.set(`${path}\0${node.id.name}`, table.id);
    for (const [prop, value] of properties(isFunction(unwrap(second)) ? returned(second) : second)) readColumn(table, prop, value);
    const extra = isFunction(unwrap(third)) ? returned(third) : unwrap(third);
    for (const item of extra?.type === 'ObjectExpression' ? properties(extra).values() : listed(extra)) readExtra(table, item);
  });

  // relations(users, ({ many, one }) => ({ posts: many(posts), team: one(teams, { fields: [users.teamId] }) }))
  walk(project.program(path), (node) => {
    if (!isCall(node) || nameOf(node.callee) !== 'relations' || node.arguments.length < 2) return;
    tables.pending.push(() => {
      const table = tables.tables.get(tables.symbols.get(symbol(nameOf(node.arguments[0]))));
      for (const [name, value] of properties(returned(node.arguments[1]))) {
        const call = unwrap(value), to = isCall(call) && tables.symbols.get(symbol(nameOf(call.arguments[0])));
        if (table && to) table.relations.set(name, { to, many: nameOf(call.callee) === 'many', columns: columnNames(listed(properties(call.arguments[1]).get('fields'))) });
      }
    });
  });
}

function readPrisma(tables, path, content) {
  const dialect = content.match(/datasource\s+\w+\s*\{[^}]*?provider\s*=\s*"(\w+)"/)?.[1];
  if (dialect) tables.dialect = dialect === 'postgresql' || dialect === 'cockroachdb' ? 'postgres' : dialect;
  for (const match of content.matchAll(/^[ \t]*enum\s+(\w+)\s*\{([\s\S]*?)^[ \t]*\}/gm)) {
    tables.enums.set(match[1], match[2].split('\n').filter((line) => /^\s*\w+/.test(line)).length);
  }
  const models = [...content.matchAll(/^[ \t]*model\s+(\w+)\s*\{([\s\S]*?)^[ \t]*\}/gm)];
  const ids = new Map(models.map((model) => [model[1], model[2].match(/@@map\(\s*(?:name:\s*)?"([^"]+)"/)?.[1] || model[1]]));
  for (const [index, id] of [...ids].entries()) {
    const [model, name] = id, start = lineAt(content, models[index].index);
    const table = tables.define(name, { path, line: start, style: 'prisma', model });
    tables.models.set(lowerFirst(model), name);
    const lines = models[index][2].split('\n');
    lines.forEach((text, offset) => {
      const field = text.match(/^\s*(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/);
      if (!field) return;
      const [, prop, type, many, , rules] = field, line = start + offset;
      if (ids.has(type)) {
        const owned = rules.match(/fields:\s*\[([^\]]*)\]/)?.[1].split(',').map((part) => part.trim());
        table.relations.set(prop, { to: ids.get(type), many: Boolean(many), columns: owned || [], name: rules.match(/@relation\(\s*(?:name:\s*)?"([^"]+)"/)?.[1] || '' });
        if (owned) tables.pending.push(() => tables.addForeignKey(table, { columns: owned.map((column) => columnOf(table, column) || column), to: ids.get(type), cascade: /onDelete:\s*Cascade/.test(rules) }));
        return;
      }
      const column = rules.match(/@map\(\s*(?:name:\s*)?"([^"]+)"/)?.[1] || prop;
      tables.addColumn(table, column, { type, values: type === 'Boolean' ? 2 : tables.enums.get(type) || 0, line, prop });
      if (/@id\b/.test(rules)) tables.addIndex(table, { columns: [column], primary: true, path, line });
      if (/@unique\b/.test(rules)) tables.addIndex(table, { columns: [column], unique: true, path, line });
    });
    lines.forEach((text, offset) => {
      const rule = text.match(/^\s*@@(id|unique|index)\(\s*(?:fields:\s*)?\[((?:[^\]"]|"[^"]*")*)\](.*)$/);
      if (!rule) return;
      const columns = rule[2].replace(/\([^)]*\)/g, '').split(',').map((part) => part.trim()).filter(Boolean).map((part) => columnOf(table, part) || part);
      tables.addIndex(table, { name: rule[3].match(/map:\s*"([^"]+)"/)?.[1] || '', columns, primary: rule[1] === 'id', unique: rule[1] === 'unique',
        method: (rule[3].match(/type:\s*(\w+)/)?.[1] || '').toLowerCase().replace('btree', ''), path, line: start + offset });
    });
  }
}

/** Mongoose: `new Schema({ email: { type: String, unique: true } })` and `schema.index({ userId: 1 })`. */
function readMongoose(tables, project, path) {
  const schemas = new Map();
  const schemaOf = (node) => {
    const value = unwrap(node);
    if (value?.type === 'NewExpression' && lastName(value.callee) === 'Schema') return { fields: value.arguments[0], options: value.arguments[1], line: lineOf(value), path };
    return value?.type === 'Identifier' ? schemas.get(value.name) : null;
  };
  function readFields(table, node, prefix = '') {
    for (const [name, value] of properties(node)) {
      const column = prefix + name, inner = unwrap(value), many = inner?.type === 'ArrayExpression';
      const rules = properties(many ? inner.elements[0] : inner), type = rules.get('type'), line = lineOf(value);
      if (rules.size && !type) { readFields(table, inner, `${column}.`); continue; }
      const kind = lastName(type || inner) || '';
      tables.addColumn(table, column, { type: kind, values: kind === 'Boolean' ? 2 : listed(rules.get('enum')).length, line, prop: column });
      if (isTrue(rules.get('unique'))) tables.addIndex(table, { columns: [column], unique: true, path, line });
      else if (rules.has('index')) tables.addIndex(table, { columns: [column], method: literal(rules.get('index')) || '', path, line });
      const ref = literal(rules.get('ref'));
      if (ref) tables.pending.push(() => {
        const to = tables.models.get(ref) || plural(ref.toLowerCase());
        table.relations.set(column, { to, many, columns: [column] });
        if (!many) tables.addForeignKey(table, { columns: [column], to, isLoose: true }); // MongoDB does not check it
      });
    }
  }
  function defineModel(name, node, options) {
    const schema = schemaOf(node);
    if (!name || !schema) return null;
    const id = literal(options) || literal(properties(schema.options).get('collection')) || plural(name.toLowerCase());
    const table = tables.define(id, { path, line: schema.line, style: 'mongoose', model: name, schema: node.type === 'Identifier' ? node.name : '' });
    tables.dialect = 'mongodb';
    tables.models.set(name, id);
    tables.addColumn(table, '_id', { type: 'ObjectId', line: schema.line, prop: 'id' });
    tables.addIndex(table, { columns: ['_id'], primary: true, path, line: schema.line });
    readFields(table, schema.fields);
    const stamps = unwrap(properties(schema.options).get('timestamps'));
    if (stamps && stamps.value !== false) for (const column of ['createdAt', 'updatedAt']) tables.addColumn(table, column, { type: 'Date', line: schema.line, prop: column });
    for (const call of schema.calls || []) {
      const rules = properties(call.arguments[1]);
      const fields = properties(call.arguments[0]), method = [...fields.values()].map(literal).find((kind) => typeof kind === 'string') || ''; // '2dsphere', 'text' or 'hashed'
      if (memberName(call.callee) === 'index') tables.addIndex(table, { columns: [...fields.keys()], method, unique: isTrue(rules.get('unique')), path, line: lineOf(call),
        where: rules.has('partialFilterExpression') ? conditionText(rules.get('partialFilterExpression'), 'some documents') : '' });
      const target = literal(rules.get('ref')), by = literal(rules.get('foreignField'));
      if (memberName(call.callee) === 'virtual' && target && by) table.relations.set(literal(call.arguments[0]), { to: tables.models.get(target) || plural(target.toLowerCase()), many: !isTrue(rules.get('justOne')), columns: [], by });
    }
    return id;
  }
  walk(project.program(path), (node) => {
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && schemaOf(node.init)) schemas.set(node.id.name, { ...schemaOf(node.init), calls: [] });
    if (isCall(node) && isMember(node.callee) && ['index', 'virtual'].includes(memberName(node.callee))) schemas.get(nameOf(node.callee.object))?.calls?.push(node);
  });
  walk(project.program(path), (node) => {
    if (isCall(node) && lastName(node.callee) === 'model' && node.arguments.length > 1) defineModel(literal(node.arguments[0]), node.arguments[1], node.arguments[2]);
  });
}

/** What a partial index covers, as SQL: `{ isDeleted: false }` becomes `isDeleted = false`. Anything else is `other`. */
function conditionText(node, other) {
  const parts = [...properties(node)].map(([name, value]) => {
    const rules = [...properties(value)], [rule, inner] = rules[0] || [null, unwrap(value)], said = unwrap(inner);
    if (rules.length > 1 || (rule && !/^\$(?:eq|exists)$/.test(rule))) return null;
    if (rule === '$exists') return isTrue(said) ? `${name} is not null` : null;
    return !/^(?:String|Numeric|Boolean)Literal$/.test(said?.type) || /'/.test(said.value) ? null : `${name} = ${said.type === 'StringLiteral' ? `'${said.value}'` : said.value}`;
  });
  return parts.length && parts.every(Boolean) ? parts.join(' and ') : other;
}

/** Sequelize: `sequelize.define('User', { … }, { indexes })` and `User.init({ … }, { sequelize })`. */
function readSequelize(tables, project, path) {
  walk(project.program(path), (node) => {
    if (!isCall(node) || !isMember(node.callee)) return;
    const method = memberName(node.callee), isDefine = method === 'define' && literal(node.arguments[0]);
    if (!isDefine && !(method === 'init' && node.arguments.length === 2 && properties(node.arguments[1]).has('sequelize'))) {
      const owner = nameOf(node.callee.object), to = nameOf(node.arguments[0]);
      if (/^(?:hasMany|hasOne|belongsTo|belongsToMany)$/.test(method || '') && owner && to) tables.pending.push(() => relate(owner, to, method, properties(node.arguments[1])));
      return;
    }
    const name = isDefine || literal(properties(node.arguments[1]).get('modelName')) || nameOf(node.callee.object);
    const fields = properties(node.arguments[isDefine ? 1 : 0]), options = properties(node.arguments[isDefine ? 2 : 1]);
    const table = tables.define(literal(options.get('tableName')) || (isTrue(options.get('freezeTableName')) ? name : plural(name)), { path, line: lineOf(node), style: 'sequelize', model: name });
    tables.models.set(name, table.id);
    if (![...fields.values()].some((value) => isTrue(properties(value).get('primaryKey')))) {
      tables.addColumn(table, 'id', { type: 'integer', line: table.line, prop: 'id' });
      tables.addIndex(table, { columns: ['id'], primary: true, path, line: table.line });
    }
    for (const [prop, value] of fields) {
      const rules = properties(value), type = unwrap(rules.get('type') || value), line = lineOf(value), column = literal(rules.get('field')) || prop;
      const kind = lastName(isCall(type) ? type.callee : type) || '';
      tables.addColumn(table, column, { type: kind.toLowerCase(), values: kind === 'BOOLEAN' ? 2 : kind === 'ENUM' && isCall(type) ? listed(type.arguments[0]).length || type.arguments.length : 0, line, prop });
      if (isTrue(rules.get('primaryKey'))) tables.addIndex(table, { columns: [column], primary: true, path, line });
      if (rules.has('unique') && unwrap(rules.get('unique'))?.value !== false) tables.addIndex(table, { columns: [column], unique: true, path, line });
      const to = lastName(properties(rules.get('references')).get('model')) || literal(properties(rules.get('references')).get('model'));
      if (to) tables.pending.push(() => tables.addForeignKey(table, { columns: [column], to: tables.models.get(to) || tables.findModel(to)?.id }));
    }
    for (const item of listed(options.get('indexes'))) {
      const rules = properties(item);
      const columns = listed(rules.get('fields')).map((field) => plainText(field) || plainText(properties(field).get('name'))).filter(Boolean).map((column) => columnOf(table, column) || column);
      tables.addIndex(table, { name: literal(rules.get('name')) || '', columns, unique: isTrue(rules.get('unique')), method: (literal(rules.get('using')) || '').toLowerCase().replace('btree', ''), path, line: lineOf(item),
        where: rules.has('where') ? conditionText(rules.get('where'), 'some rows') : '' });
    }
  });
  function relate(owner, to, method, options) {
    const table = tables.tables.get(tables.models.get(owner)), other = tables.tables.get(tables.models.get(to));
    if (!table || !other) return;
    const [child, parent] = method === 'belongsTo' ? [table, other] : [other, table];
    const as = literal(options.get('as')) || lowerFirst(method === 'hasMany' || method === 'belongsToMany' ? plural(to) : to);
    if (method === 'belongsToMany') { table.relations.set(as, { to: other.id, many: true, columns: [], through: true }); return; }
    const prop = literal(options.get('foreignKey')) || `${lowerFirst(parent.model || parent.name)}Id`, column = columnOf(child, prop) || prop;
    tables.addColumn(child, column, { line: child.line, prop });
    tables.addForeignKey(child, { columns: [column], to: parent.id });
    table.relations.set(as, { to: other.id, many: method === 'hasMany', columns: method === 'belongsTo' ? [column] : [], by: method === 'belongsTo' ? '' : column });
  }
}

/** TypeORM: classes marked `@Entity()`. */
function readTypeorm(tables, project, path) {
  walk(project.program(path), (node) => {
    if (node.type !== 'ClassDeclaration' || !node.id) return;
    const marks = (item) => new Map((item.decorators || []).map(({ expression }) => [lastName(expression.callee || expression), expression.arguments || []]));
    const own = marks(node), entity = own.get('Entity');
    if (!entity) return;
    const table = tables.define(literal(entity[0]) || literal(properties(entity[0]).get('name')) || node.id.name.replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase(),
      { path, line: lineOf(node), style: 'typeorm', model: node.id.name });
    tables.models.set(node.id.name, table.id);
    tables.symbols.set(`${path}\0${node.id.name}`, table.id);
    for (const item of node.body.body) {
      const found = marks(item), prop = item.key && keyName(item), line = lineOf(item);
      if (!prop || !found.size) continue;
      const relation = ['ManyToOne', 'OneToOne', 'OneToMany', 'ManyToMany'].find((name) => found.has(name));
      if (relation) {
        const to = lastName(returned(found.get(relation)[0])), joined = found.get('JoinColumn');
        const column = literal(properties(joined?.[0]).get('name')) || `${prop}Id`, owns = relation === 'ManyToOne' || (relation === 'OneToOne' && joined);
        const by = isFunction(found.get(relation)[1]) && isMember(returned(found.get(relation)[1])) ? memberName(returned(found.get(relation)[1])) : '';
        if (owns) {
          tables.addColumn(table, column, { line, prop });
          table.props.set(`${prop}Id`, column);
          if (relation === 'OneToOne') tables.addIndex(table, { columns: [column], unique: true, path, line });
          else if (found.has('Index')) tables.addIndex(table, { columns: [column], path, line });
        }
        tables.pending.push(() => {
          const target = tables.models.get(to);
          const rules = properties(found.get(relation).find((arg) => arg.type === 'ObjectExpression'));
          if (owns) tables.addForeignKey(table, { columns: [column], to: target, cascade: literal(rules.get('onDelete'))?.toUpperCase() === 'CASCADE' });
          if (target) table.relations.set(prop, { to: target, many: /Many$/.test(relation), columns: owns ? [column] : [], through: relation === 'ManyToMany', by: owns ? '' : tables.tables.get(target)?.props.get(by) || '' });
        });
        continue;
      }
      const kind = [...found.keys()].find((name) => /Column$|^(?:PrimaryColumn|ObjectIdColumn)$/.test(name || ''));
      if (!kind) continue;
      const args = found.get(kind), rules = properties(args.find((arg) => arg.type === 'ObjectExpression')), column = literal(rules.get('name')) || prop;
      const type = literal(args[0]) || literal(rules.get('type')) || item.typeAnnotation?.typeAnnotation?.type?.replace(/^TS|Keyword$/g, '').toLowerCase() || '';
      tables.addColumn(table, column, { type, values: /^bool/.test(type) ? 2 : listed(rules.get('enum')).length, line, prop });
      if (/^Primary/.test(kind) || kind === 'ObjectIdColumn') tables.addIndex(table, { columns: [column], primary: true, path, line });
      else if (isTrue(rules.get('unique'))) tables.addIndex(table, { columns: [column], unique: true, path, line });
      if (found.has('Index')) tables.addIndex(table, { columns: [column], unique: isTrue(properties(found.get('Index').at(-1)).get('unique')), where: literal(properties(found.get('Index').at(-1)).get('where')) || '', path, line });
    }
    for (const mark of node.decorators || []) {
      const name = lastName(mark.expression.callee), args = mark.expression.arguments || [];
      if (name !== 'Index' && name !== 'Unique') continue;
      const columns = listed(args.find((arg) => arg.type === 'ArrayExpression')).map(plainText).map((column) => columnOf(table, column) || column);
      tables.addIndex(table, { name: literal(args[0]) || '', columns, unique: name === 'Unique' || isTrue(properties(args.at(-1)).get('unique')), where: literal(properties(args.at(-1)).get('where')) || '', path, line: lineOf(mark) });
    }
  });
}

const RUNS = '(?:exec|query|run|raw|unsafe|execute\\w*|prepare|batch|sql)';

/** SQL that a script runs to create its tables, such as db.exec(`CREATE TABLE …`). Sample text is left alone. */
function readSqlInCode(tables, project, path) {
  const creates = (node) => {
    const text = node?.type === 'TemplateLiteral' ? node.quasis.map((part) => part.value.cooked ?? '').join(' ') : literal(node) || '';
    return /\bcreate\s+(?:table|(?:unique\s+)?index)\b/i.test(text) ? text : '';
  };
  const apply = (node) => { const text = creates(node); if (text) applySql(tables, text, { path, line: lineOf(node) }); };
  const isRun = (name) => [...project.contents].some(([file, content]) => (file === path || content.includes(name)) && new RegExp(`\\b${RUNS}\\s*\\(\\s*(?:\\w+\\.)*${name}\\b`).test(content));
  walk(project.program(path), (node) => {
    if (isCall(node) && new RegExp(`^${RUNS}$`).test(lastName(node.callee) || '')) for (const arg of node.arguments) for (const item of [unwrap(arg), ...listed(arg)]) apply(item);
    else if (node.type === 'TaggedTemplateExpression') apply(node.quasi);
    else if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && creates(unwrap(node.init)) && isRun(node.id.name)) apply(unwrap(node.init));
    else if (node.type === 'ObjectProperty' && /^(?:sql|up|query|statements?)$/.test(keyName(node) || '')) for (const item of [unwrap(node.value), ...listed(node.value)]) apply(item);
  });
}

/** Knex migrations: `knex.schema.createTable('users', (t) => { t.string('email').unique(); })`. */
function readKnexMigration(tables, project, path) {
  walk(project.program(path), (node) => {
    if (!isCall(node) || !isMember(node.callee) || !/^(?:createTable|createTableIfNotExists|alterTable|table)$/.test(memberName(node.callee) || '')) return;
    const id = literal(node.arguments[0]), body = unwrap(node.arguments[1]);
    if (!id || !isFunction(body)) return;
    const builder = nameOf(body.params[0]), table = tables.tables.get(id) || tables.define(id, { path, line: lineOf(node), style: 'knex' });
    walk(body.body, (statement) => {
      const chain = statement.type === 'ExpressionStatement' ? callChain(statement.expression) : null;
      if (!chain || nameOf(chain.base.callee.object) !== builder) return;
      const line = lineOf(statement), has = (name) => chain.calls.find((call) => call.name === name), first = chain.args[0];
      const columns = listed(first).length ? listed(first).map(literal).filter(Boolean) : [literal(first)].filter(Boolean);
      if (chain.name === 'unique' || chain.name === 'primary' || chain.name === 'index') { tables.addIndex(table, { columns, unique: chain.name === 'unique', primary: chain.name === 'primary', path, line }); return; }
      if (chain.name === 'foreign') { addKey(has, columns); return; }
      if (/^(?:drop|rename)/.test(chain.name)) { if (chain.name === 'dropColumn') table.columns.delete(columns[0]); return; }
      if (chain.name === 'timestamps') { for (const column of ['created_at', 'updated_at']) tables.addColumn(table, column, { type: 'timestamp', line }); return; }
      const column = columns[0] || (/^(?:bigI|i)ncrements$/.test(chain.name) ? 'id' : '');
      if (!column) return;
      tables.addColumn(table, column, { type: chain.name, values: chain.name === 'boolean' ? 2 : chain.name.startsWith('enu') ? listed(chain.args[1]).length : 0, line });
      if (/increments$/i.test(chain.name) || has('primary')) tables.addIndex(table, { columns: [column], primary: true, path, line });
      if (has('unique')) tables.addIndex(table, { columns: [column], unique: true, path, line });
      if (has('index')) tables.addIndex(table, { columns: [column], path, line });
      addKey(has, [column]);
    });
    function addKey(has, columns) {
      const [name, schema] = [literal(has('references')?.args[0]), literal(has('inTable')?.args[0])], to = schema || name?.split('.').slice(0, -1).join('.');
      if (to) tables.addForeignKey(table, { columns, to, cascade: literal(has('onDelete')?.args[0])?.toUpperCase() === 'CASCADE' });
    }
  });
}

const DRIVERS = [['postgres', /^(?:pg|postgres|pg-promise|@neondatabase\/|@vercel\/postgres|@supabase\/)/], ['mysql', /^(?:mysql2?|mariadb|@planetscale\/)/],
  ['sqlite', /^(?:better-sqlite3|sqlite3?|@libsql\/|expo-sqlite|bun:sqlite)/], ['mongodb', /^(?:mongoose|mongodb)$/]];

/** The database a project talks to, going by the driver it installs. */
function installedDatabase(contents) {
  const names = [...contents].filter(([path]) => /(?:^|\/)package\.json$/.test(path))
    .flatMap(([, content]) => [...content.matchAll(/"([^"]+)"\s*:\s*"[~^<>=\d*wl][^"]*"/g)].map((match) => match[1]));
  const found = DRIVERS.find(([, driver]) => names.some((name) => driver.test(name)))?.[0];
  // Cloudflare D1 is SQLite and needs no package.
  return found || ([...contents.values()].some((content) => /\bD1Database\b|\bd1_databases\b/.test(content)) ? 'sqlite' : undefined);
}

export function readTables(project, isTest = () => false) {
  const tables = createTables(), paths = [...project.contents.keys()].sort();
  for (const path of paths.filter((p) => /\.sql$/i.test(p) && !isRollbackFile(p) && !isTest(p))) {
    const sql = withoutRollbacks(project.contents.get(path));
    if (/\bcreate\b|\balter\b|\bdrop\b/i.test(sql)) applySql(tables, sql, { path });
    if (/`\w+`|\bengine\s*=|\bauto_increment\b/i.test(sql)) tables.dialect ||= 'mysql';
    else if (/\bautoincrement\b/i.test(sql)) tables.dialect ||= 'sqlite';
  }
  for (const path of paths.filter((p) => /\.prisma$/i.test(p))) readPrisma(tables, path, project.contents.get(path));
  for (const path of paths) {
    const content = project.contents.get(path);
    if (isTest(path) || !/\.[cm]?[jt]sx?$/i.test(path) || !DEFINES.test(content) || !project.program(path)) continue;
    if (/create\s+(?:table|unique|index)\b/i.test(content)) readSqlInCode(tables, project, path);
    if (/[tT]able(?:Creator)?\s*\(/.test(content) && /drizzle-orm|\breferences\(|[a-z]Table\s*\(\s*['"`]/.test(content)) readDrizzle(tables, project, path);
    if (/\b(?:createTable|alterTable)\s*\(|schema\s*\.\s*table\s*\(/.test(content) && !/drizzle-orm/.test(content)) readKnexMigration(tables, project, path);
    if (/mongoose|\bSchema\b/.test(content)) readMongoose(tables, project, path);
    if (/sequelize/i.test(content)) readSequelize(tables, project, path);
    if (/@Entity\b/.test(content)) readTypeorm(tables, project, path);
  }
  for (const finish of tables.pending) finish();
  tables.dialect ||= [...tables.tables.values()].find((table) => table.dialect)?.dialect || installedDatabase(project.contents) || 'postgres';
  // MySQL adds an index to every foreign key by itself. PostgreSQL and SQLite do not.
  if (/^(?:mysql|mariadb)$/.test(tables.dialect)) {
    for (const table of tables.tables.values()) for (const key of table.foreignKeys) {
      if (!table.indexes.some((index) => key.columns.every((column, i) => index.columns[i] === column))) tables.addIndex(table, { columns: key.columns, path: table.path, line: table.line });
    }
  }
  return tables;
}
