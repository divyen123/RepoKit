import { constantFilter, likeKind, newQuery } from './sql.js';
import { columnOf } from './tables.js';
import { isLeftOut, sizeOf, slotOf } from './values.js';

// Turns the filter objects of Prisma, Mongoose, Sequelize and TypeORM into the same small tree the SQL
// reader makes: { all: […] }, { any: […] }, { not: … } and leaves such as { column, op: 'eq' }.

const join = (kind, nodes) => { const found = nodes.filter(Boolean); return found.length > 1 ? { [kind]: found } : found[0] || null; };
export const all = (nodes) => join('all', nodes);
/** One branch that says nothing lets every row through, so the whole choice says nothing. */
export const any = (nodes) => (nodes.some((node) => !node) ? null : join('any', nodes));

const RANGES = new Set(['gt', 'gte', 'lt', 'lte', 'morethan', 'morethanorequal', 'lessthan', 'lessthanorequal', 'after', 'before']);
const SEARCHES = new Set(['contains', 'substring', 'endswith', 'regex', 'regexp', 'iregexp', 'ilike', 'search', 'text', 'has', 'hassome', 'hasevery',
  'overlap', 'arraycontains', 'arraycontainedby', 'arrayoverlap', 'match', 'containedby', 'geowithin', 'geointersects', 'near', 'nearsphere']);
const DIFFERENT = new Set(['ne', 'neq', 'not', 'notin', 'nin', 'isnot', 'notlike', 'notilike', 'notbetween', 'isdistinctfrom', 'size', 'type', 'mod', 'isempty', 'isset']);

/** A value written in the code, such as `true` or 'open', is shared by many rows. */
function constant(value) {
  if (value?.kind === 'text' && !value.parts.length) return constantFilter(value.text);
  return value?.kind === 'number' && value.value !== null && !value.request && !value.capped ? constantFilter(String(value.value)) : {};
}
const SAYS_NO = new Set(['ne', 'neq', 'not', 'isnot', 'isdistinctfrom']);
/** `['open', 'paid']` names a few kinds of rows, which keep far more rows than a list of ids does. */
const writtenOut = (value) => (value?.items?.length && value.items.every((item) => item.kind === 'text' && !item.parts.length) ? { fixed: true, marks: value.items.flatMap((item) => constant(item).marks) } : {});

/** One operator, such as `{ gt: 5 }`, `$in: ids` or `Between(a, b)`, as a leaf without its column. */
export function operation(name, value) {
  const op = name.replace(/^\$/, '').toLowerCase();
  const isNull = value?.kind === 'none';
  if (['eq', 'equals', 'equal', 'is', 'all'].includes(op)) return isNull ? { op: 'null' } : { op: 'eq', ...constant(value) };
  if (['in', 'any', 'inarray'].includes(op)) return value?.kind === 'query' ? { op: 'in', query: value.query } : { op: 'in', size: sizeOf(value), ...writtenOut(value) };
  if (op === 'isnull') return { op: 'null' };
  if (op === 'isnotnull' || (op === 'exists' && value?.text !== 'false') || (['ne', 'not', 'isnot'].includes(op) && isNull)) return { op: 'notnull' };
  if (RANGES.has(op)) return { op: 'range', side: /^(?:gt|more|after)/.test(op) ? '>' : '<' };
  if (op === 'between') return { op: 'range', both: true };
  if (op === 'startswith') return { op: 'prefix' };
  if (op === 'like') return { op: likeKind(slotOf(value)?.text) };
  // MongoDB refuses to look for what is near without an index for it. Sequelize means entries of a list by Op.contains.
  if (SEARCHES.has(op)) return { op: 'search', how: name === '$contains' ? 'has' : op, ...(name.startsWith('$near') ? { sure: true } : {}) };
  const { marks } = SAYS_NO.has(op) ? constant(value) : {};
  return DIFFERENT.has(op) ? { op: 'other', ...(marks ? { marks, differs: true } : {}) } : null;
}

/** The column that joins a table to its relation: `posts.author_id` for a user's posts. */
export function relationJoin(tables, table, relation) {
  const target = tables.tables.get(relation.to);
  const keyOf = (owner) => owner?.indexes.find((index) => index.primary)?.columns[0] || (table.style === 'mongoose' ? '_id' : 'id');
  if (relation.through) return { through: true };
  if (relation.columns.length) return { child: keyOf(target), parent: columnOf(table, relation.columns[0]) || relation.columns[0], many: false };
  if (relation.by) return { child: columnOf(target, relation.by) || relation.by, parent: keyOf(table), many: relation.many };
  const key = target?.foreignKeys.find((item) => item.to === table.id);
  if (key) return { child: key.columns[0], parent: keyOf(table), many: relation.many };
  const own = table.foreignKeys.find((item) => item.to === relation.to);
  if (own) return { child: keyOf(target), parent: own.columns[0], many: false };
  return relation.many ? { through: true } : { child: keyOf(target), parent: 'id', many: false };
}

