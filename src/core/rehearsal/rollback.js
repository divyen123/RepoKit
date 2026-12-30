import { rollbackSection, splitStatements, stripSqlComments, withoutRollbacks } from '../sqlText.js';
import { buildFilm, tableLabel } from './film.js';
import { sqlName, sqlTable } from './words.js';

const facts = { type: 'type', nullable: 'nullable', defaultValue: 'default', generated: 'generation', primaryKey: 'primary key', unique: 'unique', foreignKey: 'foreign key' };
const describe = (v) => v == null ? 'none' : String(v);

// Names determine whether code can find an object again. Identity determines whether its data survived.
export function schemaDifferences(before, after) {
  const differences = [];
  function compare(left, right, label, name, inspect) {
    const old = new Map(left.map((item) => [name(item), item]));
    const now = new Map(right.map((item) => [name(item), item]));
    for (const [key, item] of old) {
      if (!now.has(key)) differences.push(`Missing ${label} ${key}`);
      else inspect?.(item, now.get(key));
    }
    for (const key of now.keys()) if (!old.has(key)) differences.push(`Extra ${label} ${key}`);
  }
  compare(before.tables, after.tables, 'table', tableLabel, (table, next) => {
    const owner = tableLabel(table);
    compare(table.columns, next.columns, 'column', (c) => `${owner}.${c.name}`, (column, restored) => {
      for (const [prop, label] of Object.entries(facts)) {
        if (column[prop] !== restored[prop]) differences.push(`${owner}.${column.name} · ${label} was ${describe(column[prop])}, now ${describe(restored[prop])}`);
      }
    });
    compare(table.checks, next.checks, 'check', (c) => `${owner}.${c.name} (${c.expression})`);
  });
  compare(before.links, after.links, 'reference', (link) => `${link.from} → ${link.to}`);
  compare([...before.views], [...after.views], 'view', (id) => id);
  return differences;
}

/** Build a complete suggestion only when every step has a simple inverse. */
export function rollbackDraft(film, scene) {
  if (scene.rollback) return scene.rollback;
  const inline = rollbackSection(scene.sql);
  if (inline) return { sql: inline, path: scene.path || 'Your change' };
  const lines = [];
  for (let index = scene.last; index >= scene.first; index--) {
    const frame = film.frames[index], before = film.frames[index - 1];
    for (const c of [...frame.changes].reverse()) {
      const table = frame.tables.find((t) => t.uid === c.table);
      if (!table) return { sql: '' };
      const alter = `ALTER TABLE ${sqlTable(table)}`;
      if (c.kind === 'rename-column') lines.push(`${alter} RENAME COLUMN ${sqlName(c.name)} TO ${sqlName(c.was)};`);
      else if (c.kind === 'rename-table') {
        const old = before.tables.find((t) => t.uid === table.uid);
        if (old.schema !== table.schema) return { sql: '' };
        lines.push(`${alter} RENAME TO ${sqlName(old.name)};`);
      } else if (c.kind === 'add-column') lines.push(`${alter} DROP COLUMN ${sqlName(c.name)};`);
      else if (c.kind === 'add-table') lines.push(`DROP TABLE ${sqlTable(table)};`);
      else return { sql: '' };
    }
  }
  return { sql: lines.join('\n') };
}

function inspect(frames, sql, phase, result) {
  const issue = (kind, text) => result[kind].add(`${phase} · ${text}`);
  for (const frame of frames) {
    for (const note of frame.notes) issue(note.tone === 'stop' ? 'errors' : 'warnings', note.text);
    for (const change of frame.changes) {
      if (change.kind === 'drop-table') issue('risks', `Dropping ${change.name} can erase all its rows.`);
      if (change.kind === 'drop-column') issue('risks', `Dropping ${change.owner}.${change.name} can erase its values. Recreating the column cannot recover them.`);
      if (change.kind === 'change-column' && change.what === 'type') issue('risks', `Converting ${change.owner}.${change.name} from ${change.from} to ${change.to} may lose data.`);
    }
  }
  let tableStatements = 0;
  for (const { text } of splitStatements(stripSqlComments(sql))) {
    const first = text.trim().split(/\s+/)[0].toUpperCase();
    if (/^(DELETE|UPDATE|INSERT|TRUNCATE|MERGE)$/.test(first)) issue('risks', `${first} changes data. Row contents are not simulated.`);
    else if (/^(?:CREATE|ALTER|DROP|RENAME)\s+TABLE\b/i.test(text.trim())) tableStatements++;
    else if (first && !/^(?:BEGIN|COMMIT|END)$/.test(first)) {
      issue('warnings', `The simulator cannot verify this ${first} statement.`);
    }
  }
  if (tableStatements > frames.reduce((n, f) => n + f.changes.length, 0)) {
    issue('warnings', 'Some table statements made no modeled change. Check their syntax and effects.');
  }
}

/** Stop at the selected migration, then run only its reverse. Never mutate or execute the original SQL. */
export function simulateRollback(film, scene, sql) {
  const forward = scene === film.scenes.at(-1) ? film : buildFilm(film.scenes.slice(0, scene.index + 1));
  const before = forward.frames[scene.first - 1], applied = forward.frames.at(-1);
  const down = rollbackSection(sql) || sql;
  const undone = buildFilm([{ title: 'Rollback', sql: down }], forward);
  const after = undone.frames.at(-1);
  const result = { errors: new Set(), warnings: new Set(), risks: new Set() };
  const upSteps = forward.frames.slice(scene.first), downSteps = undone.frames.slice(forward.frames.length);
  inspect(upSteps, withoutRollbacks(scene.sql), 'Migration', result);
  inspect(downSteps, down, 'Rollback', result);
  if (!downSteps.some((frame) => frame.changes.length)) result.warnings.add('No rollback change to tables or columns was detected.');
  if (before.tables.some((t) => t.open)) result.warnings.add('The starting schema is incomplete. Verify the inferred tables and columns.');
  const differences = schemaDifferences(before, after);
  const status = result.errors.size ? 'Simulation blocked' : differences.length ? 'Incomplete rollback' :
    result.warnings.size ? 'Review required' : result.risks.size ? 'Schema matches with data risks' : 'Schema matches';
  return {
    status, differences, errors: [...result.errors], warnings: [...result.warnings], risks: [...result.risks],
    counts: [before, applied, after].map(({ tables }) => ({ tables: tables.length, columns: tables.reduce((n, t) => n + t.columns.length, 0) })),
    forward: upSteps.flatMap((frame) => frame.changes), reverse: downSteps.flatMap((frame) => frame.changes),
  };
}
