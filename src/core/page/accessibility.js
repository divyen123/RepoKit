// This predicts document navigation. Scripts, roving tabindex and user preferences can change it.
export function accessibilityReview(controls, contrasts, limited = false) {
  const issues = [];
  const radios = new Map();
  const stops = [];
  function flag(control, reason) { issues.push({ id: control.id, title: reason, detail: control.name || control.kind }); }
  for (const item of controls) {
    const { kind, name, tab, hidden, group, checked, disabled, interactive, composite } = item;
    if (hidden && tab >= 0 && !disabled) flag(item, 'Keyboard focus hidden from assistive technology');
    if (!hidden && interactive && !name) flag(item, 'Control has no accessible name');
    if (!hidden && item.needsAlt) flag(item, 'Image is missing alternative text');
    if (disabled) continue;
    if (tab < 0) {
      if (interactive && !composite && !hidden) flag(item, 'Check keyboard access');
      continue;
    }
    if (tab > 0) flag(item, 'Positive tabindex changes the focus order');
    if (kind === 'radio' && group) {
      if (checked || !radios.has(group)) radios.set(group, item);
    }
    stops.push(item);
  }
  const order = stops.filter((item) => !item.group || radios.get(item.group) === item)
    .sort((a, b) => (a.tab || Infinity) - (b.tab || Infinity));
  order.forEach((item, i) => {
    const previous = order[i - 1];
    if (previous && item.bottom + 24 < previous.top) flag(item, `Focus jumps up after stop ${i}`);
  });
  return { order, issues: [...issues, ...contrasts], limited };
}
