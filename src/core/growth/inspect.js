/** Keep the selected definition and its immediate references. A query alone is not a table definition. */
export function inspectGrowthTable(tables, selected, step) {
  const known = new Map(tables.filter((table) => table.known).map((table) => [table.id, table]));
  const relations = [];
  const ids = new Set([selected.id]);
  for (const table of known.values()) {
    for (const key of table.foreignKeys) {
      if (!known.has(key.to) || (key.to !== selected.id && table.id !== selected.id)) continue;
      ids.add(key.to);
      ids.add(table.id);
      relations.push({ fromTable: table.id, toTable: key.to });
    }
  }
  const diagram = [...ids].map((id) => {
    const table = known.get(id);
    const primary = table.indexes.find((index) => index.primary)?.columns || [];
    return {
      ...table,
      schema: id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : table.style,
      columns: table.columns.map((col) => ({
        name: col.name, type: col.type, primaryKey: primary.includes(col.name),
        foreignKey: table.foreignKeys.some((key) => key.columns.includes(col.name)),
      })),
    };
  });
  return { kind: 'growth', id: selected.id, path: step.path, line: step.line, tables: diagram, relations };
}
