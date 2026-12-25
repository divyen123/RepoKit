import { builder } from './builders.js';
import { objectFilter, relationJoin } from './filters.js';
import { cutOf, groupPart, newQuery } from './sql.js';
import { columnOf, plural } from './tables.js';
import { lastOf, limitOf, NONE, plain, unknown } from './values.js';

// Recognises queries that take their options as an object: Prisma, Mongoose, the MongoDB driver, Sequelize
// and TypeORM repositories.

const PRISMA = /^(?:find(?:Many|First|Unique)(?:OrThrow)?|create(?:Many(?:AndReturn)?)?|update(?:Many(?:AndReturn)?)?|upsert|delete(?:Many)?|aggregate|groupBy|count)$/;
const MONGO = /^(?:find|findOne|findById|findOneAnd(?:Update|Delete|Replace|Remove)|findByIdAnd(?:Update|Delete|Remove)|countDocuments|count|estimatedDocumentCount|exists|distinct|aggregate|create|insertOne|insertMany|updateOne|updateMany|replaceOne|deleteOne|deleteMany|bulkWrite)$/;
const SEQUELIZE = /^(?:findAll|findOne|findByPk|findAndCountAll|findOrCreate|findCreateFind|count|create|bulkCreate|update|upsert|destroy|increment|decrement|max|min|sum|aggregate)$/;
const TYPEORM = /^(?:find|findBy|findOne|findOneBy|findOneOrFail|findOneByOrFail|findOneById|findByIds|findAndCount|findAndCountBy|count|countBy|exists?|existsBy|insert|save|create|update|upsert|delete|softDelete|restore|remove|softRemove|sum|average|minimum|maximum|createQueryBuilder|query)$/;
const DEFAULT_KEY = { mongoose: '_id' };
/** MongoDB's functions that take a piece out of a date. */
const PIECES = { $year: 'year', $month: 'month of the year', $week: 'week of the year', $isoWeek: 'week of the year', $dayOfMonth: 'day of the month', $dayOfWeek: 'weekday', $isoDayOfWeek: 'weekday', $dayOfYear: 'day', $hour: 'hour of the day', $cond: 'case', $switch: 'case' };

