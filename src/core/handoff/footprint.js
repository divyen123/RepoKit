import { covers, describeChange } from './scope.js';

/** How each group looks: `color` follows the theme on screen, `hex` is for diagrams pasted elsewhere. */
export const FOOTPRINT_STYLES = {
  protected: { short: 'Protected', color: 'var(--err-text)', hex: '#e11d48' },
  outside: { short: 'Outside the plan', color: 'var(--warn-text)', hex: '#d97706' },
  linked: { short: 'Linked', color: '#9b75d4', hex: '#9b75d4' },
  predicted: { short: 'Predicted', color: 'var(--info-text)', hex: '#0284c7' },
  planned: { short: 'Planned', color: 'var(--ok-text)', hex: '#059669' },
};

/** For the groups whose list heading already gives the reason. */
const REASONS = { outside: 'Nothing in the plan leads to this file.', planned: 'The plan includes this file.' };
const capital = (word) => word[0].toUpperCase() + word.slice(1);

/**
 * Every file that belongs on the map: the changed ones in Scope Check's order, worst first, then the
 * planned and predicted ones that were left alone. Without a `result` it is the plan by itself.
 * `paths` are the project's files as they are now.
 */
export function buildFootprint(start, result = null, paths = []) {
  const entries = new Map(), present = new Set(paths);
  const add = (path, level, changed, change, note, reason) => {
    if (entries.has(path)) return;
    const { short, hex } = FOOTPRINT_STYLES[level];
    entries.set(path, { path, level, changed, note, reason: reason || REASONS[level] || '', label: `${short} · ${change}`, hex });
  };
  const changes = result?.changes || [];
  for (const item of changes) add(item.path, item.level, true, capital(item.change), describeChange(item), item.reason);

  const touched = [...new Set(changes.flatMap((item) => [item.path, item.from]).filter(Boolean))];
  const moved = new Set(touched);
  for (const entry of start.plan.planned) {
    const found = paths.filter((path) => covers(entry, path));
    const word = result ? 'Not changed' : 'To change';
    for (const path of found) if (!moved.has(path)) add(path, 'planned', false, word, word);
    // A new file the plan asked for. A pattern names no file, so there is nothing to draw for it.
    const isMissing = !found.length && !/[*?]/.test(entry) && !touched.some((path) => covers(entry, path));
    if (isMissing) add(entry, 'planned', false, result ? 'Not created' : 'New', result ? 'Not created' : 'New file');
  }
  for (const { path, reason } of start.plan.predicted) {
    const word = result ? 'Not changed' : 'May change';
    if (present.has(path) && !moved.has(path)) add(path, 'predicted', false, word, word, reason);
  }
  return [...entries.values()];
}

/** The files that get a box of their own. Unchanged ones fill at most half the map, so the folders stay visible. */
export function footprintBoxes(footprint, limit = 80) {
  const changed = footprint.filter((entry) => entry.changed);
  const room = Math.max(0, Math.floor(limit / 2) - changed.length);
  return [...changed, ...footprint.filter((entry) => !entry.changed).slice(0, room)].map((entry) => entry.path);
}
