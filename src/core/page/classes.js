// Tailwind class names for values that the design scale does not have, such as h-[37px].

const PREFIX = {
  height: 'h', width: 'w', 'min-height': 'min-h', 'min-width': 'min-w', 'max-width': 'max-w', 'max-height': 'max-h',
  padding: 'p', 'padding-top': 'pt', 'padding-right': 'pr', 'padding-bottom': 'pb', 'padding-left': 'pl',
  margin: 'm', 'margin-top': 'mt', 'margin-right': 'mr', 'margin-bottom': 'mb', 'margin-left': 'ml',
  gap: 'gap', 'row-gap': 'gap-y', 'column-gap': 'gap-x', 'font-size': 'text', 'line-height': 'leading', 'letter-spacing': 'tracking', 'font-weight': 'font',
  color: 'text', 'background-color': 'bg', 'border-radius': 'rounded', 'border-width': 'border', 'border-color': 'border', opacity: 'opacity', 'z-index': 'z', top: 'top', left: 'left', right: 'right', bottom: 'bottom',
};
/** Values with a class of their own. Everything else is written as [property:value]. */
const NAMED = {
  'text-align': (value) => `text-${value}`, overflow: (value) => `overflow-${value}`, 'overflow-x': (value) => `overflow-x-${value}`, 'overflow-y': (value) => `overflow-y-${value}`,
  position: (value) => value, 'flex-wrap': (value) => ({ wrap: 'flex-wrap', nowrap: 'flex-nowrap' })[value], 'white-space': (value) => `whitespace-${value}`,
  'flex-shrink': (value) => (value === '0' ? 'shrink-0' : value === '1' ? 'shrink' : null), 'box-sizing': (value) => ({ 'border-box': 'box-border', 'content-box': 'box-content' })[value], isolation: (value) => ({ isolate: 'isolate', auto: 'isolation-auto' })[value],
};

export function classFor(prop, value) {
  const named = NAMED[prop]?.(value);
  if (named) return named;
  const inside = String(value).trim().replace(/,\s+/g, ',').replace(/\s+/g, '_');
  return PREFIX[prop] ? `${PREFIX[prop]}-[${inside}]` : `[${prop}:${inside}]`;
}

/** The version of Tailwind that finished stylesheets come from, or 0. Only version 4 keeps its layers in them. */
export const tailwindOf = (css) => (/@layer\s+[^{;]*\butilities\b/.test(css) ? 4 : /--tw-/.test(css) ? 3 : 0);
/** A class that wins against styles marked !important. */
export const loudClass = (name, version) => (version === 3 ? `!${name}` : `${name}!`);
