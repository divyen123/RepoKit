import { applySchemaChanges, NAME, TABLE_NAME } from '../pgSchemaChanges.js';
import { readTables } from '../pgSchemaParser.js';
import { splitQualifiedName, splitStatements, splitTopLevelCommas, stripSqlComments, withoutRollbacks } from '../sqlText.js';

// Runs SQL migrations one statement at a time and keeps a picture of the tables after each change.
// A table or column keeps its `uid` for life, so a renamed column is the same column with another name.
// Pictures share the tables that stay the same. A statement works on copies of the ones it changes.

const START = '(?:^|\\b(?:BEGIN|THEN)\\s+)';
const CREATE_TABLE = new RegExp(`${START}CREATE\\s+(TEMP(?:ORARY)?\\s+)?(?:UNLOGGED\\s+|FOREIGN\\s+)?TABLE\\s+(IF\\s+NOT\\s+EXISTS\\s+)?(${TABLE_NAME})\\s*([\\s\\S]*)$`, 'i');
const ALTER_TABLE = new RegExp(`(${START}ALTER\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?(?:ONLY\\s+)?(${TABLE_NAME})\\s*\\*?)([\\s\\S]*)$`, 'i');
const RENAME_TABLE = new RegExp(`^RENAME\\s+TABLE\\s+([\\s\\S]+)$`, 'i');
const OTHER_CHANGE = new RegExp(`${START}(?:DROP\\s+TABLE|(?:CREATE|ALTER)\\s+TYPE)\\s`, 'i');
const VIEW = new RegExp(`^(CREATE|DROP)\\s+(?:OR\\s+REPLACE\\s+)?(?:TEMP(?:ORARY)?\\s+)?(?:RECURSIVE\\s+)?(?:MATERIALIZED\\s+)?VIEW\\s+(?:IF\\s+(?:NOT\\s+)?EXISTS\\s+)?(${TABLE_NAME}(?:\\s*,\\s*${TABLE_NAME})*)`, 'i');
const FUNCTION_BODY = /(\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\b[^;$]*)(\$\w*\$)([\s\S]*?)\2/gi;
/** Changes the diagram can show. `ENABLE ROW LEVEL SECURITY` or `OWNER TO` say nothing about the columns. */
const VISIBLE_ACTION = /^\s*(?:ADD|DROP|RENAME|ALTER|SET\s+SCHEMA|CHANGE|MODIFY)\b/i;

const idOf = (raw) => { const { schema, name } = splitQualifiedName(raw); return `${schema}.${name}`; };
export const tableLabel = (table) => (table.schema === 'public' ? table.name : `${table.schema}.${table.name}`);
const labelOf = (id) => id.replace(/^public\./, '');
const cloneTable = (table) => ({ ...table, columns: table.columns.map((c) => ({ ...c })), checks: table.checks.map((c) => ({ ...c })) });

