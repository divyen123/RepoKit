// A group can cover repeated elements and multiple screens. A new occurrence on
// one screen should count even if the same selector already fails on another.
function occurrences(items) {
  const map = new Map();
  if (!Array.isArray(items)) throw new Error('Expected an Overflow Scanner JSON report.');
  for (const item of items) {
    if (!item?.key || !Array.isArray(item.screens) || !item.screens.length) throw new Error('Invalid scan finding.');
    for (const screen of item.screens) {
      if (!screen?.id || !Array.isArray(screen.boxes) || !screen.boxes.length) throw new Error('Invalid scan screen.');
      for (const { selector } of screen.boxes) {
        if (typeof selector !== 'string' || !selector) throw new Error('Missing scan selector.');
        const id = JSON.stringify([item.key, screen.id, selector]);
        map.set(id, { key: item.key, kind: item.kind, name: item.name, selector, screen: screen.id, label: screen.label });
      }
    }
  }
  return map;
}

export function compareScans(previous, current) {
  const before = occurrences(previous), after = occurrences(current);
  const result = { new: [], resolved: [], existing: [] };
  for (const [id, finding] of after) (before.has(id) ? result.existing : result.new).push(finding);
  for (const [id, finding] of before) if (!after.has(id)) result.resolved.push(finding);
  return result;
}

export function checkBaseline(report, screens) {
  const sizes = (list) => list.map(({ id, width, height }) => JSON.stringify([id, width, height])).sort().join('|');
  if (!Array.isArray(report?.screens) || sizes(report.screens) !== sizes(screens)) {
    throw new Error('Use a baseline with the same screens and dimensions as this scan.');
  }
  const ids = new Set(screens.map(({ id }) => id));
  for (const finding of occurrences(report.items).values()) {
    if (!ids.has(finding.screen)) throw new Error('The baseline includes an unknown screen.');
  }
  return report.items;
}
