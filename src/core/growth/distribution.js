import { createEstimator, SMALL } from './estimate.js';
import { tablesOf } from './plan.js';
import { kindOf } from './words.js';

export const controls = [
  ['customers', 'Customers or groups', 10, 2, 1000000],
  ['ownership', 'Largest group · % of rows', 70, 1, 99],
  ['popularity', 'Largest group · % of calls', 80, 0, 100],
  ['rpm', 'Route requests/min', 60, 0, 1000000],
  ['peak', 'Seasonal multiplier', 3, 1, 100],
  ['page', 'Page number', 50, 1, 1000000],
  ['size', 'Rows per page', 20, 1, 10000],
  ['hot', 'Frequently read records', 10, 1, 1000000],
  ['lookups', 'Extra key lookups/min', 120, 0, 1000000],
  ['inserts', 'Inserts/min', 10, 0, 1000000],
  ['indexes', 'Proposed extra indexes', 1, 0, 20],
];
export const defaults = Object.fromEntries(controls.map(([key, , value]) => [key, String(value)]));

function keysOf(query, table) {
  const fields = new Set();
  function collect(node) {
    if (!node) return;
    if (node.op === 'eq' && node.column && !node.fixed && query.relations.some((r) => r.table === table && (!node.key || r.key === node.key || node.key === table))) fields.add(node.column);
    for (const part of node.all || node.any || []) collect(part);
  }
  query.filter.forEach(collect);
  return [...fields];
}

export function workloads(lanes, model) {
  const tables = new Map(model.tables.map((t) => [t.id, t]));
  const choices = [];
  for (const { route } of lanes) {
    const found = new Map();
    for (const { query } of route.steps) {
      if (!query) continue;
      for (const id of tablesOf(query)) {
        if (!tables.has(id)) continue;
        if (!found.has(id)) found.set(id, new Set());
        for (const key of keysOf(query, id)) found.get(id).add(key);
      }
    }
    for (const [id, keys] of found) {
      const table = tables.get(id);
      const fields = [...keys].filter((field) => !table.indexes.some((index) => (index.primary || index.unique) && !index.where && index.columns.length === 1 && index.columns[0] === field));
      for (const column of fields.length ? fields : [null]) {
        choices.push({ route, table, column, name: kindOf(route) + ' ' + route.path + ' · ' + id + (column ? '.' + column : '') });
      }
    }
  }
  return choices.sort((a, b) => Number(!!b.column) - Number(!!a.column) || a.name.localeCompare(b.name));
}

// The list comparison counts entries visited with an ordered index, independently of the route estimator.
export function pageReads(matches, page, size) {
  const skip = (page - 1) * size;
  const cursor = Math.max(0, Math.min(size, matches - skip));
  return { matches, offset: Math.min(matches, skip + size), cursor };
}

export function distribution(model, choice, rows, options, fixes, values) {
  if (!choice) return { error: 'No modeled table is available.' };
  const { table, column, route } = choice;
  const count = options.small?.includes(table.id) ? Math.min(rows, SMALL) : rows;
  for (const [key, label, , min, max] of controls) {
    const limit = ['hot', 'customers'].includes(key) ? Math.min(count, max) : max;
    if (!/^\d+$/.test(String(values[key])) || Number(values[key]) < min || Number(values[key]) > limit) return { error: label + ' must be a whole number from ' + min + ' to ' + limit + '.' };
  }
  const settings = Object.fromEntries(controls.map(([key]) => [key, Number(values[key])]));
  const { customers, ownership, popularity, rpm, peak, page, size, hot, lookups, inserts, indexes } = settings;
  const large = Math.round(count * ownership / 100), rest = customers - 1;
  if (count - large < rest || large < (count - large) / rest) return { error: 'Adjust the group count or ownership so each group has a row and the largest group is largest.' };
  const small = (count - large) / rest;
  const weight = popularity / 100, mix = (a, b) => a * weight + b * (1 - weight);
  const group = (matches) => {
    const list = pageReads(matches, page, size);
    if (!column) return list;
    const estimate = createEstimator(model, { ...options, fixes, distribution: { table: table.id, column, fraction: matches / count } });
    const { read, returned } = estimate.sums(route, rows);
    return { ...list, read, returned };
  };
  const biggest = group(large), others = group(small), even = group(count / customers);
  const active = fixes.filter((fix) => fix.kind === 'index' && fix.table === table.id).reduce((n, fix) => n + 1 + (fix.also?.length || 0), 0);
  function workload(factor) {
    const calls = rpm * factor;
    return {
      calls, evenReads: column ? Math.round(calls * even.read) : null,
      skewedReads: column ? Math.round(calls * mix(biggest.read, others.read)) : null,
      offset: Math.round(calls * mix(biggest.offset, others.offset)), cursor: Math.round(calls * mix(biggest.cursor, others.cursor)),
      hotReads: lookups * factor, perRecord: lookups * factor / hot,
      baseEntries: inserts * factor * table.indexes.length, extraEntries: inserts * factor * (indexes + active),
    };
  }
  return { name: choice.name, rows: count, settings, assumptions: options, active, existing: table.indexes.length, biggest, others, even,
    normal: workload(1), seasonal: workload(peak), fixes: fixes.map((fix) => fix.title) };
}
