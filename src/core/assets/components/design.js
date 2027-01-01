import { STATES, title } from './catalog.js';

const defaults = {
  hover: { motion: 'Lift' }, active: { motion: 'Press' }, focus: { motion: 'Glow' },
  disabled: { opacity: 46, motion: 'None' }, loading: { opacity: 88, motion: 'None' },
  error: { accent: '#d5214b', border: '#d5214b', borderWidth: 2, motion: 'Shake' },
  success: { accent: '#08845b', border: '#08845b', borderWidth: 2, motion: 'Glow' },
};

export function designFor(preset) {
  return { ...preset, overrides: {} };
}

export function settings(design, state) {
  const status = design.tokens && (state === 'error' || state === 'success') && design.tokens[design.mode].color[state];
  return { ...design.base, ...defaults[state], ...(status && { accent: status, border: status }), ...design.overrides[state] };
}

export function updateDesign(design, state, patch) {
  if (state === 'default') {
    // Explicit edits keep precedence, even if a user picks the original preset value.
    const manual = { ...design.manual };
    for (const key of Object.keys(patch)) manual[key] = true;
    return { ...design, base: { ...design.base, ...patch }, manual };
  }
  // Null disables an inherited effect. Removing the override restores live inheritance.
  const edits = { ...design.overrides[state], ...patch };
  for (const key of Object.keys(edits)) if (edits[key] === undefined) delete edits[key];
  if (!Object.keys(edits).length) return resetState(design, state);
  return { ...design, overrides: { ...design.overrides, [state]: edits } };
}

export function resetState(design, state) {
  const overrides = { ...design.overrides };
  delete overrides[state];
  return { ...design, overrides };
}

export const componentName = ({ id }) => id.split('-').reverse().map(title).join('') + 'View';
export const hasAction = ({ type, base }) => ['button', 'pricing', 'card'].includes(type) || (type === 'toast' && base.action != null);
export const lines = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8);
export const tabEntries = (text) => {
  const entries = lines(text).map((s) => {
    const [name, ...body] = s.split('|');
    return { name: name.trim() || 'Tab', body: body.join('|').trim() || name.trim() };
  });
  return entries.length ? entries : [{ name: 'Tab', body: '' }];
};

// Keep different exported designs isolated even if both started from the same preset.
export function scopeFor(design) {
  let id = 0;
  for (const char of JSON.stringify(design)) id = (id * 31 + char.charCodeAt(0)) | 0;
  return `kit-${design.id}-${(id >>> 0).toString(36)}`;
}

export function bindings({ base, type }, state, uid, selected) {
  const result = {
    state, label: base.label, detail: base.detail, action: base.action, blocked: ['disabled', 'loading'].includes(state),
    busy: state === 'loading', invalid: state === 'error', tipId: uid + '-tip', name: base.fieldName,
  };
  if (type === 'tabs') {
    tabEntries(base.items).forEach((_, i) => {
      result[`tab${i}`] = `${uid}-tab-${i}`;
      result[`panel${i}`] = `${uid}-panel-${i}`;
      result[`selected${i}`] = i === selected;
      result[`index${i}`] = i === selected ? 0 : -1;
      result[`hidden${i}`] = i !== selected;
    });
  }
  return result;
}

export function stateLabels(design) {
  return STATES.slice(1).filter((state) => design.overrides[state]?.label != null);
}
