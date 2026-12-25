import { all, any, objectFilter, operation, relationJoin } from './filters.js';
import { constantFilter, groupPart, looksLikeSql, newQuery, readCondition, readOrder, readSql, tableId } from './sql.js';
import { joinText, lastOf, limitOf, NONE, object, plain, sizeOf, slotOf, unknown, valuesFrom } from './values.js';

// Recognises queries that are built step by step, with Drizzle, Knex, Kysely, Supabase or TypeORM's query
// builder, and queries written as SQL. Each one becomes the same description, whatever library wrote it.

const OPERATORS = new Map(Object.entries({ '=': 'eq', '==': 'eq', '!=': 'ne', '<>': 'ne', '<': 'lt', '<=': 'lte', '>': 'gt', '>=': 'gte', is: 'eq', 'is not': 'ne', in: 'in',
  'not in': 'notin', like: 'like', ilike: 'ilike', 'not like': 'notlike', 'not ilike': 'notilike', between: 'between', '@>': 'contains', '<@': 'containedby', '@@': 'search', '~': 'regex', '~*': 'regex' }));
const KYSELY = new Map([['selectFrom', 'read'], ['insertInto', 'insert'], ['replaceInto', 'insert'], ['updateTable', 'update'], ['deleteFrom', 'delete']]);
const DRIZZLE = /^(?:eq|ne|gte?|lte?|between|notBetween|inArray|notInArray|isNull|isNotNull|i?like|notI?[lL]ike|array(?:Contains|Contained|Overlaps))$/;
/** Drizzle's functions for pgvector, with the sign that each one stands for. */
const DISTANCES = { l2Distance: '<->', cosineDistance: '<=>', innerProduct: '<#>', l1Distance: '<+>' };
const AGGREGATES = /^(?:count|countDistinct|sum|sumDistinct|avg|avgDistinct|min|max)$/;
const RUNS_SQL = /^\$?(?:query|execute|raw|unsafe|exec|all|get|run|each|any|many|manyOrNone|one|oneOrNone|none|result|multi|prepare|values|iterate|batch|first|queryRaw|executeRaw|queryRawUnsafe|executeRawUnsafe|queryRawTyped|queryObject|queryArray|executeSql|(?:getAll|getFirst|run|getEach|exec)Async)$/;
/** These libraries change the builder in place, so `query.where(…)` counts even when its result is dropped. */
const IN_PLACE = new Set(['knex', 'typeorm', 'mongoose', 'supabase']);

export const builder = (query, style, at, more = {}) => ({ kind: 'query', query, style, ...at, ...more });

