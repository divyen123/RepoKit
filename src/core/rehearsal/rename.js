import { sqlName, sqlTable, writeChange } from './words.js';

/** A live connection contributes only the names and types needed to check a rename. */
function structureOf(tables) {
  return tables.map((table) => {
    const columns = table.columns.map((col) => `  ${sqlName(col.name)} ${col.type || 'text'}`);
    return `CREATE TABLE ${sqlTable(table)} (\n${columns.join(',\n')}\n);`;
  }).join('\n');
}

export function renamePreview({ tables, ddl }, table, column) {
  let rename = column.name + '_new';
  const names = new Set(table.columns.map((c) => c.name));
  while (names.has(rename)) rename += '_new';
  const title = 'DB Schema snapshot';
  return {
    kind: 'rename',
    fromLive: ddl == null,
    label: `${sqlTable(table)}.${sqlName(column.name)}`,
    migrations: [{ name: title, title, path: '', folder: '', version: '', sql: ddl || structureOf(tables) }],
    draft: writeChange(table, column, { rename }),
  };
}
