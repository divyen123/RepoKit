// Finds what compression did to a picture. Every small square is compared by its structure (SSIM), the way eyes compare,
// and the worst place counts: an average hides one ruined face in a clear sky.

const BLOCK = 8, TILE = 4, C1 = 6.5025, C2 = 58.5225;
export const LOOKS_SAME = 0.965, LOOKS_CLOSE = 0.9;

/** Brightness, with see-through parts on grey, so that damage on white and on black counts. */
function brightness(data) {
  const out = new Float32Array(data.length / 4);
  for (let i = 0, at = 0; i < out.length; i += 1, at += 4) { const alpha = data[at + 3] / 255; out[i] = (data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114) * alpha + 128 * (1 - alpha); }
  return out;
}

/** `before` and `after` are pixels (RGBA) of the same size: { worst: { x, y, size, score }, average, columns, rows, size, scores }. */
export function compare(before, after, width, height) {
  const a = brightness(before), b = brightness(after), columns = Math.max(1, Math.ceil(width / BLOCK)), rows = Math.max(1, Math.ceil(height / BLOCK)), blocks = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
    const left = column * BLOCK, top = row * BLOCK, right = Math.min(width, left + BLOCK), bottom = Math.min(height, top + BLOCK), count = (right - left) * (bottom - top);
    let sumA = 0, sumB = 0, squareA = 0, squareB = 0, both = 0;
    for (let y = top; y < bottom; y += 1) for (let x = left, at = y * width + left; x < right; x += 1, at += 1) { const p = a[at], q = b[at]; sumA += p; sumB += q; squareA += p * p; squareB += q * q; both += p * q; }
    const meanA = sumA / count, meanB = sumB / count, spreadA = squareA / count - meanA * meanA, spreadB = squareB / count - meanB * meanB, shared = both / count - meanA * meanB;
    blocks[row * columns + column] = ((2 * meanA * meanB + C1) * (2 * shared + C2)) / ((meanA * meanA + meanB * meanB + C1) * (spreadA + spreadB + C2));
  }
  // One square of eight points says little, so four by four of them make a tile.
  const wide = Math.ceil(columns / TILE), tall = Math.ceil(rows / TILE), size = BLOCK * TILE, scores = new Float32Array(wide * tall);
  let total = 0, worst = { x: 0, y: 0, size, score: 1 };
  for (let row = 0; row < tall; row += 1) for (let column = 0; column < wide; column += 1) {
    let sum = 0, count = 0;
    for (let y = row * TILE; y < Math.min(rows, (row + 1) * TILE); y += 1) for (let x = column * TILE; x < Math.min(columns, (column + 1) * TILE); x += 1) { sum += blocks[y * columns + x]; count += 1; }
    const score = sum / count;
    scores[row * wide + column] = score; total += score;
    if (score < worst.score) worst = { x: column * size, y: row * size, size, score };
  }
  return { worst, average: total / scores.length, columns: wide, rows: tall, size, scores };
}

export const damageText = (score) => (score >= LOOKS_SAME ? 'Looks the same' : score >= LOOKS_CLOSE ? 'Small damage' : 'Damage you can see');

/** The corners of the `count` squares of `side` points that lost most, for a closer look at only those. */
export function hardestPlaces({ scores, columns, size }, side, count) {
  const areas = new Map();
  scores.forEach((score, i) => { const x = Math.floor(i % columns * size / side) * side, y = Math.floor(Math.floor(i / columns) * size / side) * side, key = `${x} ${y}`, area = areas.get(key); if (!area || score < area.score) areas.set(key, { x, y, score }); });
  return [...areas.values()].sort((a, b) => a.score - b.score).slice(0, count);
}

/** The smallest quality (1 to 100) with which `lookAt(quality)` still gives a score that looks the same. */
export async function smallestQuality(lookAt, { from = 20, to = 95, steps = 5 } = {}) {
  let low = from, high = to, best = null;
  for (let i = 0; i < steps && low <= high; i += 1) {
    const middle = Math.round((low + high) / 2), result = await lookAt(middle);
    if (result.damage.worst.score >= LOOKS_SAME) { best = { quality: middle, ...result }; high = middle - 1; } else low = middle + 1;
  }
  return best || { quality: to, ...await lookAt(to) };
}
