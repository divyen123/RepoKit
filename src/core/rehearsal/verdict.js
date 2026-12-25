import { tableLabel } from './film.js';

/**
 * Every table and column name the film ever shows, with the frames that show it. The keys are
 * `public.customers` and `public.customers.name`, because code knows names and not what they used to be.
 */
export function nameHistory(film) {
  const tables = new Map(), columns = new Map();
  let shown = new Map();
  const open = (map, key, entry, span) => { if (!map.has(key)) map.set(key, { key, ...entry, spans: [] }); map.get(key).spans.push({ to: Infinity, ...span }); };
  const close = (map, key, uid, at) => { const span = map.get(key).spans.find((s) => s.to === Infinity && (s.column || s.table) === uid); if (span) span.to = at; };
  const nameIn = (table, uid) => table?.columns.find((c) => c.uid === uid)?.name;
  for (const { index, tables: pictures } of film.frames) {
    const now = new Map(pictures.map((t) => [t.uid, t]));
    for (const [uid, old] of shown) {
      const table = now.get(uid);
      if (table === old) continue;
      if (table?.id !== old.id) close(tables, old.id, uid, index);
      for (const c of old.columns) if (table?.id !== old.id || nameIn(table, c.uid) !== c.name) close(columns, `${old.id}.${c.name}`, c.uid, index);
    }
    for (const [uid, table] of now) {
      const old = shown.get(uid), { id, schema, name } = table;
      if (table === old) continue;
      if (old?.id !== id) open(tables, id, { schema, name }, { from: index, table: uid });
      for (const c of table.columns) {
        if (old?.id !== id || nameIn(old, c.uid) !== c.name) open(columns, `${id}.${c.name}`, { schema, name, owner: id, column: c.name }, { from: index, table: uid, column: c.uid });
      }
    }
    shown = now;
  }
  return { tables, columns };
}

/** The names to look for in the code: `[{ schema, name, columns }]`. */
export function namesToFind({ tables, columns }) {
  const found = new Map([...tables.values()].map(({ key, schema, name }) => [key, { id: key, schema, name, columns: [] }]));
  for (const { owner, column } of columns.values()) found.get(owner).columns.push(column);
  return [...found.values()];
}

const RANK = { broken: 0, check: 1, waiting: 2, works: 3 };
const worstFirst = (a, b) => RANK[a.state] - RANK[b.state] || a.path.localeCompare(b.path);

const covers = (spans, at) => spans.some((s) => s.from <= at && at < s.to);

/**
 * Whether a name exists at a frame: 'here', 'gone' or 'later'. An app only sees the database between
 * migrations, so a name that comes back before the migration ends was never gone.
 */
export function nameStatus(entry, at, settled) {
  if (!entry || covers(entry.spans, at)) return 'here';
  if (!entry.spans.some((s) => s.to <= at)) return 'later';
  return covers(entry.spans, settled) ? 'here' : 'gone';
}

const lastSpan = (entry, at) => entry.spans.filter((s) => s.to <= at).reduce((a, b) => (b.to >= a.to ? b : a));

/** What an old name is called now, or null if it was dropped. */
function whereNow(frame, span) {
  const table = frame.tables.find((t) => t.uid === span.table);
  if (!span.column) return table ? { table: tableLabel(table) } : null;
  const column = table?.columns.find((c) => c.uid === span.column);
  return column ? { table: tableLabel(table), column: column.name } : null;
}

/** How a name reads in the code, such as `customers.name`. */
const labelOf = (entry) => entry.key.replace(/^public\./, '');

function oldName(frame, entry, use, kind) {
  const span = lastSpan(entry, frame.index);
  return { id: `${kind}:${entry.key}`, kind, label: labelOf(entry), tableUid: span.table, columnUid: span.column || '', since: span.to, now: whereNow(frame, span), sure: use.sure, steps: use.steps, line: use.line };
}

/**
 * How the project's code gets on with the database at one frame. Each file that reads a table is
 * 'broken' (uses an old name for sure), 'check' (may use one), 'waiting' (needs something that comes
 * later) or 'works'. `usage` comes from `findUsage`.
 */
export function judgeFrame(film, history, usage, at) {
  const frame = film.frames[at], settled = film.scenes[frame.scene]?.last ?? at, files = new Map();
  const fileFor = (use) => {
    if (!files.has(use.path)) files.set(use.path, { path: use.path, screen: use.screen, old: [], later: [], reads: new Set() });
    return files.get(use.path);
  };
  for (const [id, { found, columns }] of Object.entries(usage.tables)) {
    const entry = history.tables.get(id);
    if (!entry) continue;
    const viewed = frame.views.has(id), status = viewed ? 'here' : nameStatus(entry, at, settled);
    const moved = status === 'gone' && whereNow(frame, lastSpan(entry, at));
    for (const use of found) {
      const file = fileFor(use);
      if (status === 'gone') file.old.push(oldName(frame, entry, use, 'table'));
      else if (status === 'here') file.reads.add(labelOf(entry));
      else if (use.sure) file.later.push({ label: labelOf(entry), from: entry.spans[0].from });
    }
    // A table that is gone or not there yet speaks for its columns. A renamed one still has to say which columns changed too.
    if (viewed || status === 'later' || (status === 'gone' && !moved)) continue;
    for (const [column, uses] of Object.entries(columns)) {
      const known = history.columns.get(`${id}.${column}`), state = known ? nameStatus(known, at, settled) : 'here';
      for (const use of state === 'here' ? [] : uses) {
        if (state === 'later') { if (use.sure) fileFor(use).later.push({ label: labelOf(known), from: known.spans.find((s) => s.from > at).from }); continue; }
        const old = oldName(frame, known, use, 'column');
        if (!moved || old.now?.column !== column) fileFor(use).old.push(old);
      }
    }
  }
  const judged = [...files.values()].map((file) => {
    const sure = file.old.filter((o) => o.sure);
    const state = sure.length ? 'broken' : file.old.length ? 'check' : file.later.length ? 'waiting' : 'works';
    return { ...file, reads: [...file.reads], state, since: file.old.length ? Math.min(...(sure.length ? sure : file.old).map((o) => o.since)) : 0 };
  });
  return judged.sort(worstFirst);
}

