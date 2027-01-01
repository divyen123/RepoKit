// Only resolve tokens for the preview and export. Unlinking reveals the original draft.
function bindings({ type, variant }) {
  const outline = variant === 'outline';
  const filled = (type === 'button' && !outline) || (type === 'badge' && variant === 'solid');
  const badge = type === 'badge';
  const compact = ['input', 'button', 'tooltip', 'toggle'].includes(type);
  return {
    background: filled ? 'primary' : 'surface',
    foreground: filled ? 'on-primary' : outline ? 'primary' : 'text',
    accent: 'primary', end: 'primary-end', border: outline || filled ? 'primary' : 'border',
    fontSize: badge ? 'xs' : type === 'button' ? 'md' : 'sm',
    padding: badge ? 'sm' : compact ? 'md' : 'lg',
    radius: badge ? 'sm' : compact ? 'md' : 'lg',
    shadow: badge || outline ? 'xs' : compact ? 'sm' : 'md',
    duration: type === 'loader' ? 'xl' : 'md',
  };
}
const groups = { fontSize: 'text', padding: 'space', radius: 'radius', shadow: 'shadow', duration: 'duration' };

export function withTokens(design, tokens, mode) {
  if (!mode) return design;
  const keys = bindings(design), base = { ...design.base };
  const values = { ...tokens.common, ...tokens[mode] };
  for (const [field, step] of Object.entries(keys)) {
    if (design.manual?.[field]) { delete keys[field]; continue; }
    const group = groups[field] || 'color';
    const value = values[group][step];
    if (group === 'shadow') {
      base.shadow = tokens.depths[step];
    } else base[field] = group === 'color' ? value : Number.parseInt(value, 10);
    keys[field] = group + '-' + step;
  }
  return { ...design, base, tokens, mode, keys };
}

export const reference = (tokens, name, value) => `var(--${tokens.prefix}-${name}, ${value})`;

export function linkedValues(design, state, current) {
  const { tokens, mode, keys } = design;
  if (!tokens) return {};
  const colours = tokens[mode].color, overrides = design.overrides[state] || {};
  const status = state === 'success' || state === 'error';
  const result = {};
  for (const [field, name] of Object.entries(keys)) {
    if (Object.hasOwn(overrides, field)) continue;
    const key = status && (field === 'border' || field === 'accent') ? 'color-' + state : name;
    const value = field === 'shadow' ? tokens[mode].shadow[key.slice(7)]
      : field === 'duration' ? current[field] + 'ms'
        : groups[field] ? current[field] + 'px' : current[field];
    result[field] = reference(tokens, key, value);
  }
  if (result.accent) {
    const on = status ? 'on-' + state : 'on-primary';
    result.cta = reference(tokens, 'color-' + on, colours[on]);
  }
  return result;
}
