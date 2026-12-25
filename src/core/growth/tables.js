// The tables of a project and their indexes, collected from every place that describes them.

const plain = (name) => String(name).replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

/** `Category` or `person` as the plural a table is usually named after. */
export function plural(name) {
  if (/(?:s|x|z|ch|sh)$/i.test(name)) return /s$/i.test(name) && !/(?:ss|us)$/i.test(name) ? name : `${name}es`;
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
  return /person$/i.test(name) ? name.replace(/person$/i, 'people') : `${name}s`;
}

export function createTables() {
  const tables = new Map(), enums = new Map(), symbols = new Map(), models = new Map(), pending = [];

  /** `style` says what described the table, so a fix can be written the same way. Code wins over SQL files. */
  function define(id, { path, line, style, ...more }) {
    const table = tables.get(id) || { id, name: id.split('.').at(-1), path, line, style, known: true, columns: new Map(), indexes: [],
      foreignKeys: [], props: new Map(), relations: new Map() };
    if (style !== 'sql' && table.style === 'sql') Object.assign(table, { path, line, style });
    tables.set(id, Object.assign(table, more));
    return table;
  }

  function addColumn(table, name, { type = '', values = 0, line, prop } = {}) {
    const known = table.columns.get(name);
    table.columns.set(name, { name, type: type || known?.type || '', values: values || known?.values || 0, line: known?.line || line });
    if (prop) table.props.set(prop, name);
  }

  /** Two descriptions of one index count once. `where` marks an index that covers only some rows. */
  function addIndex(table, { name = '', columns, unique = false, primary = false, where = '', method = '', path, line }) {
    if (!columns.length) return;
    const key = columns.join().toLowerCase();
    const known = table.indexes.find((index) => index.columns.join().toLowerCase() === key && index.where === where && index.method === method);
    if (known) { known.unique ||= unique || primary; known.primary ||= primary; known.name ||= name; return; }
    table.indexes.push({ name, columns, unique: unique || primary, primary, where, method, path, line });
  }

  /** `isLoose` marks a key that the database itself does not check. */
  function addForeignKey(table, { columns, to, toColumns = [], cascade = false, isLoose = false }) {
    const known = table.foreignKeys.find((key) => key.columns.join() === columns.join());
    if (known) known.cascade ||= cascade;
    else if (to) table.foreignKeys.push({ columns, to, toColumns, cascade, isLoose });
  }

  function rename(from, to) {
    const table = tables.get(from);
    if (!table) return;
    tables.delete(from);
    tables.set(to, Object.assign(table, { id: to, name: to.split('.').at(-1) }));
    for (const other of tables.values()) for (const key of other.foreignKeys) if (key.to === from) key.to = to;
  }

  /** Finds a table by name, ignoring capitals and underscores: `public.Users` and `users`. */
  function find(name) {
    if (!name) return null;
    if (tables.has(name)) return tables.get(name);
    const wanted = plain(name);
    return [...tables.values()].find((table) => plain(table.name) === wanted || plain(table.id) === wanted) || null;
  }

  /** Finds the table behind a name in code, where `user`, `User` and `users` can all mean the same table. */
  function findModel(name) {
    if (!name) return null;
    const known = tables.get(models.get(name)) || find(name) || find(plural(name));
    return known || [...tables.values()].find((table) => table.symbol === name || plain(plural(table.name)) === plain(name)) || null;
  }

  return { tables, enums, symbols, models, pending, define, addColumn, addIndex, addForeignKey, rename, find, findModel };
}

/** A column by its database name, by its name in code, or by the same name written differently. */
export function columnOf(table, name) {
  if (!table || !name) return null;
  if (table.columns.has(name)) return name;
  if (table.props.has(name)) return table.props.get(name);
  const wanted = plain(name);
  for (const column of table.columns.keys()) if (plain(column) === wanted) return column;
  return null;
}
