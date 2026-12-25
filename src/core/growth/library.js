import { cap, cut, either, isRequest, itemOf, joinText, list, native, NONE, number, plain, sizeOf, sometimes, text, unknown } from './values.js';

// What the built-in parts of JavaScript do to a value: lists and their loops, Promise, Math and Object.

const RUNS_EACH = new Set(['map', 'forEach', 'filter', 'flatMap', 'reduce', 'reduceRight', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'sort', 'toSorted', 'each']);
const LIST_METHODS = new Set(['slice', 'splice', 'concat', 'flat', 'reverse', 'toReversed', 'at', 'pop', 'shift', 'push', 'unshift', 'join', 'includes', 'indexOf', 'keys', 'values', 'entries', 'fill', 'with']);
const isFunction = (value) => value?.kind === 'function' || value?.kind === 'native';
/** Lists written out in the code are followed item by item when the items decide which query runs. */
const FOLLOWED = new Set(['table', 'function', 'query', 'model', 'class', 'instance', 'object', 'text']);
const MAX_FOLLOWED = 12;

const asNumber = (value) => {
  if (value?.kind === 'number') return value;
  if (value?.kind === 'text' && !value.parts.length) return number(Number.isFinite(Number(value.text)) ? Number(value.text) : null);
  return number(null, { request: isRequest(value), of: value?.kind === 'unknown' ? undefined : value?.size });
};

/** `Math.min(asked, 100)` is at most 100, whatever the caller asks for. */
function least(values) {
  const known = values.filter((value) => value.value !== null && !(value.request && !value.capped)).map((value) => value.value);
  if (!known.length) return number(null, { request: values.some(isRequest) });
  return number(Math.min(...known), { capped: true, of: values.find((value) => value.of)?.of });
}
function most(values) {
  const open = values.find((value) => value.value === null || (value.request && !value.capped));
  return open || number(Math.max(...values.map((value) => value.value)), values.some((value) => value.capped) ? { capped: true } : {});
}

