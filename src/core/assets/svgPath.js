// Writes the paths of a drawing with as few letters as possible.

const COUNTS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Splits a path into [{ letter, values }]. Letters that were left out are filled in. Stops at the first mistake, as browsers do. */
export function readPath(d) {
  const list = [], number = /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy, flag = /[\s,]*([01])/y;
  let at = 0, letter = '';
  while (at < d.length) {
    const next = /^[\s,]*([a-z])/i.exec(d.slice(at, at + 40));
    if (next) { letter = next[1]; at += next[0].length; } else if (!letter || /z/i.test(letter)) { if (/^[\s,]*$/.test(d.slice(at))) break; return list; } else if (/m/i.test(letter)) letter = letter === 'm' ? 'l' : 'L';
    const count = COUNTS[letter.toUpperCase()], values = [];
    if (count === undefined) return list;
    for (let i = 0; i < count; i += 1) {
      const wanted = letter.toUpperCase() === 'A' && (i === 3 || i === 4) ? flag : number;
      wanted.lastIndex = at;
      const found = wanted.exec(d);
      if (!found) return list;
      values.push(Number(found[1])); at = wanted.lastIndex;
    }
    list.push({ letter, values });
    if (/^[\s,]*$/.test(d.slice(at))) break;
  }
  return list;
}

export function shortNumber(value, digits) { const text = String(Number(value.toFixed(digits))); return text === '-0' ? '0' : text.replace(/^(-?)0\./, '$1.'); }
const join = (numbers) => numbers.reduce((text, next, i) => text + (i && !next.startsWith('-') && !(next.startsWith('.') && numbers[i - 1].includes('.')) ? ' ' : '') + next, '');

export function shortenPath(d, digits = 2) {
  const steps = readPath(d);
  if (!steps.length) return d.trim();
  const step = 10 ** -digits, isNear = (a, b) => Math.abs(a - b) < step / 2;
  // Two places are kept: where the pen really is, and where the shortened path says it is. So roundings never add up.
  let x = 0, y = 0, startX = 0, startY = 0, penX = 0, penY = 0, penStartX = 0, penStartY = 0, handle = null, last = '', lastEnd = '', out = '';
  for (const { letter, values } of steps) {
    const isRelative = letter !== letter.toUpperCase(), dx = isRelative ? x : 0, dy = isRelative ? y : 0;
    let kind = letter.toUpperCase(), points = [];
    if (kind === 'Z') { if (last !== 'z') out += 'z'; last = 'z'; lastEnd = ''; x = startX; y = startY; penX = penStartX; penY = penStartY; handle = null; continue; }
    if (kind === 'H') { kind = 'L'; points = [values[0] + dx, y]; } else if (kind === 'V') { kind = 'L'; points = [x, values[0] + dy]; } else if (kind === 'A') points = [values[5] + dx, values[6] + dy]; else points = values.map((value, i) => value + (i % 2 ? dy : dx));
    const [endX, endY] = points.slice(-2), head = kind === 'A' ? [Math.abs(values[0]), Math.abs(values[1]), values[2], values[3], values[4]] : [];
    // A curve that goes on smoothly needs only half of its handles.
    if (kind === 'C' && isNear(points[0], handle?.kind === 'C' ? 2 * x - handle.x : x) && isNear(points[1], handle?.kind === 'C' ? 2 * y - handle.y : y)) { kind = 'S'; points = points.slice(2); }
    if (kind === 'Q' && handle?.kind === 'Q' && isNear(points[0], 2 * x - handle.x) && isNear(points[1], 2 * y - handle.y)) { kind = 'T'; points = points.slice(2); }
    const whole = kind === 'S' ? 'C' : kind === 'T' ? 'Q' : kind;
    if (whole === 'C') handle = { kind: 'C', x: points[points.length - 4], y: points[points.length - 3] }; else if (whole === 'Q') handle = { kind: 'Q', x: kind === 'T' ? 2 * x - (handle?.x ?? x) : points[0], y: kind === 'T' ? 2 * y - (handle?.y ?? y) : points[1] }; else handle = null;
    let flat = null;
    if (kind === 'L') { const isStill = [isNear(endX, penX), isNear(endY, penY)]; if (isStill[0] && isStill[1]) { x = endX; y = endY; continue; } if (isStill[1]) flat = 'H'; else if (isStill[0]) flat = 'V'; }
    const heads = head.map((value) => shortNumber(value, digits + 1)), write = (relative) => {
      const wanted = flat === 'H' ? [points[0] - (relative ? penX : 0)] : flat === 'V' ? [points[1] - (relative ? penY : 0)] : points.map((value, i) => value - (relative ? (i % 2 ? penY : penX) : 0)), numbers = [...heads, ...wanted.map((value) => shortNumber(value, digits))], name = relative ? (flat || kind).toLowerCase() : flat || kind, text = join(numbers);
      // The same letter need not be written again, and a line after a start needs none at all.
      const isSame = last === name || (last === 'M' && name === 'L') || (last === 'm' && name === 'l'), gap = text.startsWith('-') || (text.startsWith('.') && lastEnd.includes('.')) ? '' : ' ';
      return { name, relative, numbers, text: isSame ? gap + text : name + text };
    };
    const best = (kind === 'M' ? [write(false), write(true)] : [write(true), write(false)]).sort((a, b) => a.text.length - b.text.length)[0], ends = best.numbers.slice(heads.length).map(Number);
    out += best.text; lastEnd = best.numbers.at(-1); last = best.name;
    if (flat !== 'V') penX = (best.relative ? penX : 0) + ends[flat === 'H' ? 0 : ends.length - 2];
    if (flat !== 'H') penY = (best.relative ? penY : 0) + ends[ends.length - 1];
    x = endX; y = endY;
    if (kind === 'M') { startX = x; startY = y; penStartX = penX; penStartY = penY; }
  }
  return out.length < d.trim().length ? out : d.trim();
}