/** The script without comments, rollback steps and function bodies. Line numbers stay the same. */
function readable(sql) {
  const text = stripSqlComments(withoutRollbacks(String(sql || '').replace(/\r\n?/g, '\n')))
    .replace(FUNCTION_BODY, (_, head, tag, body) => head + tag + body.replace(/[^\n]/g, ' ') + tag);
  // MySQL and SQLite quote names with backticks.
  return text.includes('`') ? text.replace(/\\['"\\]/g, '  ').replace(/`([^`]+)`/g, '"$1"') : text;
}

/** Puts the MySQL way to change a column into the words PostgreSQL uses. */
function translateAction(action) {
  const retype = (name, definition) => [`ALTER COLUMN ${name} TYPE ${definition}`, `ALTER COLUMN ${name} ${/\bNOT\s+NULL\b/i.test(definition) ? 'SET' : 'DROP'} NOT NULL`];
  let match = action.match(new RegExp(`^CHANGE\\s+(?:COLUMN\\s+)?(${NAME})\\s+(${NAME})\\s+([\\s\\S]+)$`, 'i'));
  if (match) return [...(match[1] === match[2] ? [] : [`RENAME COLUMN ${match[1]} TO ${match[2]}`]), ...retype(match[2], match[3])];
  match = action.match(new RegExp(`^MODIFY\\s+(?:COLUMN\\s+)?(${NAME})\\s+([\\s\\S]+)$`, 'i'));
  if (match) return retype(match[1], match[2]);
  match = action.match(/^DROP\s+FOREIGN\s+KEY\s+([\s\S]+)$/i);
  if (match) return [`DROP CONSTRAINT ${match[1]}`];
  match = action.match(new RegExp(`^RENAME\\s+(?:AS\\s+)?("(?:[^"]|"")+")$`, 'i'));
  if (match) return [`RENAME TO ${match[1]}`];
  return /^(?:ADD|DROP|RENAME)\s+(?:(?:FULLTEXT|SPATIAL)\s+)?(?:INDEX|KEY)\s+(?:"|\()|^DROP\s+PRIMARY\s+KEY/i.test(action) ? [] : [action];
}

const COLUMN_FACTS = [['type', 'type'], ['nullable', 'nullable'], ['defaultValue', 'default'], ['primaryKey', 'key']];

/** What changed from one picture to a later one, told by `uid`. */
export function compareFrames(before, { tables, links }) {
  const changes = [], now = new Map(tables.map((t) => [t.uid, t])), was = new Map(before.tables.map((t) => [t.uid, t]));
  for (const [table, old] of was) if (!now.has(table)) changes.push({ kind: 'drop-table', table, name: tableLabel(old) });
  for (const [uid, table] of now) {
    const old = was.get(uid), label = tableLabel(table);
    if (!old) changes.push({ kind: 'add-table', table: uid, name: label, columns: table.columns.length });
    if (!old || old === table) continue;
    if (old.id !== table.id) changes.push({ kind: 'rename-table', table: uid, name: label, was: tableLabel(old) });
    const columns = new Map(table.columns.map((c) => [c.uid, c])), known = new Map(old.columns.map((c) => [c.uid, c]));
    for (const [column, c] of known) if (!columns.has(column)) changes.push({ kind: 'drop-column', table: uid, column, name: c.name, owner: label });
    for (const [column, c] of columns) {
      const previous = known.get(column), base = { table: uid, column, name: c.name, owner: label };
      if (!previous) { changes.push({ kind: 'add-column', ...base, required: !c.nullable && c.defaultValue === null && !c.generated }); continue; }
      if (previous.name !== c.name) changes.push({ kind: 'rename-column', ...base, was: previous.name });
      for (const [field, what] of COLUMN_FACTS) {
        if (previous[field] !== c[field] && !(what === 'nullable' && previous.primaryKey !== c.primaryKey)) changes.push({ kind: 'change-column', ...base, what, from: previous[field], to: c[field] });
      }
    }
  }
  const added = new Set(changes.filter((c) => c.kind === 'add-table').map((c) => c.table));
  const linked = new Set(links.map((l) => l.id)), linkedBefore = new Set(before.links.map((l) => l.id));
  for (const l of links) if (!linkedBefore.has(l.id) && !added.has(l.table)) changes.push({ kind: 'add-link', ...l });
  for (const l of before.links) if (!linked.has(l.id) && now.has(l.table) && now.has(l.target)) changes.push({ kind: 'drop-link', ...l });
  return changes;
}

/** A table or column by `uid`, as it is at a frame. If it is not there, the nearest picture that has it. */
export function findInFilm(film, uid, at) {
  const look = (frame) => {
    for (const table of frame?.tables || []) {
      const column = table.columns.find((c) => c.uid === uid);
      if (column || table.uid === uid) return { table, column };
    }
    return null;
  };
  for (let away = 0; away < film.frames.length; away++) {
    const found = look(film.frames[at - away]) || look(film.frames[at + away]);
    if (found) return { ...found, isHere: !away };
  }
  return null;
}

/** The steps that made and changed a table or column, as `{ frame, changes }`. A column can be as old as its table. */
export function lifeOf(film, uid) {
  const steps = film.frames.map(({ index, changes }) => ({ frame: index, changes: changes.filter((c) => c.column === uid || (c.table === uid && !c.column)) })).filter((s) => s.changes.length);
  if (steps[0]?.changes[0].kind.startsWith('add-')) return steps;
  const first = film.frames.find((f) => f.tables.some((t) => t.columns.some((c) => c.uid === uid)));
  const table = first?.tables.find((t) => t.columns.some((c) => c.uid === uid)), made = first?.changes.filter((c) => c.kind === 'add-table' && c.table === table.uid) || [];
  return made.length ? [{ frame: first.index, changes: made }, ...steps] : steps;
}

/** A row of new columns or new links reads as one step. */
function joins(frame, changes, notes) {
  const kinds = new Set([...frame.changes, ...changes].map((c) => c.kind));
  if (notes.length || frame.notes.length || kinds.size !== 1) return false;
  return kinds.has('add-link') || (kinds.has('add-column') && new Set([...frame.changes, ...changes].map((c) => c.table)).size === 1);
}

/**
 * The film of a project's migrations: `frames` hold the tables after each step, `scenes` one entry per migration.
 * Frame 0 is the database before the first migration. Give a `film` to play more migrations after its last frame.
 */
export function buildFilm(migrations, film = null) {
  const end = film?.end;
  const state = { tableMap: new Map(end?.tableMap), relations: [...(end?.relations || [])], enums: structuredClone(end?.enums || {}), createdAt: new Map(),
    views: new Set(end?.views), hidden: new Set(end?.hidden), past: new Map(end?.past), born: new Map(end?.born), next: end?.next || 1 };
  const frames = film ? [...film.frames] : [{ index: 0, scene: -1, tables: [], links: [], views: new Set(), changes: [], notes: [], line: 0, endLine: 0 }];
  const scenes = film ? [...film.scenes] : [];
  let before = null, notes = [], scene = null;

  const stop = (text) => { if (!notes.some((n) => n.text === text)) notes.push({ tone: 'stop', text }); };

  /** A table or column that is changed but never made was there before the first migration. */
  function seed(id, column, working) {
    if (!column) {
      const at = id.indexOf('.'), table = { id, schema: id.slice(0, at), name: id.slice(at + 1), columns: [], checks: [], comment: '', uid: `t${state.next++}`, open: true, before: true };
      for (const frame of frames) frame.tables.push(table);
      before.tables.set(id, table);
      const copy = cloneTable(table);
      state.tableMap.set(id, copy);
      return copy;
    }
    const made = { name: column, type: '', primaryKey: false, foreignKey: false, nullable: true, unique: false, defaultValue: null, generated: '', comment: '', uid: `c${state.next++}`, before: true };
    const pictures = new Set([...before.tables.values()].filter((t) => t.uid === working.uid));
    for (const frame of frames) for (const table of frame.tables) if (table.uid === working.uid) pictures.add(table);
    const place = (columns, item) => columns.splice(columns.findLastIndex((c) => c.before) + 1, 0, item);
    for (const table of pictures) place(table.columns, { ...made });
    place(working.columns, made);
    return made;
  }

  function missing({ table, column, optional }) {
    if (optional || state.hidden.has(table)) return undefined;
    const key = column ? `${table}.${column}` : table, label = labelOf(key), owner = state.tableMap.get(table);
    if (state.past.has(key)) stop(`${label} ${state.past.get(key)}, so this step cannot run.`);
    else if (!film && (!column || owner.open)) return seed(table, column, owner);
    else if (!column) stop(`There is no table ${label} at this point, so this step cannot run.`);
    else if (owner.open) notes.push({ tone: 'warn', text: `These migrations never mention ${label}. Check that the column exists.` });
    else stop(`${labelOf(table)} has no column ${column} at this point, so this step cannot run.`);
    return undefined;
  }

  const taken = ({ table, column }) => stop(column ? `${labelOf(table)} already has a column ${column}, so this step cannot run.` : `The table ${labelOf(table)} already exists, so this step cannot run.`);

  function linksNow() {
    const links = new Map();
    for (const r of state.relations) {
      const from = state.tableMap.get(r.fromTable), to = state.tableMap.get(r.toTable), column = from?.columns.find((c) => c.name === r.fromColumn);
      if (!column || !to) continue;
      const other = to.columns.find((c) => c.name === r.toColumn), id = `${column.uid}>${to.uid}`;
      links.set(id, { id, table: from.uid, column: column.uid, target: to.uid, targetColumn: other?.uid || '', from: `${tableLabel(from)}.${column.name}`, to: `${tableLabel(to)}.${r.toColumn}` });
    }
    return [...links.values()];
  }

  function createTable(text, [, temporary, optional, raw, rest]) {
    const id = idOf(raw);
    if (temporary || /^PARTITION\s+OF\b/i.test(rest)) { state.hidden.add(id); return; }
    if (state.tableMap.has(id)) { if (!optional) taken({ table: id }); return; }
    const { tableMap, relations } = readTables(text);
    const { schema, name } = splitQualifiedName(raw);
    const table = tableMap.get(id) || { id, schema, name, columns: [], checks: [], comment: '' };
    const copied = rest.match(new RegExp(`^AS\\s+SELECT\\s+\\*\\s+FROM\\s+(${TABLE_NAME})|\\(\\s*LIKE\\s+(${TABLE_NAME})`, 'i'));
    const source = copied && state.tableMap.get(idOf(copied[1] || copied[2]));
    if (source) table.columns.push(...source.columns.map((c) => ({ ...c, uid: undefined, ...(copied[1] ? { primaryKey: false, nullable: true, defaultValue: null } : {}) })));
    table.open = !rest.startsWith('(') || /\)\s*INHERITS\s*\(/i.test(rest) || Boolean(copied && !source);
    state.tableMap.set(id, table);
    state.relations.push(...relations);
  }

  function changeTables(text) {
    // Pictures already taken keep their tables, so every change starts from a copy.
    state.relations = state.relations.map((r) => ({ ...r }));
    const alter = text.match(ALTER_TABLE);
    if (alter) {
      const id = idOf(alter[2]), table = state.tableMap.get(id), actions = splitTopLevelCommas(alter[3]).flatMap(translateAction);
      if (!table && !actions.some((action) => VISIBLE_ACTION.test(action))) return;
      if (table) state.tableMap.set(id, cloneTable(table));
      if (actions.length) applySchemaChanges(`${alter[1]} ${actions.join(', ')}`, { ...state, missing, taken });
      return;
    }
    if (/\bALTER\s+TYPE\s/i.test(text)) for (const [id, table] of state.tableMap) state.tableMap.set(id, cloneTable(table));
    applySchemaChanges(text, { ...state, missing, taken });
  }

  function run(text) {
    const create = text.match(CREATE_TABLE), view = !create && text.match(VIEW), rename = text.match(RENAME_TABLE);
    if (create) createTable(text, create);
    else if (view) for (const raw of view[2].split(',')) state.views[/^create/i.test(view[1]) ? 'add' : 'delete'](idOf(raw));
    else if (rename) for (const pair of splitTopLevelCommas(rename[1])) changeTables(`ALTER TABLE ${pair.replace(/\s+TO\s+/i, ' RENAME TO ')}`);
    else if (ALTER_TABLE.test(text) || OTHER_CHANGE.test(text)) changeTables(text);
    for (const table of state.tableMap.values()) {
      table.uid ||= `t${state.next++}`;
      if (!state.born.has(table.uid)) state.born.set(table.uid, table.before ? -1 : scene.index);
      for (const column of table.columns) column.uid ||= `c${state.next++}`;
    }
  }

  /** Remembers where a name went, to explain a later step that still asks for it. */
  function remember(changes) {
    const where = `in “${scene.title}”`, ids = new Map([...before.tables.values()].map((t) => [t.uid, t.id]));
    for (const c of changes) {
      const id = ids.get(c.table);
      if (c.kind === 'drop-table') state.past.set(id, `was dropped ${where}`);
      if (c.kind === 'rename-table') state.past.set(id, `was renamed to ${c.name} ${where}`);
      if (c.kind === 'drop-column') state.past.set(`${id}.${c.name}`, `was dropped ${where}`);
      if (c.kind === 'rename-column') state.past.set(`${id}.${c.was}`, `was renamed to ${c.name} ${where}`);
    }
  }

  const picture = (more) => ({ scene: scene.index, tables: [...state.tableMap.values()], links: linksNow(), views: new Set(state.views), ...more });

  for (const migration of migrations) {
    scene = { ...migration, index: scenes.length, first: frames.length, last: frames.length };
    const sql = readable(migration.sql);
    let cursor = 0, line = 1;
    for (const { text, at } of splitStatements(sql)) {
      for (; cursor < at; cursor++) if (sql[cursor] === '\n') line++;
      before = { tables: new Map(state.tableMap), links: frames.at(-1).links };
      notes = [];
      run(text);
      const now = { tables: [...state.tableMap.values()], links: linksNow() }, last = frames.at(-1);
      const changes = compareFrames({ tables: [...before.tables.values()], links: before.links }, now);
      if (!changes.length && !notes.length) {
        // A view can take over the name of a table that just moved, so the step before it has to know.
        if (last.scene === scene.index) last.views = new Set(state.views);
        continue;
      }
      const isForced = /\bcascade\b/i.test(text);
      for (const c of changes) {
        // PostgreSQL refuses to drop what another table still points at.
        const users = isForced || !/^drop-(?:table|column)$/.test(c.kind) ? [] : before.links.filter((l) => l.table !== c.table && (c.column ? l.targetColumn === c.column : l.target === c.table) && now.tables.some((t) => t.uid === l.table));
        if (users.length) stop(`${[...new Set(users.map((l) => l.from))].join(', ')} still ${users.length === 1 ? 'points' : 'point'} at ${c.column ? `${c.owner}.${c.name}` : c.name}, so this step fails without CASCADE.`);
        if (c.required && state.born.get(c.table) !== scene.index) notes.push({ tone: 'warn', text: `Fails if ${c.owner} already has rows: ${c.name} is required and has no default.` });
      }
      remember(changes);
      const endLine = line + (text.match(/\n/g) || []).length;
      if (last.scene === scene.index && joins(last, changes, notes)) Object.assign(last, picture({ changes: [...last.changes, ...changes], endLine }));
      else frames.push(picture({ index: frames.length, changes, notes, line, endLine }));
    }
    if (frames.length === scene.first) frames.push(picture({ index: frames.length, changes: [], notes: [], line: 0, endLine: 0 }));
    scene.last = frames.length - 1;
    scenes.push(scene);
  }
  return { frames, scenes, end: state };
}