export function createLibrary({ call, loop, settle, state }) {
  /** Runs a callback for every item, inside a loop that remembers how long the list is. */
  function each(target, at, run) {
    const items = target.kind === 'list' ? target.items : null;
    if (items?.length && items.length <= MAX_FOLLOWED && items.every((item) => FOLLOWED.has(item.kind))) return items.map((item, i) => run(item, i));
    const size = sizeOf(target);
    return [loop(size?.fixed === 0 ? { unknown: true } : size, at, () => run(itemOf(target), null))];
  }

  function listMethod(target, name, args, at) {
    const [first, second] = args, size = sizeOf(target), items = target.kind === 'list' ? target.items : null;
    if (RUNS_EACH.has(name) && isFunction(first)) {
      if (first.kind === 'native') return name === 'filter' || name === 'sort' ? target : { ...list([]), items: undefined, size, item: unknown() };
      const isReduce = name.startsWith('reduce');
      const results = each(target, at, (item, i) => settle(isReduce ? call(first, [second || item, item, number(i)]) : call(first, [item, number(i), target]), at));
      if (name === 'map') return { ...list([]), items: results.length === items?.length ? results : undefined, size, item: results[0] };
      if (name === 'flatMap') return { ...list([]), items: undefined, size: results[0]?.kind === 'rows' ? { rows: results[0].step, all: true } : size, item: results[0]?.kind === 'list' ? itemOf(results[0]) : results[0] };
      if (name === 'find' || name === 'findLast') return itemOf(target);
      if (isReduce) return results.at(-1)?.kind === 'none' ? second || unknown() : results.at(-1);
      if (name === 'filter' || /sort/i.test(name)) return target.kind === 'list' ? { ...target, items: undefined, item: itemOf(target) } : target;
      return name === 'forEach' || name === 'each' ? NONE : unknown();
    }
    if (!['list', 'rows'].includes(target.kind) && !target.size) return undefined;
    if (!LIST_METHODS.has(name)) return undefined;
    if (name === 'slice') {
      const [from, to] = [first?.value ?? 0, second ? second.value : null];
      const length = to !== null && to >= 0 && from >= 0 ? to - from : from < 0 ? -from : Infinity;
      return { ...list([]), items: items?.slice(from, to ?? undefined), size: cap(size, second?.of && second.value === null ? Infinity : length), item: itemOf(target) };
    }
    if (name === 'push' || name === 'unshift') { grow(target, args); return NONE; }
    if (name === 'join') return items?.every((item) => item.kind === 'text' || item.kind === 'none') ? joinText(items.filter((item) => item.kind === 'text' && !item.optional).flatMap((item, i) => (i ? [text(plain(first) ?? ','), item] : [item]))) : unknown();
    if (name === 'concat') return { ...list([]), items: items && first?.items ? [...items, ...first.items] : undefined, size: sizeOf(first)?.rows !== undefined ? sizeOf(first) : size, item: itemOf(target) };
    if (['at', 'pop', 'shift'].includes(name)) return itemOf(target);
    if (name === 'includes' || name === 'indexOf') return unknown();
    if (name === 'flat') { const inner = itemOf(target); return inner.kind === 'rows' ? { ...inner, size: { rows: inner.step, all: true } } : target; }
    return target;
  }

  /** `out.push(row)` inside a loop leaves a list as long as the loop. Inside an `if`, it may add nothing. */
  function grow(target, added) {
    if (target.kind !== 'list') return;
    const { loops, maybe } = state(), inside = loops[target.loops ?? 0];
    for (const value of added) {
      if (inside) {
        Object.assign(target, cut(target), { items: undefined });
        target.size = value.kind === 'spread' && value.value.kind === 'rows' ? { rows: value.value.step, all: true } : inside;
        target.item = value.kind === 'spread' ? itemOf(value.value) : value;
      } else if (value.kind === 'spread') Object.assign(target, cut(target, value.value), { size: sizeOf(value.value), item: itemOf(value.value) });
      else {
        const item = maybe > (target.level ?? 0) ? sometimes(value) : value;
        target.items?.push(item);
        target.tail?.push(item);
        if (target.size?.fixed !== undefined) target.size = { fixed: target.size.fixed + 1 };
      }
    }
  }

  /** `Promise.all([…])` waits for every query in the list. */
  const waitAll = (value, at) => (value?.kind === 'list' && value.items ? { ...value, items: value.items.map((item) => settle(item, at)) } : value ? settle(value, at) : unknown());

  function builtin(target, name, args, at) {
    if (name === 'toString' && ['number', 'text'].includes(target.kind)) return target;
    if (name === 'promisify' && args.length) return args[0]; // util.promisify(db.query)
    const owner = target.kind === 'external' && !target.from ? target.name : '', [first, second] = args;
    if (owner === 'Promise') {
      if (['all', 'allSettled', 'any', 'race'].includes(name)) return waitAll(first, at);
      return name === 'resolve' ? first || NONE : unknown();
    }
    if (owner === 'Math') {
      const values = args.map(asNumber);
      if (name === 'min') return least(values);
      if (name === 'max') return most(values);
      if (['ceil', 'floor', 'round', 'trunc', 'abs'].includes(name)) return values[0]?.value === null ? values[0] : number(Math[name](values[0]?.value ?? 0), values[0]);
      return unknown();
    }
    if (owner === 'Object') {
      if (name === 'values' && first?.kind === 'object' && !first.open) return list([...first.props.values()]);
      if (['keys', 'values', 'entries'].includes(name)) return first?.kind === 'object' && !first.open ? list([...first.props.keys()].map((key) => text(key))) : { ...list([]), items: undefined, size: sizeOf(first), item: unknown() };
      if (name === 'assign' && first?.kind === 'object') { for (const other of args.slice(1)) for (const [key, value] of other.props || []) first.props.set(key, other.optional ? sometimes(value) : value); return first; }
      return ['freeze', 'seal', 'fromEntries'].includes(name) ? first || unknown() : unknown();
    }
    if (owner === 'Array') {
      if (name !== 'from') return name === 'of' ? list(args) : unknown();
      const length = first?.kind === 'object' ? asNumber(first.props.get('length')) : null;
      const source = length ? { ...list([]), items: undefined, size: length.of || (length.value === null ? { unknown: true } : { fixed: length.value }), item: unknown() } : first;
      return isFunction(second) ? listMethod(source, 'map', [second], at) : source || unknown();
    }
    if (owner === 'Number' || owner === 'Number.parseInt') return /^parse/.test(name) ? asNumber(first) : name === 'MAX_SAFE_INTEGER' ? number(Infinity) : unknown();
    if (owner === 'JSON') return unknown({ request: isRequest(first) });
    return owner === 'console' ? NONE : undefined;
  }

  /** Built-in functions that are called by their name alone. */
  function globalCall(name, args) {
    if (['Number', 'parseInt', 'parseFloat', 'BigInt'].includes(name)) return asNumber(args[0]);
    if (name === 'String') return ['number', 'text'].includes(args[0]?.kind) ? args[0] : unknown({ request: isRequest(args[0]) });
    if (name === 'Array') return { ...list([]), items: undefined, size: args[0]?.value ? { fixed: args[0].value } : { unknown: true } };
    if (name === 'structuredClone') return args[0] || unknown();
    if (name === 'Boolean') return unknown();
    return undefined;
  }

  /** `new Set(ids)` and `new Map(rows)` hold as many items as they are made from. */
  function construct(name, args) {
    if (name === 'Set' || name === 'Map') return { ...list([]), items: args[0]?.items ?? (args.length ? undefined : []), size: args.length ? sizeOf(args[0]) : { fixed: 0 }, item: args.length ? itemOf(args[0]) : undefined };
    if (name === 'Array') return globalCall('Array', args);
    if (name === 'Promise') { // new Promise((resolve) => db.query(sql, (error, rows) => resolve(rows)))
      let result = null;
      if (args[0]?.kind === 'function') call(args[0], [native(([value]) => { result = result ? either(result, settle(value)) : settle(value); return NONE; })]);
      return result || unknown();
    }
    return undefined;
  }

  return { builtin, globalCall, construct, listMethod, each, waitAll, isFunction };
}

export const GLOBALS = new Set(['Promise', 'Math', 'Object', 'Array', 'Number', 'JSON', 'console', 'Set', 'Map', 'parseInt', 'parseFloat', 'String', 'BigInt', 'structuredClone', 'Date', 'Error']);
