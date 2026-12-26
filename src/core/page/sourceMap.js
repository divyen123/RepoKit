// Finds the original line behind a line of built code. Source maps store this as text: https://tc39.es/ecma426/

const DIGITS = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((char, i) => [char, i]));

/** One list per line of built code: [column, source, line, column], all counted from zero. */
function readMappings(text) {
  let source = 0, line = 0, column = 0;
  return text.split(';').map((group) => {
    let built = 0;
    const found = [];
    for (const segment of group ? group.split(',') : []) {
      const values = [];
      let value = 0, shift = 0;
      for (const char of segment) {
        const digit = DIGITS.get(char);
        value += (digit & 31) * 2 ** shift;
        if (digit & 32) { shift += 5; continue; }
        values.push(value % 2 ? -Math.floor(value / 2) : value / 2);
        value = 0; shift = 0;
      }
      built += values[0] || 0;
      if (values.length < 4) continue;
      source += values[1]; line += values[2]; column += values[3];
      found.push([built, source, line, column]);
    }
    return found;
  });
}

const cache = new WeakMap();

/** `line` and `column` count from one, like in an error message. Returns { file, line, column } or null. */
export function originalPlace(map, line, column) {
  if (!map) return null;
  if (map.sections) {
    const part = map.sections.filter(({ offset }) => offset.line < line - 1 || (offset.line === line - 1 && offset.column <= column - 1)).at(-1);
    return part ? originalPlace(part.map, line - part.offset.line, part.offset.line === line - 1 ? column - part.offset.column : column) : null;
  }
  if (typeof map.mappings !== 'string') return null;
  if (!cache.has(map)) cache.set(map, readMappings(map.mappings));
  const hit = cache.get(map)[line - 1]?.filter(([built]) => built <= column - 1).at(-1);
  if (!hit || !map.sources?.[hit[1]]) return null;
  return { file: `${map.sourceRoot || ''}${map.sources[hit[1]]}`, line: hit[2] + 1, column: hit[3] + 1 };
}