export function createFinders({ tables, changeBuilder }) {
  const table = (id) => tables.tables.get(id);
  const primary = (id, style) => table(id)?.indexes.find((index) => index.primary)?.columns || [DEFAULT_KEY[style] || 'id'];
  const context = (id, key = id) => ({ table: table(id), key, tables });
  const byKey = (id, style, value) => (value?.kind === 'object' ? objectFilter(value, context(id)) : { key: id, column: primary(id, style)[0], op: 'eq' });
  const props = (value) => (value?.kind === 'object' ? value.props : new Map());
  const once = (query, style, at, more = {}) => builder(query, style, at, { shape: 'one', ...more });

  function query(action, id, filter, more = {}) {
    return newQuery(action, { relations: [{ key: id, table: id }], filter: filter ? [filter] : [], ...more });
  }

  /** `'status'` or `['status', 'type']` as the parts of a group. */
  const namedParts = (id, value) => (value?.items || [value]).filter(Boolean).map((item) => groupPart({ key: id, column: plain(item) }));

  /** `{ createdAt: 'desc' }`, `[{ a: 1 }, { b: -1 }]`, `[['createdAt', 'DESC']]` or `'-createdAt name'`. */
  function orderOf(value, id) {
    if (!value || value.kind === 'none') return [];
    if (value.kind === 'text') return value.text.split(/[\s,]+/).filter((word) => word && !/^(?:asc|desc)$/i.test(word)).map((word) => ({ key: id, column: word.replace(/^-/, ''), desc: word.startsWith('-') || /\bdesc\b/i.test(value.text) }));
    if (value.kind === 'list') {
      const items = value.items || [], isPair = items.length > 1 && items.every((item) => item.kind === 'text') && /^(?:asc|desc)/i.test(items.at(-1).text);
      if (isPair) return [{ key: id, column: items.at(-2).text, desc: /^desc/i.test(items.at(-1).text) }];
      return items.flatMap((item) => orderOf(item, id));
    }
    if (value.kind !== 'object') return [{ key: null, column: null, ...(/^rand(?:om)?$/i.test(lastOf(value)) ? { random: true } : { chosen: true }) }];
    return [...value.props].map(([name, way]) => {
      if (way.kind === 'object' && !way.props.has('sort')) return { key: null, column: null, related: table(id)?.relations.get(name)?.to || name }; // sorted by a related table
      const how = way.kind === 'object' ? way.props.get('sort') : way;
      return { key: id, column: name, desc: how?.kind === 'number' ? how.value < 0 : /desc|^-1$/i.test(plain(how) || '') };
    });
  }

  /** Related rows that come with each result, from `include`, `select`, `relations`, `with` or `populate`. */
  function include(id, name, options = new Map(), more = {}) {
    const owner = table(id), relation = owner?.relations.get(name), to = relation?.to;
    if (!relation) return null;
    return { name, table: to, ...relationJoin(tables, owner, relation), many: relation.many, limit: limitOf(options.get('limit') || options.get('take')),
      include: nested(to, options), ...more };
  }
  function nested(id, options) {
    const found = [];
    for (const key of ['include', 'select', 'relations']) {
      const value = options.get(key), more = key === 'relations' ? { joined: true } : {}; // TypeORM joins them into the same query
      if (value?.kind === 'list') for (const item of value.items || []) { const entry = include(id, (plain(item) || '').split('.')[0], new Map(), more); if (entry) found.push(entry); }
      if (value?.kind !== 'object') continue;
      for (const [name, item] of value.props) {
        if (item.kind === 'none' || item.text === 'false') continue;
        if (name === '_count') { // Prisma counts related rows for every result
          for (const counted of props(props(item).get('select')).keys()) { const entry = include(id, counted, new Map(), { count: true, limit: null }); if (entry) found.push(entry); }
          continue;
        }
        const entry = include(id, name, key === 'relations' ? new Map([['relations', item]]) : props(item), more);
        if (entry) found.push(entry);
      }
    }
    return found;
  }

  // --- Prisma ---

  function prisma(target, name, args, at) {
    if (!PRISMA.test(name) || (target.names || []).length < 2) return undefined;
    const model = lastOf(target), known = tables.models.get(model);
    if (!(known && table(known)?.style === 'prisma') && !/prisma/i.test(target.names.join(' '))) return undefined;
    const id = known || model, options = props(args[0]), where = options.get('where');
    const filter = where ? objectFilter(where, context(id)) : null, action = name.match(/^(find|create|update|upsert|delete|aggregate|groupBy|count)/)[1];
    if (action === 'create') return once(query('insert', id, null, { nested: options.size }), 'prisma', at);
    if (action === 'upsert') return once(query('update', id, filter, { conflict: true }), 'prisma', at);
    if (action === 'update' || action === 'delete') return builder(query(action, id, filter), 'prisma', at, /Many/.test(name) ? {} : { shape: 'one' });
    if (action === 'count' || action === 'aggregate') return once(query('read', id, filter, { aggregate: { fn: 'count', one: true } }), 'prisma', at);
    if (action === 'groupBy') return builder(query('read', id, filter, { aggregate: { fn: 'count' }, group: namedParts(id, options.get('by')), limit: limitOf(options.get('take')) }), 'prisma', at);
    const found = query('read', id, filter, { order: orderOf(options.get('orderBy'), id), limit: limitOf(options.get('take')), offset: limitOf(options.get('skip')), include: nested(id, options),
      distinct: options.has('distinct'), ...(options.has('distinct') ? { each: namedParts(id, options.get('distinct')) } : {}), wide: !options.has('select') });
    const cursor = options.get('cursor');
    if (cursor && cursor.kind !== 'none' && !cursor.optional) {
      const column = columnOf(table(id), [...props(cursor).keys()][0]) || primary(id)[0];
      found.filter.push({ key: id, column, op: 'range', whole: true });
      found.offset = null; // `skip: 1` only steps over the cursor itself
      if (!found.order.length) found.order = [{ key: id, column, desc: false }];
    }
    if (!name.startsWith('findMany')) found.limit = { n: 1 };
    return builder(found, 'prisma', at, name.startsWith('findMany') ? {} : { shape: 'one' });
  }

  // --- Mongoose and the MongoDB driver ---

  function mongo(id, name, args, at, style) {
    if (!MONGO.test(name)) return undefined;
    const [first, second, third] = args, asFilter = (value) => (value ? objectFilter(value, context(id)) : null);
    if (name === 'estimatedDocumentCount') return unknown();
    if (/^(?:create|insert|bulkWrite)/.test(name)) return once(query('insert', id), style, at);
    if (/^findById/.test(name)) return once(query(name === 'findById' ? 'read' : /Delete|Remove/.test(name) ? 'delete' : 'update', id, { key: id, column: '_id', op: 'eq' }, { limit: { n: 1 } }), style, at);
    if (/^count/.test(name)) return once(query('read', id, asFilter(first), { aggregate: { fn: 'count', one: true } }), style, at);
    if (name === 'distinct') return builder(query('read', id, asFilter(second), { distinct: true, each: namedParts(id, first) }), style, at);
    if (name === 'aggregate') return pipeline(id, first?.items || [], style, at);
    const action = /^(?:update|replace)|AndUpdate|AndReplace/.test(name) ? 'update' : /^delete|AndDelete|AndRemove/.test(name) ? 'delete' : 'read';
    const single = /One|exists/.test(name), options = props(action === 'read' ? third || second : third);
    const found = query(action, id, asFilter(first), { limit: single ? { n: 1 } : limitOf(options.get('limit')), offset: limitOf(options.get('skip')), order: orderOf(options.get('sort'), id), wide: true });
    return builder(found, style, at, single ? { shape: 'one' } : {});
  }

  /** What $group makes one group of: `'$status'`, `{ $dateToString: … }` or an object with several such parts. */
  function groupKeys(value, id) {
    const path = plain(value);
    if (path?.startsWith('$')) return [{ key: id, column: columnOf(table(id), path.slice(1)) || path.slice(1) }];
    if (value?.kind === 'list') return (value.items || []).flatMap((item) => groupKeys(item, id)).filter((part) => part.column).slice(0, 1);
    if (value?.kind !== 'object') return [{ key: id, column: null }];
    return [...value.props].flatMap(([name, item]) => {
      if (!name.startsWith('$')) return groupKeys(item, id);
      const options = props(item), [part = { key: id, column: null }] = groupKeys(options.get('date') || options.get('input') || item, id);
      const cut = name === '$dateToString' ? cutOf(`strftime('${plain(options.get('format')) || '%Y-%m-%d'}')`) : name === '$dateTrunc' ? plain(options.get('unit')) : PIECES[name];
      return [{ ...part, ...(cut ? { cut } : {}) }];
    });
  }

  /** An aggregation pipeline, as far as it changes how many documents are read. */
  function pipeline(id, stages, style, at) {
    const found = query('read', id);
    let isOpen = true; // Only the stages before a $group or $unwind can use an index.
    for (const stage of stages) for (const [name, value] of props(stage)) {
      if (name === '$match' && isOpen) { const node = objectFilter(value, context(id)); if (node) found.filter.push(node); }
      else if (name === '$sort' && isOpen) found.order = orderOf(value, id);
      else if (name === '$sample') Object.assign(found, { limit: limitOf(props(value).get('size')), order: found.filter.length ? [{ key: null, column: null, random: true }] : [] }); // picks without reading everything
      else if (name === '$vectorSearch' || name === '$geoNear') { // both need an index of their own to run at all
        found.order = [{ key: id, column: plain(props(value).get('path') || props(value).get('key')), near: true, sure: true }];
        if (props(value).has('limit')) found.limit = limitOf(props(value).get('limit'));
      } else if (name === '$search') found.filter.push({ key: id, column: null, op: 'search', how: 'text', sure: true });
      else if (name === '$limit') found.limit = limitOf(value);
      else if (name === '$skip') found.offset = limitOf(value);
      else if (name === '$count') { found.aggregate = { fn: 'count', one: true }; isOpen = false; }
      else if (name === '$group' || name === '$sortByCount') {
        const by = name === '$group' ? props(value).get('_id') : value, one = by?.kind === 'none';
        Object.assign(found, { aggregate: { fn: 'count', one }, group: one ? null : groupKeys(by, id), limit: null });
        isOpen = false;
      }
      else if (name === '$unwind' || name === '$facet') isOpen = false;
      else if (name === '$lookup') {
        const options = props(value), to = plain(options.get('from'));
        if (to) found.include.push({ name: plain(options.get('as')) || to, table: tables.find(to)?.id || to, child: plain(options.get('foreignField')) || '_id', parent: plain(options.get('localField')) || '_id', many: true, perRow: true, limit: null, include: [] });
      }
    }
    return builder(found, style, at);
  }

  /** The steps after `User.find(…)`: sort, limit, skip, populate and so on. */
  function mongoStep(value, name, args) {
    const [first] = args, id = value.query.relations[0]?.table;
    if (name === 'sort') return changeBuilder(value, { order: orderOf(first, id) });
    if (name === 'populate') {
      const names = first?.kind === 'text' ? first.text.split(/\s+/) : (first?.items || [first]).map((item) => plain(props(item).get('path')) || plain(item));
      return changeBuilder(value, { include: [...value.query.include, ...names.map((item) => item && include(id, item)).filter(Boolean)] });
    }
    if (name === 'where' && first?.kind === 'text') return { ...value, waiting: first.text };
    if (value.waiting) { const { waiting, ...rest } = value; return changeBuilder(rest, { filter: [...value.query.filter, { key: id, column: waiting, op: name === 'in' ? 'in' : name === 'equals' ? 'eq' : 'range' }] }); }
    if (/^count(?:Documents)?$/.test(name)) return changeBuilder({ ...value, shape: 'one' }, { aggregate: { fn: 'count', one: true }, limit: null, order: [] });
    if (['lean', 'select', 'project', 'exec', 'toArray', 'orFail', 'session', 'cursor', 'cache', 'hint', 'collation', 'batchSize', 'read', 'maxTimeMS', 'allowDiskUse', 'setOptions', 'next', 'stream', 'comment'].includes(name)) return value;
    return undefined;
  }

  // --- Sequelize ---

  function sequelizeIncludes(id, value) {
    return (value?.items || (value ? [value] : [])).flatMap((item) => {
      const options = props(item), model = item.kind === 'object' ? options.get('model') : item, as = plain(options.get('as')) || plain(options.get('association')) || plain(item);
      const target = model && (model.table || tables.models.get(lastOf(model) || model.name)), owner = table(id);
      const name = as || [...(owner?.relations || [])].find(([, relation]) => relation.to === target)?.[0];
      const entry = name && include(id, name, new Map(), { joined: true });
      return entry ? [{ ...entry, include: sequelizeIncludes(entry.table, options.get('include')) }] : [];
    });
  }
  function sequelize(id, name, args, at) {
    if (!SEQUELIZE.test(name)) return undefined;
    const [first, second] = args, options = props(/^(?:update|findByPk|create|bulkCreate|increment|decrement|max|min|sum)$/.test(name) ? second : first);
    const where = options.get('where'), filter = where ? objectFilter(where, context(id)) : null;
    if (/^(?:create|bulkCreate)$/.test(name)) return once(query('insert', id), 'sequelize', at);
    if (name === 'upsert' || /^find.*Create/.test(name)) return once(query('update', id, filter, { conflict: true }), 'sequelize', at);
    if (/^(?:count|max|min|sum|aggregate)$/.test(name)) return once(query('read', id, filter, { aggregate: { fn: name === 'aggregate' ? 'count' : name, column: columnOf(table(id), plain(first)), one: !options.has('group') } }), 'sequelize', at);
    if (/^(?:update|increment|decrement|destroy)$/.test(name)) return builder(query(name === 'destroy' ? 'delete' : 'update', id, filter, { limit: limitOf(options.get('limit')) }), 'sequelize', at);
    const found = query('read', id, name === 'findByPk' ? byKey(id, 'sequelize', first) : filter, { order: orderOf(options.get('order'), id), limit: name === 'findOne' || name === 'findByPk' ? { n: 1 } : limitOf(options.get('limit')),
      offset: limitOf(options.get('offset')), include: sequelizeIncludes(id, options.get('include')), wide: !options.has('attributes') });
    if (options.has('group')) found.group = namedParts(id, options.get('group'));
    return builder(found, 'sequelize', at, name === 'findAndCountAll' ? { counted: true, shape: 'counted' } : found.limit?.n === 1 ? { shape: 'one' } : {});
  }

  // --- TypeORM repositories ---

  function typeorm(id, name, args, at) {
    if (!TYPEORM.test(name)) return undefined;
    const [first] = args, isBy = /By(?:OrFail)?$/.test(name), options = props(first);
    if (name === 'createQueryBuilder') return builder(newQuery('read', { relations: [{ key: plain(first) || table(id)?.model || id, table: id }] }), 'typeorm', at);
    if (name === 'create') return unknown();
    if (/^(?:insert|save|upsert)$/.test(name)) return once(query('insert', id, null, name === 'insert' ? {} : { conflict: true }), 'typeorm', at);
    if (/^(?:update|delete|softDelete|restore|remove|softRemove)$/.test(name)) return builder(query(/^(?:update|restore)$/.test(name) ? 'update' : 'delete', id, /remove/i.test(name) ? byKey(id, 'typeorm') : byKey(id, 'typeorm', first)), 'typeorm', at);
    const where = isBy ? first : options.get('where') || (options.size && ![...options.keys()].some((key) => ['relations', 'order', 'take', 'skip', 'select', 'cache', 'loadEagerRelations', 'withDeleted'].includes(key)) ? first : null);
    const filter = name === 'findByIds' ? { key: id, column: primary(id)[0], op: 'in', size: first?.size } : name === 'findOneById' ? byKey(id, 'typeorm') : where ? objectFilter(where, context(id)) : null;
    if (/^(?:count|countBy|sum|average|minimum|maximum)$/.test(name)) return once(query('read', id, filter, { aggregate: { fn: 'count', one: true } }), 'typeorm', at);
    const single = /One|exist/.test(name);
    const found = query('read', id, filter, { order: orderOf(options.get('order'), id), limit: single ? { n: 1 } : limitOf(options.get('take')), offset: limitOf(options.get('skip')), include: nested(id, new Map([['relations', options.get('relations')]])), wide: true });
    return builder(found, 'typeorm', at, /AndCount/.test(name) ? { counted: true, shape: 'pair' } : single ? { shape: 'one' } : {});
  }

  /** The table behind `User`, `this.userModel`, `usersRepository` or `db.collection('users')`. */
  function modelOf(target) {
    if (target.kind === 'model') return target;
    const name = target.kind === 'class' ? target.name : lastOf(target);
    if (!name || !['unknown', 'external', 'class', 'table'].includes(target.kind)) return null;
    const id = target.kind === 'table' ? target.id : tables.models.get(name), style = table(id)?.style;
    if (id && ['mongoose', 'sequelize', 'typeorm'].includes(style)) return { kind: 'model', style, table: id };
    const base = name.replace(/(?:Repository|Repo|Model|Collection)$/, '');
    const other = base && base !== name ? tables.findModel(base) : null;
    return other && ['mongoose', 'sequelize', 'typeorm'].includes(other.style) ? { kind: 'model', style: other.style, table: other.id } : null;
  }

  /** `mongoose.model('User')`, `getRepository(User)`, `db.collection('users')` and `sequelize.define('User')`. */
  function modelCall(name, args) {
    const [first] = args, given = plain(first);
    if ((name === 'model' || name === 'define') && given) {
      const id = tables.models.get(given);
      if (id && table(id)) return { kind: 'model', style: table(id).style, table: id };
      return name === 'model' ? { kind: 'model', style: 'mongoose', table: plural(given.toLowerCase()) } : undefined;
    }
    if (name === 'collection' && given) return { kind: 'model', style: 'mongoose', table: tables.find(given)?.id || given };
    if (/^get(?:Mongo|Tree|Custom)?Repository$/.test(name) && first) return modelOf(first) || undefined;
    return undefined;
  }

  /** `given` is the table of a row that is handed over, as in manager.save(user). */
  function read({ target, name, args, at, given }) {
    if (target.kind === 'query' && target.style === 'mongoose') return mongoStep(target, name, args);
    const found = prisma(target, name, args, at);
    if (found) return found;
    const model = modelOf(target);
    if (!model) {
      // TypeORM's entity manager takes the entity first, whatever the manager is called: em.find(User, { … }).
      const id = given && (target.isConnection || /(?:manager|^em)$/i.test(lastOf(target))) ? given : args[0] && modelOf(args[0])?.table;
      return (id && table(id)?.style === 'typeorm' && typeorm(id, name, args.slice(1), at)) || modelCall(name, args);
    }
    if (model.style === 'mongoose') return mongo(model.table, name, args, at, 'mongoose');
    return model.style === 'sequelize' ? sequelize(model.table, name, args, at) : typeorm(model.table, name, args, at);
  }

  /** `task.save()` and `user.destroy()` write one row that was loaded or made before. */
  function rowMethod(id, isNew, name, at) {
    const style = table(id)?.style;
    if (!['mongoose', 'sequelize'].includes(style) || !/^(?:save|update|updateOne|deleteOne|remove|destroy|increment|decrement|reload)$/.test(name)) return undefined;
    if (isNew) return name === 'save' ? once(query('insert', id), style, at, { run: true }) : undefined;
    return once(query(/^(?:deleteOne|remove|destroy)$/.test(name) ? 'delete' : name === 'reload' ? 'read' : 'update', id, { key: id, column: primary(id, style)[0], op: 'eq' }, { limit: { n: 1 } }), style, at, { run: true });
  }

  /** TypeORM's `In(ids)`, `Like('%x%')` and friends, used as values inside a filter. */
  const TYPEORM_OPERATORS = new Map(Object.entries({ In: 'in', Any: 'in', Like: 'like', ILike: 'ilike', MoreThan: 'gt', MoreThanOrEqual: 'gte', LessThan: 'lt', LessThanOrEqual: 'lte', Between: 'between', IsNull: 'isnull', Equal: 'eq', Raw: 'other', ArrayContains: 'arraycontains', ArrayContainedBy: 'arraycontainedby', ArrayOverlap: 'arrayoverlap' }));
  function operatorValue(name, args, operation) {
    if (name === 'Not') return { kind: 'operator', not: true, leaf: { op: 'other' } };
    const op = TYPEORM_OPERATORS.get(name);
    return op ? { kind: 'operator', leaf: operation(op, args[0] || NONE) || { op: 'other' } } : undefined;
  }

  return { read, modelOf, operatorValue, rowMethod };
}
