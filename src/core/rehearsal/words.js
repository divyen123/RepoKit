// Plain sentences for what a step does. Names are kept apart as `{ name }`, so the screen can set them in code type.

const name = (text) => ({ name: text });

function list(items) {
  return items.flatMap((item, i) => (i === 0 ? [item] : [i === items.length - 1 ? ' and ' : ', ', item]));
}

const MOST_NAMES = 3;
/** The first few names and how many more there are, such as "a, b, c and 8 more columns". A single one more is named too. */
function some(labels, what = '') {
  const count = labels.length > MOST_NAMES + 1 ? MOST_NAMES : labels.length;
  return list([...labels.slice(0, count).map(name), ...(labels.length > count ? [`${labels.length - count} more${what}`] : [])]);
}

function factPhrase(c) {
  if (c.what === 'type') return ['changes ', name(c.name), ' in ', name(c.owner), ...(c.from ? [' from ', name(c.from)] : []), ' to ', name(c.to)];
  if (c.what === 'key') return c.to ? ['makes ', name(c.name), ' the key of ', name(c.owner)] : ['takes the key off ', name(c.name), ' in ', name(c.owner)];
  if (c.what === 'nullable') return ['makes ', name(c.name), ' in ', name(c.owner), c.to ? ' optional' : ' required'];
  return c.to === null ? ['removes the default of ', name(c.name), ' in ', name(c.owner)] : ['sets the default of ', name(c.name), ' in ', name(c.owner), ' to ', name(c.to)];
}

function phrase(kind, changes) {
  const [c] = changes, names = some(changes.map((item) => item.name), { 'add-table': ' tables', 'add-column': ' columns', 'drop-column': ' columns' }[kind]);
  if (kind === 'add-table') return ['creates ', ...names, ...(changes.length === 1 && c.columns ? [` with ${c.columns} ${c.columns === 1 ? 'column' : 'columns'}`] : [])];
  if (kind === 'drop-table') return [changes.length === 1 ? 'drops the table ' : 'drops the tables ', ...names];
  if (kind === 'rename-table') return ['renames the table ', name(c.was), ' to ', name(c.name)];
  if (kind === 'add-column') return ['adds ', ...names, ' to ', name(c.owner)];
  if (kind === 'drop-column') return ['drops ', ...names, ' from ', name(c.owner)];
  if (kind === 'rename-column') return ['renames ', name(c.was), ' to ', name(c.name), ' in ', name(c.owner)];
  if (kind === 'change-column') return factPhrase(c);
  if (kind === 'add-link') return changes.length === 1 ? ['links ', name(c.from), ' to ', name(c.to)] : [`adds ${changes.length} links between tables`];
  return ['removes the link from ', name(c.from), ' to ', name(c.to)];
}

/** The same in numbers, such as "adds 33 columns to 4 tables". */
function countPhrase(kind, changes) {
  const [act, thing] = kind.split('-'), owners = new Set(changes.map((c) => c.owner)), count = new Set(changes.map((c) => c.column || c.table)).size;
  const say = (verb, number, what) => `${verb} ${number} ${what}${number === 1 ? '' : 's'}`;
  if (thing === 'link') return [`${say(act === 'add' ? 'adds' : 'removes', changes.length, 'link')} between tables`];
  if (thing === 'table') return [say(act === 'add' ? 'creates' : `${act}s`, count, 'table')];
  return [`${say(`${act}s`, count, 'column')} ${{ add: 'to', drop: 'from' }[act] || 'in'} `, owners.size === 1 ? name(changes[0].owner) : `${owners.size} tables`];
}

/** Same-table changes of one kind share a phrase, such as "adds a, b and c to customers". */
function groupChanges(changes) {
  const groups = new Map();
  changes.forEach((c, i) => {
    const shared = ['add-column', 'drop-column'].includes(c.kind) ? `${c.kind} ${c.table}` : ['add-link', 'add-table', 'drop-table'].includes(c.kind) ? c.kind : `${c.kind} ${i}`;
    if (!groups.has(shared)) groups.set(shared, []);
    groups.get(shared).push(c);
  });
  return [...groups.values()];
}

/** What can break the code comes first. */
const KINDS = ['drop-table', 'rename-table', 'drop-column', 'rename-column', 'change-column', 'add-table', 'add-column', 'drop-link', 'add-link'];
/** About two lines of a caption. */
const LONGEST = 150;

/** One sentence as a list of text and names, with numbers in place of names if it gets long. A drop of a table says enough about its links. */
export function describeChanges(changes) {
  const gone = new Set(changes.filter((c) => c.kind === 'drop-table').map((c) => c.table));
  const told = changes.filter((c) => !(c.kind === 'drop-link' && (gone.has(c.table) || gone.has(c.target) || changes.some((d) => d.kind === 'drop-column' && d.column === c.column)))
    && !(c.kind === 'add-link' && changes.some((a) => a.kind === 'add-column' && a.column === c.column)));
  if (!told.length) return ['No table changes'];
  const byKind = KINDS.map((kind) => told.filter((c) => c.kind === kind)).filter((group) => group.length);
  const sentence = (phrases) => {
    const [first, ...rest] = list(phrases.map((parts) => ({ parts }))).flatMap((part) => part.parts || [part]);
    return [first[0].toUpperCase() + first.slice(1), ...rest];
  };
  const named = sentence(byKind.flatMap((group) => groupChanges(group).map((same) => phrase(group[0].kind, same))));
  if (plainText(named).length <= LONGEST) return named;
  return sentence(byKind.map((group) => (group.length < 3 && groupChanges(group).length === 1 ? phrase : countPhrase)(group[0].kind, group)));
}