/** The files that use one table or column, under any name it ever had, with how that name does at a frame. */
export function usersOf(film, history, usage, uid, at) {
  const settled = film.scenes[film.frames[at].scene]?.last ?? at, found = new Map();
  const add = (entry, uses = []) => {
    const status = nameStatus(entry, at, settled);
    for (const use of uses) {
      const user = { ...use, label: labelOf(entry), state: status === 'here' ? 'works' : status === 'later' ? 'waiting' : use.sure ? 'broken' : 'check' };
      const known = found.get(use.path);
      if (!known || RANK[user.state] < RANK[known.state]) found.set(use.path, user);
    }
  };
  for (const entry of history.tables.values()) if (entry.spans.some((s) => s.table === uid)) add(entry, usage.tables[entry.key]?.found);
  for (const entry of history.columns.values()) if (entry.spans.some((s) => s.column === uid)) add(entry, usage.tables[entry.owner]?.columns[entry.column]);
  return [...found.values()].sort((a, b) => b.screen - a.screen || worstFirst(a, b));
}

/** The tables and columns one file uses, by `uid`. A name that is gone leads to what it became. */
export function usedBy(history, usage, path, at) {
  const uids = new Set();
  const add = (entry, uses) => {
    if (!entry || !uses.some((use) => use.path === path)) return;
    const span = entry.spans.find((s) => s.from <= at && at < s.to) || (entry.spans.some((s) => s.to <= at) && lastSpan(entry, at));
    if (span) uids.add(span.column || span.table);
  };
  for (const [id, { found, columns }] of Object.entries(usage.tables)) {
    add(history.tables.get(id), found);
    for (const [column, uses] of Object.entries(columns)) add(history.columns.get(`${id}.${column}`), uses);
  }
  return uids;
}

/** Old names the code still uses at a frame, each with the files and the screens that use it. */
export function oldNames(judged) {
  const found = new Map();
  for (const file of judged) {
    for (const old of file.old) {
      if (!found.has(old.id)) found.set(old.id, { ...old, sure: false, files: [], screens: [] });
      const entry = found.get(old.id);
      entry.sure ||= old.sure;
      entry.files.push(file.path);
      if (file.screen) entry.screens.push(file.path);
    }
  }
  return [...found.values()];
}

/**
 * The state of every screen at any frame. A state only changes where a used name comes or goes, so only those
 * frames are judged.
 */
export function followScreens(film, history, usage) {
  const moments = new Set([0]);
  const watch = (entry) => {
    for (const { from, to } of entry?.spans || []) for (const at of [from, to]) if (at < film.frames.length) moments.add(at);
    // A name that comes back counts as here from the start of the migration that brings it back.
    for (const { from } of entry?.spans.slice(1) || []) moments.add(film.scenes[film.frames[from].scene]?.first ?? from);
  };
  for (const [id, { columns }] of Object.entries(usage.tables)) {
    watch(history.tables.get(id));
    for (const column of Object.keys(columns)) watch(history.columns.get(`${id}.${column}`));
  }
  const points = [...moments].sort((a, b) => a - b).map((at) => ({ at, states: new Map(judgeFrame(film, history, usage, at).filter((f) => f.screen).map((f) => [f.path, f.state])) }));
  return (at) => points.findLast((point) => point.at <= at).states;
}

/** The screens that change between two frames: some break, some may break, some work again, some have all they need for the first time. */
export function turnsAt(statesAt, from, at) {
  const turns = { broken: [], check: [], fixed: [], ready: [] };
  if (from === at) return turns;
  const before = statesAt(from);
  for (const [path, now] of statesAt(at)) {
    const was = before.get(path);
    if (now === was || now === 'waiting') continue;
    if (now !== 'works') turns[now].push(path);
    else turns[was === 'waiting' ? 'ready' : 'fixed'].push(path);
  }
  return turns;
}

/** For every cut of the film: how many screens are in trouble, which ones turn, and what is wrong with the SQL. */
export function markCuts(film, cuts, statesAt) {
  return cuts.map(({ from, at }) => {
    const states = [...statesAt(at).values()];
    return { broken: states.filter((s) => s === 'broken').length, check: states.filter((s) => s === 'check').length, turns: turnsAt(statesAt, from, at), notes: film.frames.slice(from + 1, at + 1).flatMap((f) => f.notes) };
  });
}