export function createBuilders({ tables, call, isOptional, unread }) {
  const filterValue = (node) => (node ? { kind: 'filter', node } : NONE);
  /** What is known about some SQL: the pieces inserted into it, and the values that come with it in `args`. */
  const known = (value, args) => ({ slots: (value.parts || []).map(slotOf), values: valuesFrom(args), tagged: Boolean(value.tag) });

  function filterOf(value) {
    if (!value || value.kind === 'none' || value.optional) return null;
    if (value.kind === 'filter') return value.node;
    if (value.kind === 'text') return readCondition(value.text, known(value));
    if (value.kind === 'column') return { key: value.key, column: value.column, op: 'eq', ...constantFilter('true') };
    return { op: 'unsure' };
  }

  /** A column from `users.id`, `'users.id'` or sql`lower(${users.email})`. */
  function columnFrom(value) {
    if (value?.kind === 'column') return { key: value.key, column: value.column, ...(value.near ? { near: value.near } : {}) };
    if (/^[\w$]+(?:\.[\w$]+)*$/.test(plain(value) || '')) { const names = value.text.split('.'); return { key: names.at(-2) ?? null, column: names.at(-1) }; }
    if (value?.kind === 'text') {
      const leaf = readCondition(`${value.text} = 1`, known(value));
      return leaf?.column ? { key: leaf.key, column: leaf.column, ...(leaf.expr ? { expr: leaf.expr } : {}) } : null;
    }
    return null;
  }

  /** The columns that a query groups by, or that make its rows different. */
  const partsOf = (args) => args.flatMap((arg) => (arg.kind === 'list' ? arg.items || [] : [arg])).map((arg) => groupPart(columnFrom(arg) || {}));

  function relationOf(value) {
    if (value?.kind === 'table') return { key: value.key || value.id, table: value.id };
    if (value?.kind === 'query') return { key: value.alias || 'sub', table: null, query: value.query };
    if (value?.kind === 'object') { const [[key, inner] = []] = value.props; const found = relationOf(inner); return found && { ...found, key }; }
    const [name, alias] = (plain(value) || '').trim().split(/\s+as\s+|\s+/i);
    if (!name) return null;
    const id = tables.find(name)?.id || tableId(name.replace(/["`]/g, '').split('.'));
    return { key: alias || name.split('.').at(-1), table: id };
  }

  // --- Drizzle's functions: eq(users.id, id), and(…), desc(…), count() ---

  function operator(name, args) {
    if (name === 'and') return filterValue(all(args.map(filterOf)));
    if (name === 'or') return filterValue(any(args.map(filterOf)));
    if (name === 'not') { const node = filterOf(args[0]); return filterValue(node && { not: node }); }
    if (name === 'exists' || name === 'notExists') {
      const node = args[0]?.kind === 'query' ? { exists: args[0].query } : null;
      return filterValue(node && (name === 'exists' ? node : { not: node }));
    }
    if (name === 'asc' || name === 'desc') { const column = columnFrom(args[0]); return column ? { kind: 'order', order: { ...column, desc: name === 'desc' } } : undefined; }
    if (AGGREGATES.test(name) && (!args.length || ['column', 'text'].includes(args[0].kind))) return { kind: 'aggregate', fn: name.replace('Distinct', ''), column: columnFrom(args[0])?.column || null };
    if (/^alias(?:edTable)?$/.test(name) && args[0]?.kind === 'table') return { ...args[0], key: plain(args[1]) || args[0].id };
    if (DISTANCES[name]) { const column = columnFrom(args[0]); return column ? { kind: 'column', ...column, near: DISTANCES[name] } : undefined; }
    if (!DRIZZLE.test(name)) return undefined;
    const column = columnFrom(args[0]), other = columnFrom(args[1]?.kind === 'column' ? args[1] : null);
    if (!column) return undefined;
    if (name === 'eq' && other) return filterValue(column.expr ? { ...column, op: 'eq' } : { ...column, op: 'eq', to: other });
    return filterValue({ ...column, ...operation(name, args[1] || NONE) });
  }

  // --- Starting a query ---

  function start({ target, name, args, at }) {
    const [first] = args, last = lastOf(target), names = target.names || [];
    if (/^select(?:Distinct(?:On)?)?$/.test(name) && target.kind !== 'model') {
      const columns = args.find((arg) => arg.kind === 'object');
      if (!args.length || columns) return builder(newQuery('read', { distinct: name !== 'select', ...(name === 'selectDistinct' && columns ? { each: partsOf([...columns.props.values()]) } : {}), aggregate: aggregateIn(columns), wide: !columns, subs: columns ? selectsIn([...columns.props.values()]) : [] }), 'drizzle', at, { fields: columns || null });
      if (args.every((arg) => arg.kind === 'text' || arg.kind === 'list' || arg.kind === 'aggregate')) return builder(newQuery('read', { distinct: name !== 'select' }), 'knex', at);
    }
    if (first?.kind === 'table' && /^(?:insert|update|delete)$/.test(name)) return builder(newQuery(name, { relations: [relationOf(first)] }), 'drizzle', at);
    if (name === '$count' && first?.kind === 'table') return builder(newQuery('read', { relations: [relationOf(first)], filter: [filterOf(args[1])].filter(Boolean), aggregate: { fn: 'count', one: true } }), 'drizzle', at, { shape: 'one' });
    if (/^(?:findMany|findFirst)$/.test(name) && names.at(-2) === 'query') return relational(name, last, first, at);
    const kysely = KYSELY.get(name);
    if (kysely && first) return builder(newQuery(kysely, { relations: (first.kind === 'list' ? first.items || [] : [first]).map(relationOf).filter(Boolean) }), 'kysely', at);
    if (name === 'from' && first?.kind === 'text' && target.kind !== 'query') {
      const isSupabase = /supabase/i.test([...names, target.from].join(' ')) || (!tables.find(plain(first)) && !/knex|trx/i.test(names.join(' ')));
      const relation = relationOf(first);
      return relation && !/[/\s]/.test(plain(first) || '/') ? builder(newQuery('read', { relations: [relation] }), isSupabase ? 'supabase' : 'knex', at) : undefined;
    }
    return undefined;
  }

  /** `knex('users')`, or `db('users')` when that is what the connection is called. And `query('SELECT …', [id])` or Neon's `sql('SELECT …', [id])`. */
  function startCall(target, args, at) {
    const called = lastOf(target);
    if ((called === 'sql' || RUNS_SQL.test(called)) && looksLikeSql(sqlOf(args[0])?.text || '')) return runSql(called === 'sql' ? 'query' : called, args, at, target);
    if (args.length !== 1 && !(args.length === 2 && args[1].kind === 'object')) return undefined;
    const name = plain(args[0]);
    if (!name || /\s/.test(name.trim().replace(/\s+as\s+\w+$/i, '')) || !/^(?:knex|db|trx|tx|conn|connection|database|pg|kx)$/i.test(lastOf(target))) return undefined;
    return builder(newQuery('read', { relations: [relationOf(args[0])] }), 'knex', at);
  }

  /** `n: sql`(select count(*) from …)`` runs once for every row that comes back. */
  const selectsIn = (values) => values.filter((value) => value.kind === 'text' && value.tag && /^\s*(?:coalesce\s*)?\(\s*select\b/i.test(value.text))
    .flatMap((value) => readSql(value.text.slice(value.text.indexOf('(')), known(value)).map((query) => ({ query, per: 'row' })));

  function aggregateIn(columns) {
    if (columns?.kind !== 'object' || !columns.props.size) return null;
    const isAggregate = (value) => value.kind === 'aggregate' || (value.kind === 'text' && /^\s*(?:cast\s*\(\s*|coalesce\s*\(\s*)*(?:count|sum|avg|min|max|array_agg|json(?:b)?_agg|string_agg|bool_(?:or|and))\s*\(/i.test(value.text) && !/\bover\s*\(/i.test(value.text));
    const values = [...columns.props.values()], found = values.find(isAggregate);
    return found ? { fn: found.fn || found.text.match(/count|sum|avg|min|max|\w+_agg|bool_\w+/i)[0].toLowerCase(), column: found.column || null, one: values.every(isAggregate) } : null;
  }

  /** Drizzle's `db.query.users.findMany({ where, with, orderBy, limit })`. */
  function relational(name, tableName, options, at) {
    const table = tables.findModel(tableName);
    if (!table) return undefined;
    const symbol = object([...table.props].map(([prop, column]) => [prop, { kind: 'column', table: table.id, key: table.id, column }]));
    const helpers = object(['eq', 'ne', 'and', 'or', 'not', 'gt', 'gte', 'lt', 'lte', 'inArray', 'notInArray', 'isNull', 'isNotNull', 'like', 'ilike', 'between', 'exists', 'desc', 'asc', 'sql']
      .map((op) => [op, { kind: 'external', from: 'drizzle-orm', name: op, names: [op] }]));
    const open = (value) => (value?.kind === 'function' ? call(value, [symbol, helpers]) : value);
    const query = newQuery('read', { relations: [{ key: table.id, table: table.id }], wide: true });
    if (options?.kind === 'object') {
      const where = open(options.props.get('where')), order = open(options.props.get('orderBy'));
      const node = where?.kind === 'object' ? objectFilter(where, { table, key: table.id, tables }) : filterOf(where);
      if (node) query.filter.push(node);
      query.order = orderOf(order ? (order.kind === 'list' ? order.items || [] : [order]) : []);
      query.limit = limitOf(open(options.props.get('limit')));
      query.offset = limitOf(open(options.props.get('offset')));
      query.include = includes(table, options.props.get('with'));
    }
    if (name === 'findFirst') query.limit = { n: 1 };
    return builder(query, 'drizzle', at, name === 'findFirst' ? { shape: 'one' } : {});
  }

  /** Related rows loaded with each result. Drizzle looks them up again for every row it returns. */
  function includes(table, value) {
    if (value?.kind !== 'object') return [];
    return [...value.props].flatMap(([name, item]) => {
      const relation = table.relations.get(name) || guess(table, name);
      if (!relation || item.kind === 'none') return [];
      const target = tables.tables.get(relation.to), options = item.kind === 'object' ? item.props : new Map();
      return [{ name, table: relation.to, ...relationJoin(tables, table, relation), many: relation.many, limit: limitOf(options.get('limit')), perRow: true,
        include: target ? includes(target, options.get('with')) : [] }];
    });
  }
  const guess = (table, name) => { const other = tables.findModel(name); return other ? { to: other.id, many: !table.foreignKeys.some((key) => key.to === other.id), columns: [] } : null; };

  function orderOf(args) {
    return args.flatMap((arg) => {
      if (!arg || arg.kind === 'none') return [];
      if (arg.kind === 'order') return [arg.order];
      if (arg.kind === 'list') return orderOf(arg.items || []);
      if (arg.kind === 'text') return readOrder(arg.text, known(arg));
      if (arg.kind === 'object') { // Knex: { column: 'name', order: 'desc' }. TypeORM: { 'u.name': 'DESC' }.
        if (arg.props.has('column')) return [{ ...columnFrom(arg.props.get('column')), desc: /desc/i.test(plain(arg.props.get('order')) || '') }];
        return [...arg.props].map(([name, way]) => ({ key: null, column: name, desc: /desc|^-1$/i.test(plain(way) ?? String(way.value ?? '')) }));
      }
      const column = columnFrom(arg);
      return column ? [{ ...column, desc: false }] : ['unknown', 'function'].includes(arg.kind) ? [{ key: null, column: null, chosen: true, desc: false }] : [];
    });
  }

  // --- The steps after it ---

  function change(value, changes, { narrows = false } = {}) {
    if (!IN_PLACE.has(value.style)) return { ...value, query: { ...value.query, ...changes }, result: undefined };
    if (!(narrows && isOptional(value))) Object.assign(value.query, changes);
    return value;
  }
  const addFilter = (value, node) => (node ? change(value, { filter: [...value.query.filter, node] }, { narrows: true }) : value);

  /** Knex, Kysely and TypeORM: where('age', '>', 5), where({ team }), where((q) => …), where('u.id = :id'). */
  function whereNode(value, args) {
    const [first, second, third] = args, main = value.query.relations[0];
    if (!first || first.kind === 'none' || first.optional) return null;
    if (first.kind === 'object') return objectFilter(first, { table: tables.tables.get(main?.table), key: main?.key ?? null, tables });
    if (first.kind === 'list') return any((first.items || []).map((item) => whereNode(value, [item])));
    if (first.kind === 'function') {
      const inner = builder(newQuery('read', { relations: value.query.relations }), value.style, {}, { level: Infinity, expression: value.style === 'kysely' });
      const result = call(first, [inner, inner], inner);
      return result.kind === 'filter' ? result.node : result.kind === 'query' ? all(result.query.filter) : all(inner.query.filter) || { op: 'unsure' };
    }
    const column = columnFrom(first);
    if (args.length === 1 || (value.style === 'typeorm' && first.kind === 'text')) return filterOf(first);
    if (!column) return { op: 'unsure' };
    const op = args.length === 2 ? 'eq' : OPERATORS.get((plain(second) || '=').toLowerCase()) || 'other';
    return { ...column, ...operation(op, args.length === 2 ? second : third) || { op: 'other' } };
  }

  /** An "or" joins everything before it: a AND b OR c. */
  const addChoice = (value, node) => {
    const before = all(value.query.filter), choice = any([before, node]);
    return before ? change(value, { filter: choice ? [choice] : [] }) : addFilter(value, node);
  };

  function joinStep(value, name, args) {
    const [first, second, third, fourth] = args, left = /left|full/i.test(name), query = value.query;
    let relation = relationOf(first), node = null;
    if (value.style === 'typeorm') { // leftJoinAndSelect('user.posts', 'post')
      const [owner, prop] = (plain(first) || '').split('.'), parent = query.relations.find((item) => item.key === owner), table = tables.tables.get(parent?.table);
      const link = prop && table?.relations.get(prop), key = plain(second) || prop;
      if (link) {
        const on = relationJoin(tables, table, link);
        relation = { key, table: link.to };
        node = on.through ? { op: 'linked', key } : { key, column: on.child, op: 'eq', to: { key: owner, column: on.parent } };
      } else relation = { key, table: first?.kind === 'class' ? tables.models.get(first.name) : relation?.table };
      if (args[2]) node = all([node, filterOf(args[2])]);
    } else if (second?.kind === 'function') {
      const on = builder(newQuery('read', { relations: query.relations }), value.style, {}, { level: Infinity });
      const result = call(second, [on], on);
      node = all((result.kind === 'query' ? result : on).query.filter);
    } else if (second?.kind === 'text' && !second.tag) { // join('posts', 'users.id', '=', 'posts.user_id')
      const [a, b] = [columnFrom(second), columnFrom(fourth || third)];
      node = a && b && { ...a, op: 'eq', to: b };
    } else node = filterOf(second);
    if (!relation) return value;
    return change(value, { relations: [...query.relations, left ? { ...relation, left: true } : relation], filter: node ? [...query.filter, node] : query.filter });
  }

  function supabaseStep(value, name, args) {
    const [first, second] = args, column = (item) => columnFrom(item) || { key: null, column: plain(item) };
    if (name === 'select') {
      const options = args[1]?.props, text = plain(first) || '';
      if (value.query.action !== 'read') return value;
      const include = [...text.matchAll(/(?:(\w+)\s*:\s*)?(\w+)(?:!\w+)*\s*\(/g)].flatMap(([, , name]) => { const table = tables.tables.get(value.query.relations[0].table); return table ? includes(table, object([[name, unknown()]])) : []; });
      const counts = options?.has('count'), headOnly = options?.get('head')?.text === 'true';
      if (counts && !headOnly) value.counted = true; // an exact count is a second query
      return change(value, { include, wide: !first || text.trim() === '*', ...(counts && headOnly ? { aggregate: { fn: 'count', one: true } } : {}) });
    }
    if (/^(?:insert|upsert|update|delete)$/.test(name)) return change(value, { action: name === 'upsert' ? 'insert' : name, ...(name === 'upsert' ? { conflict: true } : {}) });
    if (name === 'order') return change(value, { order: [...value.query.order, { ...column(first), desc: second?.props?.get('ascending')?.text === 'false' }] });
    if (name === 'range') {
      const most = second?.kind === 'number' && first?.kind === 'number' && !first.request && !second.request ? second.value - first.value + 1 : null;
      return change(value, { limit: { n: most }, offset: first?.kind === 'number' && !first.request ? { n: first.value } : { n: null } }, { narrows: true });
    }
    if (name === 'single' || name === 'maybeSingle') return change({ ...value, shape: 'one' }, {});
    if (name === 'match') return addFilter(value, whereNode(value, [first]));
    if (name === 'or') return addFilter(value, any((plain(first) || '').split(',').map((part) => { const [name, op] = part.split('.'); const leaf = op && operation(op, unknown()); return leaf ? { key: null, column: name, ...leaf } : { op: 'unsure' }; })));
    if (name === 'not' || name === 'filter') return addFilter(value, { ...column(first), ...(name === 'not' ? { op: 'other' } : operation(plain(second) || 'eq', args[2]) || { op: 'other' }) });
    if (name === 'textSearch') return addFilter(value, { ...column(first), op: 'search', how: 'text' });
    const leaf = operation({ contains: 'has', overlaps: 'overlap' }[name] || name, second);
    return leaf && args.length > 1 ? addFilter(value, { ...column(first), ...leaf }) : undefined;
  }

  /** Kysely's expression builder: `(eb) => eb.or([eb('a', '=', 1), eb('b', '=', 2)])`. */
  function expressionStep(value, name, args) {
    if (name === 'or' || name === 'and') return filterValue((name === 'or' ? any : all)((args[0]?.items || args).map(filterOf)));
    if (name === 'not') { const node = filterOf(args[0]); return filterValue(node && { not: node }); }
    if (name === 'exists') return operator('exists', args);
    if (name === 'ref' || name === 'val' || name === 'lit') return name === 'ref' ? { kind: 'column', ...columnFrom(args[0]) } : unknown();
    if (name === 'selectFrom') return start({ target: unknown(), name, args, at: {} });
    if (!name) return filterValue(whereNode(value, args));
    return undefined;
  }

  /** Drizzle: `orderBy((t) => desc(t.total))`, where `t` holds what the query selects. */
  function opened(value, args) {
    const table = tables.tables.get(value.query.relations[0]?.table), columns = () => object([...(table?.props || [])].map(([prop, column]) => [prop, { kind: 'column', key: value.query.relations[0].key, column }]));
    return value.style === 'drizzle' ? args.map((arg) => (arg.kind === 'function' ? call(arg, [value.fields || columns()]) : arg)) : args;
  }

  function step(value, name, args) {
    const { query, style } = value, [first] = args;
    if (value.expression) { const found = expressionStep(value, name, args); if (found) return found; }
    if (style === 'supabase') { const found = supabaseStep(value, name, args); if (found) return found; }
    switch (name) {
      case 'from': case 'into': case 'table': {
        const relation = first?.kind === 'class' ? { key: plain(args[1]) || first.name, table: tables.models.get(first.name) || first.name } : relationOf(first);
        return relation ? change(value, { relations: [relation, ...query.relations.slice(1)] }) : value;
      }
      case 'where': case 'andWhere': case 'having': case 'on': case 'onRef': case 'andOn': case 'whereRef':
        if (name === 'having') return value;
        if (/^on|On$|Ref$/.test(name)) { const [a, b] = [columnFrom(first), columnFrom(args.at(-1))]; return a && b ? addFilter(value, { ...a, op: 'eq', to: b }) : addFilter(value, filterOf(first)); }
        return addFilter(value, whereNode(value, args));
      case 'orWhere': return addChoice(value, whereNode(value, args));
      case 'whereIn': case 'whereNotIn': case 'whereBetween': case 'whereNotBetween': case 'whereNull': case 'whereNotNull': case 'whereLike': case 'whereILike': case 'whereNot': case 'whereJsonPath': case 'whereJsonSupersetOf': {
        if (first?.kind === 'object') return addFilter(value, name === 'whereNot' ? { op: 'other', key: null, column: null } : whereNode(value, [first]));
        const op = { whereIn: 'in', whereNotIn: 'notin', whereBetween: 'between', whereNotBetween: 'notbetween', whereNull: 'isnull', whereNotNull: 'isnotnull', whereLike: 'like', whereILike: 'ilike', whereNot: 'ne', whereJsonSupersetOf: 'has' }[name] || 'type';
        const column = columnFrom(first);
        return column ? addFilter(value, { ...column, ...operation(op, args.at(-1)) }) : value;
      }
      case 'orWhereIn': case 'orWhereNull': case 'orWhereLike': case 'orWhereILike': { const column = columnFrom(first); return addChoice(value, column && { ...column, ...operation(name.slice(7), args.at(-1)) }); }
      case 'whereRaw': case 'andWhereRaw': return addFilter(value, first?.kind === 'text' ? readCondition(first.text, known(first, args.slice(1))) : { op: 'unsure' });
      case 'whereExists': return addFilter(value, first?.kind === 'query' ? { exists: first.query } : null);
      case 'whereInIds': return addFilter(value, { key: query.relations[0]?.key, column: 'id', op: 'in', size: sizeOf(first) });
      case 'orderBy': case 'addOrderBy': case 'orderByRaw': {
        const isPair = first?.kind === 'text' && !first.tag && args.length > 1 && name !== 'orderByRaw';
        const added = isPair ? [{ ...columnFrom(first), desc: /desc/i.test(plain(args[1]) || '') }] : orderOf(opened(value, args));
        return change(value, { order: name === 'orderBy' && style !== 'kysely' && style !== 'knex' ? added : [...query.order, ...added] });
      }
      case 'limit': case 'take': case 'top': return change(value, { limit: limitOf(first) }, { narrows: true });
      case 'offset': case 'skip': return change(value, { offset: limitOf(first) });
      case 'groupBy': case 'addGroupBy': case 'groupByRaw': return change(value, { group: [...(query.group || []), ...partsOf(opened(value, args))] });
      case 'distinct': case 'distinctOn': { const each = partsOf(args); return change(value, { distinct: true, ...(each.length && each.every((part) => part.column) ? { each } : {}) }); }
      case 'count': case 'countDistinct': case 'min': case 'max': case 'sum': case 'avg': return change(value, { aggregate: { fn: name, column: columnFrom(first)?.column || null, one: true } });
      case 'first': case 'findOne': case 'pluck': if (name !== 'pluck') { const next = change(value, { limit: { n: 1 } }); next.shape = 'one'; return next; } return value;
      case 'insert': case 'update': case 'del': case 'delete': case 'softDelete':
        return change(value, { action: name === 'del' || name === 'softDelete' ? 'delete' : name, ...(first?.kind === 'class' ? { relations: [{ key: first.name, table: tables.models.get(first.name) || first.name }] } : {}) });
      case 'increment': case 'decrement': return change(value, { action: 'update' });
      case 'onConflict': case 'onConflictDoUpdate': case 'onConflictDoNothing': case 'onDuplicateKeyUpdate': case 'orIgnore': case 'orUpdate': return change(value, { conflict: true });
      case 'as': return { ...value, alias: plain(first) || 'sub' };
      case 'union': case 'unionAll': case 'except': case 'intersect': return first?.kind === 'query' ? change(value, { subs: [...query.subs, { query: first.query, per: 'once' }] }) : value;
      case 'modify': case '$call': case '$if': { const fn = args.at(-1); const result = fn?.kind === 'function' ? call(fn, [value]) : null; return result?.kind === 'query' && name !== '$if' ? result : value; }
      case 'select': {
        const columns = args.find((arg) => arg.kind === 'object'), found = columns ? aggregateIn(columns) : args.find((arg) => arg.kind === 'aggregate'), subs = selectsIn(columns ? [...columns.props.values()] : args);
        return change(value, { ...(found ? { aggregate: { fn: found.fn, column: found.column, one: found.one ?? args.length === 1 } } : {}), subs: [...query.subs, ...subs] });
      }
      case 'getCount': return ran(change(value, { aggregate: { fn: 'count', one: true }, limit: null, offset: null }), 'one');
      case 'getManyAndCount': return ran({ ...value, counted: true }, 'pair');
      case 'getOne': case 'getRawOne': case 'getOneOrFail': case 'getExists': case 'executeTakeFirst': case 'executeTakeFirstOrThrow': case 'get': return ran(value, 'one');
      case 'execute': case 'all': case 'getMany': case 'getRawMany': case 'getRawAndEntities': case 'run': case 'values': case 'stream': case 'iterate': case 'throwOnError': case 'returns':
        return name === 'values' && (query.action === 'insert' || !args.length === false) ? value : ran(value);
      default: return /join/i.test(name) && args.length ? joinStep(value, name, args) : undefined;
    }
  }
  const ran = (value, shape) => ({ ...value, ...(shape ? { shape } : {}), run: true });

  // --- SQL as text ---

  function sqlOf(value) {
    if (value?.kind === 'text') return value;
    if (value?.kind !== 'object') return null;
    const found = value.props.get('text') || value.props.get('sql') || value.props.get('query');
    return found?.kind === 'text' ? found : null;
  }

  /** `pool.query('SELECT …', [id])`, `db.prepare('SELECT …').get(id)`, sql`SELECT …` and the like. */
  function runSql(name, args, at, target) {
    if (!RUNS_SQL.test(name)) return undefined;
    const sql = sqlOf(args[0]);
    if (!sql || !looksLikeSql(sql.text)) {
      const isDatabase = /^(?:db|pool|client|conn|connection|database|pg|sql|tx|trx|knex|prisma)$/i.test(lastOf(target));
      if (isDatabase && /^\$?(?:query|execute|queryRawUnsafe|unsafe|raw)$/.test(name) && args[0]?.kind === 'unknown') unread(at);
      return undefined;
    }
    const inside = args[0].kind === 'object' && (args[0].props.get('values') || args[0].props.get('args'));
    return fromSql(sql, inside ? [inside] : args.slice(1), at, { shape: /^(?:one|oneOrNone|first|getFirstAsync)$/.test(name) ? 'one' : name === 'get' ? 'one' : '', prepared: name === 'prepare' });
  }

  function fromSql(sql, args, at, more = {}) {
    const [query, ...others] = readSql(sql.text, known(sql, args));
    if (!query) { if (sql.parts.length && /\bfrom\b/i.test(sql.text)) unread(at); return unknown(); } // `SELECT * FROM (${sql})`
    // better-sqlite3 and D1 hand over one row here, even when the SQL has no LIMIT.
    if (more.shape === 'one' && !query.limit && query.action === 'read') query.limit = { n: 1, first: true };
    return builder(query, 'sql', sql.path ? { path: sql.path, line: sql.line } : at, { ...more, others, ...(more.prepared ? { fill: (values) => fromSql(sql, values, at, more) } : {}) });
  }

  function preparedStep(prepared, name, args) {
    // The values may only come now: db.prepare('… LIMIT ?').all(20), or .bind(20) with D1.
    const value = args.length && prepared.fill && /^(?:bind|all|get|run|iterate|execute)$/.test(name) ? prepared.fill(args) : prepared;
    if (name === 'bind') return { ...value, fill: null };
    if (/^(?:all|get|run|iterate|first|raw|execute|pluck)$/.test(name)) {
      if (name === 'pluck' || (name === 'raw' && !args.length)) return value;
      const isOne = name === 'get' || name === 'first', query = isOne && !value.query.limit && value.query.action === 'read' ? { ...value.query, limit: { n: 1, first: true } } : value.query;
      return { ...value, query, prepared: false, run: true, shape: isOne ? 'one' : '' };
    }
    return undefined;
  }

  /** The value a tagged template makes. SQL text runs once it is awaited or handed to a run function. */
  const tagged = (tag, pieces, at) => (/^(?:sql|query|raw|\$?queryRaw|\$?executeRaw|unsafe|SQL|queryObject|queryArray|join|empty)$/.test(tag) ? { ...joinText(pieces, at), tag: 'sql' } : null);

  function read({ target, name, args, at }) {
    if (target.kind === 'query') return (target.prepared && preparedStep(target, name, args)) || step(target, name, args) || (target.style === 'sql' ? undefined : target);
    if (target.kind === 'text' && target.tag && name === 'execute') return fromSql(target, [], at, { run: true });
    if (target.kind === 'text' && target.tag && (name === 'as' || name === 'mapWith')) return target;
    if (/sql|Prisma/.test(lastOf(target)) && ['raw', 'join', 'identifier', 'ref', 'table', 'id', 'unsafe', 'lit', 'literal', 'param'].includes(name)) {
      if (name === 'join' && args[0]?.kind === 'list') return { ...joinText((args[0].items || []).flatMap((item, i) => (i ? [args[1] || { kind: 'text', text: ', ', parts: [] }, item] : [item]))), tag: 'sql' };
      return args[0]?.kind === 'text' ? { ...args[0], tag: 'sql' } : args[0] || unknown();
    }
    return runSql(name, args, at, target) || start({ target, name, args, at });
  }

  /** Only an awaited `sql` text is a query. The rest are pieces of one. */
  const settleText = (value, at) => (value.tag && looksLikeSql(value.text) ? fromSql(value, [], at) : null);

  return { read, startCall, operator, tagged, settleText, change };
}
