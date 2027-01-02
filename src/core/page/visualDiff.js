// Compare at native resolution. Added and removed pixels count even if transparent.
export const maxPixels = 6_000_000;
const tile = 16;
export const allowedSize = (w, h) => Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 8192 && h <= 8192 && w * h <= maxPixels;

export function rectangle(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

// Merge neighbouring changed tiles, retaining exact changed bounds within each region.
function regionsOf(tiles, columns) {
  const regions = [];
  for (const [key, first] of tiles) {
    const queue = [key];
    const area = { ...first };
    tiles.delete(key);
    while (queue.length) {
      const current = queue.pop(), x = current % columns;
      for (const offset of [-columns, 0, columns]) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= columns) continue;
          const next = current + offset + dx, part = tiles.get(next);
          if (!part) continue;
          tiles.delete(next);
          queue.push(next);
          area.left = Math.min(area.left, part.left);
          area.top = Math.min(area.top, part.top);
          area.right = Math.max(area.right, part.right);
          area.bottom = Math.max(area.bottom, part.bottom);
          area.pixels += part.pixels;
        }
      }
    }
    regions.push({ x: area.left, y: area.top, width: area.right - area.left + 1, height: area.bottom - area.top + 1, pixels: area.pixels });
  }
  return regions.sort((a, b) => b.pixels - a.pixels);
}

function different(a, i, b, j, threshold) {
  for (let k = 0; k < 4; k++) if (Math.abs(a[i + k] - b[j + k]) > threshold) return true;
  return false;
}

export function comparePixels(before, after, { threshold = 0, budget = 0, ignore = [] } = {}) {
  const width = Math.max(before.width, after.width), height = Math.max(before.height, after.height);
  if (!allowedSize(width, height)) return { error: 'The combined canvas is too large. Use two smaller captures.' };
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 255 || !Number.isFinite(budget) || budget < 0 || budget > 100) {
    return { error: 'Use a channel difference of 0–255 and an allowed change of 0–100%.' };
  }
  const mask = new Uint8Array(width * height);
  for (const rect of ignore) {
    const start = Math.max(0, rect.x), end = Math.min(width, rect.x + rect.width);
    if (end <= start) continue;
    for (let y = Math.max(0, rect.y); y < Math.min(height, rect.y + rect.height); y++) mask.fill(2, y * width + start, y * width + end);
  }
  let changed = 0, ignored = 0, compared = 0;
  const tiles = new Map(), columns = Math.ceil(width / tile);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const hasA = x < before.width && y < before.height, hasB = x < after.width && y < after.height;
      if (!hasA && !hasB) continue;
      const index = y * width + x;
      if (mask[index]) { ignored++; continue; }
      compared++;
      if (hasA && hasB && !different(before.data, (y * before.width + x) * 4, after.data, (y * after.width + x) * 4, threshold)) continue;
      changed++;
      mask[index] = 1;
      const id = Math.floor(y / tile) * columns + Math.floor(x / tile);
      const area = tiles.get(id);
      if (!area) tiles.set(id, { left: x, right: x, top: y, bottom: y, pixels: 1 });
      else {
        area.left = Math.min(area.left, x);
        area.right = Math.max(area.right, x);
        area.bottom = y;
        area.pixels++;
      }
    }
  }
  if (!compared) return { error: 'Every pixel is ignored. Remove an area to compare.' };
  const size = ({ width, height }) => ({ width, height });
  const report = { baseline: size(before), current: size(after), threshold, budget, ignore, compared, ignored, changed,
    percent: 100 * changed / compared, passed: 100 * changed <= budget * compared, regions: regionsOf(tiles, columns) };
  return { report, mask, width, height };
}
