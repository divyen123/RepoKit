import { compareFrames, tableLabel } from './film.js';

/** The size of a table card on the stage, in pixels. */
export const CARD = { width: 236, head: 40, row: 28, foot: 6 };
const GAP_X = 68, GAP_Y = 32, WINDOW_SHAPE = 1.7;
/** Free space around the tables, with more of it at the bottom for the caption, and how far the camera goes in and out. */
const ROOM = 28, ROOM_BELOW = 112, READABLE = 0.66, CLOSEST = 1.05, WIDEST = 0.3;

export const cardHeight = (rows) => CARD.head + rows * CARD.row + (rows ? CARD.foot : 0);

/** What one move goes over: a single step, or a whole migration at once. */
export function cutFilm(film, by) {
  if (by === 'migration') return [{ at: 0, from: 0, scene: -1 }, ...film.scenes.map((s) => ({ at: s.last, from: s.first - 1, scene: s.index }))];
  return film.frames.map(({ index, scene }) => ({ at: index, from: Math.max(0, index - 1), scene }));
}

/** Which column of the stage each table goes to: right of the tables it points at, and next to the ones that point at it. */
function findColumns(ids, links) {
  const targets = new Map(ids.map((id) => [id, new Set()])), users = new Map(ids.map((id) => [id, new Set()])), depth = new Map(), column = new Map();
  for (const { table, target } of links) if (table !== target) { targets.get(table).add(target); users.get(target).add(table); }
  const depthOf = (id, above = new Set()) => {
    if (!depth.has(id)) {
      const path = new Set(above).add(id), next = [...targets.get(id)].filter((t) => !path.has(t)).map((t) => 1 + depthOf(t, path));
      depth.set(id, Math.max(0, ...next));
    }
    return depth.get(id);
  };
  for (const id of ids) depthOf(id);
  for (const id of [...ids].sort((a, b) => depth.get(b) - depth.get(a))) {
    const near = [...users.get(id)].filter((u) => column.has(u)).map((u) => column.get(u) - 1);
    column.set(id, near.length ? Math.max(depth.get(id), Math.min(...near)) : depth.get(id));
  }
  return { column, targets };
}

/**
 * One fixed place for every table the film ever shows, so tables stay put while the film plays.
 * Tables that are not in `known`, such as those of a draft, go beside the rest. The height has room for every column.
 */
export function layoutFilm(film, known = null) {
  const heights = new Map(), links = new Map(), places = { ...known };
  for (const frame of film.frames) {
    for (const table of frame.tables) heights.set(table.uid, Math.max(heights.get(table.uid) || 0, cardHeight(table.columns.length + 1)));
    for (const link of frame.links) links.set(`${link.table}>${link.target}`, link);
  }
  const ids = [...heights.keys()].filter((id) => !places[id]), space = [...heights.values()].reduce((sum, height) => sum + height + GAP_Y, 0) * (CARD.width + GAP_X);
  // Wraps a long column, so the whole stage is about as wide as a window.
  const most = Math.max(Math.sqrt(space / WINDOW_SHAPE), ...ids.map((id) => heights.get(id)));
  let x = Math.max(-GAP_X, ...Object.values(places).map((p) => p.x + CARD.width)) + GAP_X;
  const { column, targets } = known ? { column: new Map(ids.map((id) => [id, 0])), targets: new Map() } : findColumns(ids, links.values());
  const middle = (id) => { const near = [...(targets.get(id) || [])].filter((t) => places[t]).map((t) => places[t].y + places[t].height / 2); return near.length ? near.reduce((a, b) => a + b) / near.length : Infinity; };
  for (let at = 0; at <= Math.max(-1, ...column.values()); at++) {
    const stack = ids.filter((id) => column.get(id) === at).map((id) => ({ id, middle: middle(id) })).sort((a, b) => (a.middle === b.middle ? 0 : a.middle - b.middle));
    let y = 0;
    stack.forEach(({ id }, i) => {
      const height = heights.get(id);
      if (i && y + height > most) { x += CARD.width + GAP_X; y = 0; }
      places[id] = { x, y, height };
      y += height + GAP_Y;
    });
    if (stack.length) x += CARD.width + GAP_X;
  }
  return places;
}

