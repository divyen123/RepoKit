// Check one container at a time. Refine observed transitions to adjacent whole pixels.
// A narrow failing range between samples can still be missed.
export function widthTransitions(test) {
  const start = 120, end = 1200, step = 40;
  const changes = [];
  let previous = test(start);
  for (let from = start; from < end; from += step) {
    const to = Math.min(end, from + step), current = test(to);
    if (current !== previous) {
      let low = from, high = to;
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        if (test(mid) === previous) low = mid;
        else high = mid;
      }
      changes.push({ width: high, overflow: current });
    }
    previous = current;
  }
  return changes;
}
