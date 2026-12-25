import { SLOT } from './sql.js';

// What Growth Lab knows about a value while it follows the code. Most values stay "unknown". Only what can
// change a row count matters: tables, columns, filters, limits, lists and the queries themselves.
//
// `optional` marks a value that may be missing, such as `search ? ilike(name, search) : undefined`. A filter
// or a limit that may be missing is not counted on, because the worst case is that it is missing.

export const NONE = { kind: 'none' };
export const unknown = (more = {}) => ({ kind: 'unknown', names: [], ...more });
export const number = (value, more = {}) => ({ kind: 'number', value, ...more });
export const list = (items, more = {}) => ({ kind: 'list', items, size: { fixed: items.length }, ...more });
export const object = (entries = [], more = {}) => ({ kind: 'object', props: new Map(entries), ...more });
export const native = (run) => ({ kind: 'native', run });
export const text = (value, more = {}) => ({ kind: 'text', text: value, parts: [], ...more });

export const isRequest = (value) => Boolean(value?.request);
export const lastOf = (value) => value?.names?.at(-1) || '';

/** How many items a value holds: a number, the rows of an earlier query, or a list the caller sends. */
export function sizeOf(value) {
  if (value?.size) return value.size;
  if (value?.kind === 'rows') return { rows: value.step };
  if (value?.kind === 'text') return null;
  return isRequest(value) ? { request: true } : { unknown: true };
}

/** One item of a list, for the body of a loop. */
export function itemOf(value) {
  if (value?.kind === 'rows') return { kind: 'row', step: value.step, names: [] };
  if (value?.kind === 'list') return value.item || value.items?.find((item) => item.kind !== 'none') || unknown();
  return unknown({ request: isRequest(value), row: value?.row, names: [] });
}

export function cap(size, most) {
  if (!size || !Number.isFinite(most) || most < 0) return size;
  return size.fixed !== undefined ? { ...size, fixed: Math.min(size.fixed, most) } : { ...size, cap: Math.min(size.cap ?? Infinity, most) };
}

const isMissing = (value) => !value || value.kind === 'none';
const isEmpty = (value) => (value.kind === 'list' && value.items?.length === 0) || (value.kind === 'object' && !value.props.size && !value.open);

/** With `null` in its place, a value still filters: `{ parent: null }` finds something. `undefined` leaves the filter out. */
const orMissing = (value, other) => ({ ...value, optional: true, orNull: Boolean(other?.null) && (!value.optional || Boolean(value.orNull)) });
/** A part of a list or an object that is only there sometimes, such as `...(search && [filter])`. */
export const sometimes = (value) => ({ ...value, optional: true, orNull: false, loose: true });
/** Whether the filter on this value may be left out. */
export const isLeftOut = (value) => Boolean(value.optional && !value.orNull);

/** Either of two values, such as both sides of `a ? b : c`. Keeps the one that filters less. */
export function either(a, b) {
  if (isMissing(a)) return isMissing(b) ? a || b : orMissing(b, a);
  if (isMissing(b)) return orMissing(a, b);
  if (a.kind === 'unknown' && b.kind !== 'unknown') return b;
  if (a.kind === 'number' && b.kind === 'number') return number(a.value === null || b.value === null ? null : Math.max(a.value, b.value), { request: a.request || b.request, capped: a.capped && b.capped });
  if (a.kind === b.kind && isEmpty(a) !== isEmpty(b)) return orMissing(isEmpty(a) ? b : a);
  if (a.kind === 'query' && b.kind === 'query') return b.query.filter.length < a.query.filter.length ? b : a;
  if (a.kind === 'text' && b.kind === 'text') return b.text.length < a.text.length && a.text.startsWith(b.text) ? b : a;
  return a;
}

/** Text joined from pieces. Unknown pieces become numbered slots, so the SQL reader can ask about them. */
export function joinText(pieces, where) {
  const parts = [];
  let result = '';
  for (const piece of pieces) {
    if (piece?.kind === 'text') {
      result += piece.text.replace(new RegExp(`${SLOT}(\\d+)${SLOT}`, 'g'), (_, i) => { parts.push(piece.parts[i]); return SLOT + (parts.length - 1) + SLOT; });
    } else if (piece?.kind === 'number' && piece.value !== null && !piece.request && !piece.capped) result += piece.value;
    else if (!(isMissing(piece) || (piece.kind === 'list' && !piece.items?.length && piece.items))) { parts.push(piece); result += SLOT + (parts.length - 1) + SLOT; }
  }
  const first = pieces.find((piece) => piece?.path); // `sql += …` keeps the line where the text began
  return text(result, { parts, ...(first ? { path: first.path, line: first.line } : {}), ...where });
}

/** Text with every inserted value removed, for names such as `users_${id}`. */
export const plain = (value) => (value?.kind === 'text' && !value.parts.length ? value.text : null);

/** A limit written as a number, or one the caller picks. Null means there is no limit to count on. */
export function limitOf(value) {
  if (isMissing(value) || value.optional) return null;
  if (value.kind === 'number') return { n: value.value, ...(value.request && !value.capped ? { asked: true } : {}), ...(value.capped ? { capped: true } : {}) };
  return { n: null, asked: isRequest(value) };
}

/** What the SQL reader may know about an inserted value. */
export function slotOf(value) {
  if (isMissing(value)) return null;
  if (value.kind === 'table') return { table: value.id, key: value.key };
  if (value.kind === 'column') return { column: value.column, key: value.key, ...(value.near ? { near: value.near } : {}) };
  if (value.kind === 'filter') return { filter: value.optional ? null : value.node };
  if (value.kind === 'number') return { number: value.value, asked: Boolean(value.request && !value.capped) };
  if (value.kind === 'text') return value.parts.length ? { text: value.text.replace(new RegExp(`${SLOT}\\d+${SLOT}`, 'g'), '…') } : { text: value.text };
  return { size: ['list', 'rows'].includes(value.kind) || value.size ? sizeOf(value) : null, asked: isRequest(value), open: value.kind === 'unknown' };
}

/**
 * After a part of unknown length, such as `...filters`, a list still has a `head`, the items that can be counted from
 * the start, and a `tail`, those that can be counted from the end.
 */
export const cut = (list, part) => ({ head: list.head ?? [...(list.items ?? []), ...(part?.head ?? [])], tail: [...(part?.tail ?? [])] });

/**
 * The values that come with some SQL: in a list, one after the other, or by name. A value that is only sometimes
 * there is left out for `?`, because its piece of SQL is left out too.
 */
export function valuesFrom(args = []) {
  const [first] = args, options = first?.kind === 'object' ? first.props : null, inside = options?.get('replacements') || options?.get('bind'); // Sequelize
  if (inside) return valuesFrom([inside]);
  if (options) return { names: new Map([...options].map(([name, value]) => [name.replace(/^[$:@]/, ''), slotOf(value)])) };
  const given = first?.kind === 'list' ? first : { items: [] }, always = (items) => items.filter((item) => !item.loose).map(slotOf);
  if (first?.kind !== 'list') for (const arg of args) {
    if (arg.kind === 'function') break; // a callback
    if (arg.kind === 'spread') Object.assign(given, cut(given, arg.value)); else { given.items.push(arg); given.tail?.push(arg); }
  }
  const { items = [], head = items, tail = items } = given;
  return { numbered: head.map(slotOf), before: always(head), after: always(tail) };
}