/** The space that some tables take up together. */
export function boundsOf(boxes) {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + CARD.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
}

const roomBelow = (view) => Math.min(ROOM_BELOW, view.height / 4);

/**
 * Where the camera goes, as the offset and zoom of the canvas. It shows the whole stage while the tables are big
 * enough to read. Otherwise it stays that close and goes to the `action`, but never looks past the last table.
 */
export function aimCamera(view, whole, action) {
  const free = { width: view.width - 2 * ROOM, height: view.height - ROOM - roomBelow(view) }, fit = (area) => Math.min(free.width / area.width, free.height / area.height);
  const zoom = Math.max(WIDEST, Math.min(CLOSEST, Math.max(fit(whole), Math.min(READABLE, fit(action)))));
  const along = (at, size) => {
    const rest = free[size] - whole[size] * zoom, middle = free[size] / 2 - (action[at] + action[size] / 2 - whole[at]) * zoom;
    return ROOM + (rest >= 0 ? rest / 2 : Math.max(rest, Math.min(0, middle))) - whole[at] * zoom;
  };
  return { x: along('x', 'width'), y: along('y', 'height'), zoom, isWhole: fit(whole) >= zoom };
}

/** Whether the camera already has an area in view, above the caption. */
export function isInView(view, { x, y, zoom }, area) {
  return area.x * zoom + x >= 0 && area.y * zoom + y >= 0 && (area.x + area.width) * zoom + x <= view.width && (area.y + area.height) * zoom + y <= view.height - roomBelow(view);
}

/** A small picture of the stage for the film strip, as one SVG path for each kind of table. */
export function drawCell(film, { from, at }, places) {
  const frame = film.frames[at], before = film.frames[from], was = new Set(before.tables.map((t) => t.uid)), now = new Set(frame.tables.map((t) => t.uid));
  const touched = new Set(from === at ? [] : compareFrames(before, frame).map((c) => c.table)), paths = { same: '', added: '', changed: '', dropped: '' };
  const draw = (kind, { uid, columns }) => { paths[kind] += `M${places[uid].x} ${places[uid].y}h${CARD.width}v${cardHeight(columns.length)}h-${CARD.width}z`; };
  for (const table of frame.tables) draw(!was.has(table.uid) ? 'added' : touched.has(table.uid) ? 'changed' : 'same', table);
  for (const table of before.tables) if (!now.has(table.uid)) draw('dropped', table);
  return paths;
}

/** Puts dropped columns back between their old neighbours. */
function withDropped(columns, before) {
  const rows = [...columns], here = new Set(columns.map((c) => c.uid));
  before.forEach((column, i) => {
    if (here.has(column.uid)) return;
    const neighbour = before.slice(0, i).reverse().find((c) => rows.some((r) => r.uid === c.uid));
    rows.splice(neighbour ? rows.findIndex((r) => r.uid === neighbour.uid) + 1 : 0, 0, column);
  });
  return rows;
}

/** One mark for each table or column that the code still calls by old names. The latest of them speaks for the others. */
function markOldNames(old) {
  const marks = new Map(), join = (a = [], b) => [...new Set([...a, ...b])];
  for (const name of [...old].sort((a, b) => a.since - b.since)) {
    const uid = name.columnUid || name.tableUid, earlier = marks.get(uid);
    marks.set(uid, { ...name, sure: name.sure || Boolean(earlier?.sure), labels: [name.label, ...(earlier?.labels || [])], files: join(earlier?.files, name.files), screens: join(earlier?.screens, name.screens) });
  }
  return marks;
}

/**
 * What the stage shows at a frame, compared with an earlier one. A table or row is 'added', 'dropped', 'changed'
 * or 'same', and 'ghost' when it is gone but the code still asks for it. `old` comes from `oldNames`.
 */