export function objectFilter(value, context) {
  if (!value || value.kind === 'none' || value.optional) return null;
  if (value.kind === 'filter') return value.node;
  if (value.kind === 'list') return any((value.items || []).map((item) => objectFilter(item, context))); // TypeORM: any of these
  if (value.kind !== 'object') return { op: 'unsure' };
  const nodes = [...value.props].map(([name, item]) => property(name, item, context)).filter(Boolean);
  // Parts that cannot be read can only narrow the result further, so they matter when nothing else is known.
  if (value.open && !nodes.length) nodes.push({ op: 'unsure' });
  return all(nodes);
}

/** The first column inside a MongoDB expression, such as `{ $month: '$birthday' }`. */
const columnInside = (value) => (value?.kind === 'text' ? value.text.match(/^\$(\w[\w.]*)$/)?.[1] : [...(value?.props?.values() || value?.items || [])].map(columnInside).find(Boolean));
const hasOperators = (value) => [...value.props.keys()].some((name) => name.startsWith('$'));

function property(name, item, context) {
  if (!item || isLeftOut(item) || (item.kind === 'none' && !item.null)) return null;
  const { table, key, tables } = context, op = name.replace(/^\$/, '').toLowerCase();
  const several = (kind) => (item.kind === 'list' ? (item.items ? kind(item.items.map((part) => objectFilter(part, context))) : { op: 'unsure' }) : objectFilter(item, context));
  const column = columnOf(table, name);
  if (!column) {
    if (op === 'and') return several(all);
    if (op === 'or') return several(any);
    if (op === 'not' || op === 'nor') { const node = several(any); return node && { not: node }; }
    if (op === 'text' || op === 'search') return { key, column: null, op: 'search', how: 'text' };
    if (op === 'expr' || op === 'where') { const inside = columnInside(item); return { key, column: columnOf(table, inside) || inside || null, op: 'other' }; } // worked out for each row
    if (name.startsWith('$')) return { op: 'unsure' };
  }
  const relation = table?.relations.get(name);
  // In Mongoose, `studentId` names both the column and what it points at: `{ studentId: { $in: ids } }` is about the column.
  if (relation && item.kind === 'object' && !(column && hasOperators(item))) return related(relation, name, item, context);
  if (relation && !column) return { key, column: relationJoin(tables, table, relation).parent || name, op: 'eq' };
  // Prisma names a key made of several columns after all of them: `projectId_userId: { projectId, userId }`.
  if (!column && item.kind === 'object' && name.includes('_') && item.props.size > 1 && [...item.props.keys()].every((part) => columnOf(table, part))) return objectFilter(item, context);
  return condition({ key, column: column || name }, item);
}

function condition(base, item) {
  if (item.kind === 'operator') return item.not ? { not: { ...base, op: 'other' } } : { ...base, ...item.leaf };
  if (item.kind === 'none') return { ...base, op: 'null' };
  if (item.kind === 'list') return { ...base, op: 'in', size: item.size, ...writtenOut(item) };
  if (item.kind === 'regex') return { ...base, op: item.starts ? 'prefix' : 'search', how: 'regex' };
  if (item.kind !== 'object') return { ...base, op: 'eq', ...constant(item) };
  const ignoresCase = item.props.get('mode')?.text === 'insensitive' || /i/.test(item.props.get('$options')?.text || '');
  const known = ([, value]) => !isLeftOut(value) && (value.kind !== 'none' || value.null), parts = [...item.props].filter(known), entry = parts.find(([name, value]) => name === '$elemMatch' && value.kind === 'object')?.[1];
  // `{ members: { $elemMatch: { user: id } } }` looks for an entry of a list. In MongoDB an index on `members.user` finds it.
  if (entry) return hasOperators(entry) ? condition(base, entry) : all([...entry.props].filter(known).map(([name, value]) => condition({ ...base, column: `${base.column}.${name}` }, value)));
  const found = parts.map(([name, value]) => (value.kind === 'regex' ? { op: value.starts ? 'prefix' : 'search', how: 'regex' } : operation(name, value))).filter(Boolean);
  if (!found.length) return { ...base, op: 'eq' };
  if (found.filter((leaf) => leaf.op === 'range').length > 1) return { ...base, op: 'range', both: true };
  return all(found.map((leaf) => ({ ...base, ...leaf, ...(ignoresCase && ['eq', 'prefix'].includes(leaf.op) ? { op: 'search', how: 'ilike' } : {}) })));
}

/** `where: { posts: { some: { published: true } } }` keeps rows that have a matching row in another table. */
function related(relation, name, item, context) {
  const { tables, table, key } = context, target = tables.tables.get(relation.to), join = relationJoin(tables, table, relation);
  const inner = item.props.get('some') || item.props.get('every') || item.props.get('is') || item.props.get('none') || item.props.get('isNot') || item;
  const childKey = `${key}.${name}`;
  const filter = objectFilter(inner.kind === 'object' ? inner : null, { ...context, table: target, key: childKey });
  if (join.through) return null;
  const node = { exists: newQuery('read', { relations: [{ key: childKey, table: relation.to }], filter: [{ key: childKey, column: join.child, op: 'eq', to: { key, column: join.parent } }, filter].filter(Boolean) }) };
  return item.props.has('none') || item.props.has('isNot') ? { not: node } : node;
}
