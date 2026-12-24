import { TRACE_KINDS } from './impact/kinds.js';
import { camelCase, isDistinctive } from './impact/names.js';

// A pin is one column, env key or prompt that every suite highlights. It holds names only, never a value.

/** How a column is written everywhere: without the default schema. */
export const columnLabel = ({ schema, table, column }) => `${schema && schema !== 'public' ? `${schema}.` : ''}${table}.${column}`;

/** A column of a table in DB Schema, as the impact map and a pin name it. */
export const columnTarget = (table, column) => ({ kind: 'column', name: `${table.name}.${column.name}`, schema: table.schema, table: table.name, column: column.name });
export const envTarget = (key) => ({ kind: 'env', name: key, key });

/** What identifies it, however it was picked: from a table, from a list of names, or from the impact map. */
export function pinKey(target) {
  if (!target) return '';
  const kind = target.kind || target.id?.split(':')[0];
  if (kind === 'column') return `column:${target.table ? columnLabel(target) : target.id?.slice(7) || target.name}`;
  if (kind === 'env') return `env:${target.key || target.id?.slice(4) || target.name}`;
  return `prompt:${target.versionId || target.id?.slice(7).replace(/:\d+:/, ':') || target.name}`;
}

/** A pin that still finds its target after the project is opened again. */
export function makePin(target) {
  const key = pinKey(target), kind = key.slice(0, key.indexOf(':')), label = key.slice(kind.length + 1);
  if (kind === 'env') return { kind, name: label, key: label };
  if (kind === 'column') {
    const [column, table, schema] = label.split('.').reverse();
    return { kind, name: label, schema: schema || 'public', table, column };
  }
  const { id, texts, versionId } = target;
  return { kind, name: target.name || target.label, ...(versionId ? { versionId, texts } : { id }) };
}

export const pinNoun = (pin) => TRACE_KINDS.find((item) => item.id === pin.kind)?.noun || '';

/** 'pinned' for the pin itself, 'related' for something the same code uses, or ''. */
export function pinRelation(pin, related, target) {
  if (!pin) return '';
  const key = pinKey(target);
  if (key === pinKey(pin)) return 'pinned';
  return related?.has(key) ? 'related' : '';
}

/** Whether some text, such as a prompt or its schema, names the pinned column or key. */
export function mentionsPin(pin, text) {
  if (!pin || pin.kind === 'prompt') return false;
  const names = pin.kind === 'env' ? [pin.key] : [pin.column, camelCase(pin.column)];
  // A short name such as `id` or `name` turns up by accident, so only a quoted one counts.
  return names.some((name) => new RegExp(isDistinctive(name) || name.length > 5 ? `(?<![\\w$])${name}(?![\\w$])` : `["'\`{]${name}["'\`}]`).test(text));
}

/** The files the pin leads to, and what else their code uses. */
export function followResult(result) {
  if (!result || result.missing) return { files: new Map(), related: new Set(), list: [] };
  const files = new Map(result.findings.filter((f) => !f.virtual).map((f) => [f.path, f]));
  return { files, related: new Set(result.related.map(pinKey)), list: result.related };
}