export function stageAt(film, from, at, old) {
  const frame = film.frames[at], before = film.frames[from], changes = from === at ? [] : compareFrames(before, frame);
  const now = new Map(frame.tables.map((t) => [t.uid, t])), was = new Map(before.tables.map((t) => [t.uid, t]));
  const linked = new Set(frame.links.map((l) => l.column)), marks = markOldNames(old), tables = [];
  const rowOf = (column, state, more) => ({ uid: column.uid, name: column.name, type: column.type, required: !column.nullable, isKey: column.primaryKey, isLink: linked.has(column.uid), state, was: '', from: '', old: null, ...more });
  for (const uid of new Set([...was.keys(), ...now.keys()])) {
    const table = now.get(uid), previous = was.get(uid), shown = table || previous;
    const known = new Map((previous?.columns || []).map((c) => [c.uid, c])), here = new Set((table?.columns || []).map((c) => c.uid));
    const rows = (table && previous ? withDropped(table.columns, previous.columns) : shown.columns).map((column) => {
      const earlier = known.get(column.uid);
      if (!table || !previous) return rowOf(column, 'same');
      if (!here.has(column.uid)) return rowOf(column, 'dropped');
      if (!earlier) return rowOf(column, 'added');
      const isRenamed = earlier.name !== column.name, isRetyped = earlier.type !== column.type;
      const isChanged = isRenamed || isRetyped || earlier.nullable !== column.nullable || earlier.defaultValue !== column.defaultValue || earlier.primaryKey !== column.primaryKey;
      return rowOf(column, isChanged ? 'changed' : 'same', { was: isRenamed ? earlier.name : '', from: isRetyped ? earlier.type : '' });
    });
    for (const mark of marks.values()) {
      if (mark.kind !== 'column' || mark.tableUid !== uid) continue;
      const row = rows.find((r) => r.uid === mark.columnUid);
      if (row) row.old = mark;
      else rows.push({ uid: mark.columnUid, name: mark.label.split('.').at(-1), type: '', state: 'ghost', was: '', from: '', old: mark });
    }
    const label = tableLabel(shown), isRenamed = Boolean(table && previous && previous.id !== table.id);
    tables.push({ uid, name: label, schema: shown.schema, table: shown, was: isRenamed ? tableLabel(previous) : '', isOpen: Boolean(shown.open),
      state: !table ? 'dropped' : !previous ? 'added' : isRenamed ? 'changed' : 'same', rows, old: marks.get(uid) || null });
  }
  for (const mark of marks.values()) {
    if (mark.kind === 'table' && !tables.some((t) => t.uid === mark.tableUid)) tables.push({ uid: mark.tableUid, name: mark.label, was: '', state: 'ghost', rows: [], old: mark });
  }
  const shown = new Set(tables.map((t) => t.uid)), kept = new Set(before.links.map((l) => l.id)), current = new Set(frame.links.map((l) => l.id));
  const links = [...frame.links.map((l) => ({ ...l, state: from === at || kept.has(l.id) ? 'same' : 'added' })), ...before.links.filter((l) => !current.has(l.id)).map((l) => ({ ...l, state: 'dropped' }))]
    .filter((l) => shown.has(l.table) && shown.has(l.target));
  const touched = new Set(changes.flatMap((c) => [c.table, ...(c.target ? [c.target] : [])]));
  return { changes, tables, links, touched };
}

/** The line of a foreign key, from its column to the table it points at. `boxes` hold the place and rows of each table. */
export function routeLink({ table, column, target, targetColumn }, boxes) {
  const from = boxes.get(table), to = boxes.get(target);
  const height = (box, uid) => { const row = box.rows.findIndex((r) => r.uid === uid); return box.y + (row < 0 ? CARD.head / 2 : CARD.head + (row + 0.5) * CARD.row); };
  const y1 = height(from, column), y2 = height(to, targetColumn), left = to.x + CARD.width <= from.x, right = to.x >= from.x + CARD.width;
  const x1 = left ? from.x : from.x + CARD.width, x2 = right ? to.x : to.x + CARD.width, reach = left || right ? Math.max(36, Math.abs(x2 - x1) / 2) : 56;
  return `M${x1} ${y1}C${x1 + (left ? -reach : reach)} ${y1} ${x2 + (right ? -reach : reach)} ${y2} ${x2} ${y2}`;
}
