// How much of a page's room the assets use up. The limits are rules of thumb to start from, not measurements of a device.

export const TARGETS = [
  { id: 'phone', label: 'Phone', limits: { drawCalls: 100, triangles: 150_000, memory: 64, download: 2 } },
  { id: 'laptop', label: 'Laptop', limits: { drawCalls: 300, triangles: 750_000, memory: 256, download: 6 } },
];
export const LIMITS = [['drawCalls', 'Draw calls', ''], ['triangles', 'Triangles', ''], ['memory', 'Texture memory', ' MB'], ['download', 'Download', ' MB']];

/** What a picture takes on the graphics card: four bytes per point, and a third more for its smaller copies. Packed ones take a quarter. */
export const textureMemory = ({ width, height, type }) => width * height * (type === 'image/ktx2' ? 1 : 4) * (4 / 3);

/** `models` are [{ drawCalls, triangles, memory, bytes, times }], with memory and bytes in bytes. A model that is shown twice is loaded once. */
export function usedBy(models) {
  const total = { drawCalls: 0, triangles: 0, memory: 0, download: 0 };
  for (const { drawCalls, triangles, memory, bytes, times = 1 } of models) { total.drawCalls += drawCalls * times; total.triangles += triangles * times; total.memory += memory / 1e6; total.download += bytes / 1e6; }
  return total;
}
export const judgeBudget = (used, limits) => LIMITS.map(([id, label, unit]) => ({ id, label, unit, used: used[id], limit: limits[id], share: limits[id] > 0 ? used[id] / limits[id] : 0, isOver: used[id] > limits[id] }));