/** How a file does at one point of the film, the worst first. */
export const STATE_TITLES = { broken: 'Broken', check: 'May be broken', waiting: 'Not ready yet', works: 'Working' };

/** What a name is called now: `full_name`, or `jobs.problem` when the table has another name too. */
export function nameNow({ label, kind, now }) {
  if (!now) return '';
  return kind === 'column' && label.slice(0, label.lastIndexOf('.')) === now.table ? now.column : now.column ? `${now.table}.${now.column}` : now.table;
}

/** What a file has to do with the database at one point. */
export function describeFile({ state, old, later, reads }) {
  if (state === 'waiting') return ['Needs ', ...some(later.map((l) => l.label)), `, which ${later.length === 1 ? 'comes' : 'come'} later`];
  if (state === 'works') return reads.length ? ['Reads ', ...some(reads)] : ['Reads none of these tables yet'];
  const names = old.filter((o) => o.sure === (state === 'broken')), verb = state === 'broken' ? 'Asks for ' : 'May ask for ';
  if (names.length > 1) return [verb, ...some(names.map((o) => o.label))];
  return [verb, name(names[0].label), ...(names[0].now ? [', now ', name(nameNow(names[0]))] : [', which is gone'])];
}

/** What the screens do at a step, one line per kind, with a tone for its color. `turns` comes from `turnsAt`. */
export function describeTurns({ broken, check, fixed, ready }) {
  const say = (tone, paths, one, many) => (paths.length ? [{ tone, text: `${plainText(some(paths.map(screenName)))} ${paths.length === 1 ? one : many}.` }] : []);
  return [...say('stop', broken, 'stops working', 'stop working'), ...say('warn', check, 'may stop working', 'may stop working'),
    ...say('good', fixed, 'works again', 'work again'), ...say('good', ready, 'has all it needs', 'have all they need')];
}

/** How the screens do after the last migration, in one sentence. */
export function summarize(judged, hasDraft) {
  const screens = judged.filter((f) => f.screen), count = (state) => screens.filter((f) => f.state === state).length;
  const after = hasDraft ? 'With your change' : 'After the last migration', broken = count('broken'), check = count('check');
  if (!screens.length) return 'No screen in this project reads these tables.';
  if (broken) return `${after}, ${broken} of ${screens.length} screens ${broken === 1 ? 'uses' : 'use'} names that are gone.`;
  if (check) return `${after}, ${check} of ${screens.length} screens may use names that are gone.`;
  return `${after}, ${screens.length === 1 ? 'the only screen still works' : `all ${screens.length} screens still work`}.`;
}

export const plainText = (parts) => parts.map((part) => part.name ?? part).join('');

/** `src/pages/customers/index.jsx` is better known as "customers". */
export function screenName(path) {
  const parts = path.split('/'), base = parts.pop().replace(/(?:\.\w+)+$/, '');
  return /^\+?(?:page|index|layout|route|screen|view|default)$/i.test(base) && parts.length ? `${parts.at(-1)}${/^\+?layout$/i.test(base) ? ' layout' : ''}` : base;
}

const RESERVED = /^(?:all|and|any|array|as|asc|between|both|case|cast|check|collate|column|constraint|create|current_date|current_time|current_user|default|desc|distinct|do|else|end|except|false|fetch|for|foreign|from|grant|group|having|in|into|is|join|leading|left|like|limit|not|null|offset|on|only|or|order|primary|references|right|select|session_user|some|table|then|to|trailing|true|union|unique|user|using|when|where|window|with)$/;

/** A name as SQL needs it: quoted only when it has to be. */
export const sqlName = (text) => (/^[a-z_][a-z\d_$]*$/.test(text) && !RESERVED.test(text) ? text : `"${text.replace(/"/g, '""')}"`);
export const sqlTable = (table) => (table.schema === 'public' ? '' : `${sqlName(table.schema)}.`) + sqlName(table.name);

/** The SQL for a change that is picked in the diagram: a drop, or a new name. */
export function writeChange(table, column, { rename = '', isLinked = false }) {
  const name = sqlTable(table);
  if (rename) return column ? `ALTER TABLE ${name} RENAME COLUMN ${sqlName(column.name)} TO ${sqlName(rename)};` : `ALTER TABLE ${name} RENAME TO ${sqlName(rename)};`;
  return `${column ? `ALTER TABLE ${name} DROP COLUMN ${sqlName(column.name)}` : `DROP TABLE ${name}`}${isLinked ? ' CASCADE' : ''};`;
}
