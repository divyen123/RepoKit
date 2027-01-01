import { TYPES } from '../components/catalog.js';
import { generateTokens, THEMES } from '../tokens/theme.js';
import { withTokens } from '../tokens/bindings.js';
import { SURFACES } from '../surfaces.js';
import { CURVES, GRADIENT_KINDS } from '../tuner.js';
import { initialTool, tunerPreset } from './tuner.js';

export const KINDS = {
  component: 'Component', tokens: 'Theme', curve: 'Curve', gradient: 'Gradient', shader: 'Shader',
  scene: 'Interactive & 3D', ...SURFACES, motion: 'Motion',
};

// Persist authoring inputs, never computed CSS, file data or a transient preview's input values.
export function snapshot(view, { source, state, theme, mode, links, tools }) {
  if (view === 'tokens') return { kind: 'tokens', value: { theme, mode } };
  if (view === 'tuner') return tunerPreset(tools);
  const linked = links[source.id];
  return { kind: 'component', value: { design: source, state, ...(linked && { theme, mode: linked }) } };
}

export function slot({ kind, value }) {
  if (kind === 'component') return value.design.id;
  return kind === 'scene' || kind === 'shader' ? kind + '-' + value.id : kind;
}

export function sampleDesign({ design, theme, mode }) {
  return theme ? withTokens(design, generateTokens(theme), mode) : design;
}

export function presetName({ kind, value }) {
  switch (kind) {
    case 'component': return value.design.name + ' · ' + TYPES[value.design.type];
    case 'tokens': return value.theme.name + ' theme';
    case 'curve': return CURVES.find(([, points]) => points.join() === value.points.join())?.[0] || 'Custom curve';
    case 'gradient': return GRADIENT_KINDS[value.kind].label + ' gradient';
    default: return value.label || KINDS[kind];
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Opening only changes one preset. A linked component also brings back the shared token editor.
export function replacementNotice(item, { drafts, theme, links, tools }) {
  const { kind, value } = item, notes = [];
  if (kind === 'component') {
    const { id } = value.design, draft = drafts[id];
    if ((draft && !same(draft, value.design)) || (links[id] && links[id] !== value.mode)) {
      notes.push('This replaces the current ' + presetName(item) + ' draft, including its states.');
    }
  }
  if (kind === 'tokens' || kind === 'component') {
    if (value.theme && !same(value.theme, theme)) {
      const count = Object.entries(links).filter(([id, linked]) => linked && id !== value.design?.id).length;
      if (count || !same(theme, THEMES[0])) {
        notes.push('This restores the saved theme' + (count ? ` and updates ${count} linked ${count === 1 ? 'component' : 'components'}` : ' in Tokens') + '.');
      }
    }
  } else {
    const current = tunerPreset(tools, kind, value.id).value;
    if (!same(current, initialTool(kind, value.id)) && !same(current, value)) {
      notes.push('This replaces the current ' + KINDS[kind] + ' settings in Tuner.');
    }
  }
  return notes.join(' ');
}

export function collectionsOf(items) {
  return [...new Set(items.map((item) => item.collection).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function filterItems(items, { collection = null, favourites, query = '', kind, sort }) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return items.filter((item) => {
    if (collection !== null && collection !== item.collection) return false;
    if (favourites && !item.favourite) return false;
    if (kind && item.kind !== kind) return false;
    const { design, theme } = item.value;
    const text = [item.name, item.collection, KINDS[item.kind], presetName(item), design?.base?.label,
      theme?.prefix, item.value.text].join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  }).sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : b.updated - a.updated || a.name.localeCompare(b.name));
}

export function uniqueName(items, name, collection) {
  const taken = new Set(items.filter((item) => item.collection === collection).map((item) => item.name.toLowerCase()));
  let candidate = name;
  for (let i = 2; taken.has(candidate.toLowerCase()); i++) {
    const suffix = ' ' + i;
    candidate = name.slice(0, 64 - suffix.length) + suffix;
  }
  return candidate;
}

export function itemDetails(items, name, collection, id) {
  const trimmed = collection.trim();
  const folder = items.find((item) => item.collection.toLowerCase() === trimmed.toLowerCase())?.collection ?? trimmed;
  const details = { name: name.trim(), collection: folder };
  if (!details.name || details.name.length > 64 || folder.length > 48) throw new Error('Enter a name of up to 64 characters and a collection of up to 48.');
  if (items.some((item) => item.id !== id && item.collection === folder && item.name.toLowerCase() === details.name.toLowerCase())) {
    throw new Error('That name is already in this collection. Choose another name or collection.');
  }
  return details;
}

// Resolve against the latest records inside the storage transaction, including edits in other tabs.
export function changeItem(items, { action, target, data, name, collection }, id, now) {
  const previous = target && items.find((item) => item.id === target.id);
  if (target && (!previous || previous.revision !== target.revision)) {
    throw new Error('This item has changed in another tab. Reopen My Library or save a copy.');
  }
  if (action === 'delete') return null;
  const base = { ...previous, revision: (previous?.revision || 0) + 1 };
  if (action === 'star') return { ...base, favourite: !previous.favourite };
  const details = itemDetails(items, name, collection, target?.id);
  const { kind, value } = action === 'edit' ? previous : data;
  if (previous && slot(previous) !== slot({ kind, value })) throw new Error('Choose Save a copy for a different preset.');
  return { ...base, ...details, id: target?.id || id, version: 1, favourite: previous?.favourite || false, updated: now, kind, value };
}
