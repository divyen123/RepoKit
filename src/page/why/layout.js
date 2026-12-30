import { gridColumns, shrinkOptions, stretchOptions } from '../../core/page/layoutRules.js';
import { idOf, isHtml, isInsideDrawing, isShown, styleOf } from '../frame.js';
import { whoSets } from '../rules.js';
import { callOf, firstThatWorks, link } from './shared.js';

const excess = (el) => Math.max(0, el.scrollWidth - el.clientWidth);
const size = (el, axis) => Math.round(el.getBoundingClientRect()[axis]);
export const isLayout = (el) => isHtml(el) && /^(inline-)?(grid|flex)$/.test(styleOf(el).display) && styleOf(el).writingMode === 'horizontal-tb';
const participates = (el) => isHtml(el) && !/absolute|fixed/.test(styleOf(el).position) && el.getBoundingClientRect().width > 0;
const hasOverflow = (el) => el.clientWidth > 0 && excess(el) > 1 && styleOf(el).overflowX === 'visible';

function context(parent) {
  const css = styleOf(parent), grid = css.display.endsWith('grid'), row = css.flexDirection.startsWith('row');
  const mode = grid ? 'Grid' : 'Flexbox';
  const note = grid ? `grid columns · ${css.gridTemplateColumns}` : `flex · ${css.flexDirection} · ${css.flexWrap}`;
  return { grid, row, mode, note, parent };
}

function reason({ parent, mode, note }, el, title, story, detail, more) {
  return {
    id: `layout ${idOf(parent)} ${idOf(el)}`, kind: 'layout', title: `${mode} · ${title}`, story,
    target: idOf(el), culprit: idOf(parent), chain: [link(parent, note, 'culprit'), link(el, detail, 'target')],
    ...more,
  };
}

export function overflowingLayouts(doc) {
  return [doc.body, ...doc.body.querySelectorAll('*')].filter((el) => el.scrollWidth > el.clientWidth + 1 &&
    isLayout(el) && hasOverflow(el) && isShown(el) && !isInsideDrawing(el));
}

export function closestLayout(el) {
  for (let item = el; item?.parentElement; item = item.parentElement) {
    if (isLayout(item.parentElement) && participates(item)) return item;
  }
  return null;
}

async function tryOverflow(layout, items, el, option) {
  const { parent } = layout, doc = parent.ownerDocument;
  const before = excess(parent), width = parent.clientWidth;
  const target = option.container ? parent : el;
  const previous = items.map(excess);
  const fix = await firstThatWorks(doc, el, [[[target, option.prop, option.value]]], () =>
    parent.clientWidth === width && excess(parent) === 0 &&
    items.every((child, i) => excess(child) <= previous[i] + 1));
  if (!fix) return null;
  const story = `${callOf(parent)} has ${width}px available. Its content extends ${before}px beyond that. ${option.reason}`;
  return reason(layout, el, option.title || 'This item won’t shrink', story, `${callOf(target)} · ${option.prop} → ${option.value}`, {
    fix, preview: `Horizontal overflow · ${before}px → 0px`, result: 'the content fits at this width',
  });
}

export async function explainOverflow(parent, pace, picked = null) {
  const layout = context(parent), { grid, row } = layout;
  const items = [...parent.children].filter(participates);
  if (!items.length || !hasOverflow(parent)) return null;
  const widest = [...items].sort((a, b) => b.offsetWidth - a.offsetWidth);
  if (grid) {
    const columns = whoSets(parent, 'grid-template-columns')?.winner?.value || '';
    const flexible = gridColumns(columns);
    if (flexible) {
      const result = await tryOverflow(layout, items, picked || widest[0], {
        prop: 'grid-template-columns', value: flexible, container: true, title: 'Fixed columns are too wide',
        reason: `The fixed columns (${columns}) and gaps need more room than the grid provides. Flexible tracks share the available space.`,
      });
      if (result) return result;
    }
  }
  // Check the most likely causes first on long rows. Selecting an item always checks it directly.
  for (const item of picked ? [picked] : widest.slice(0, 6)) {
    const { flexShrink: shrink, minWidth, whiteSpace } = styleOf(item);
    for (const option of shrinkOptions({ grid, row, shrink, minWidth, whiteSpace })) {
      await pace();
      const result = await tryOverflow(layout, items, item, option);
      if (result) return result;
    }
  }
  if (!grid && row && items.length > 1 && styleOf(parent).flexWrap === 'nowrap') {
    const result = await tryOverflow(layout, items, picked || widest[0], {
      prop: 'flex-wrap', value: 'wrap', container: true, title: 'The row cannot wrap',
      reason: 'All the items and gaps have to fit on one row. Wrapping lets later items move to a new line.',
    });
    if (result) return result;
  }
  // A descendant can stick out for unrelated reasons. Only attribute a problem
  // to the flex or grid layout if changing a layout rule actually resolves it.
  return null;
}

export async function explainLayoutItem(item, pace) {
  const parent = item.parentElement, layout = context(parent);
  const overflow = await explainOverflow(parent, pace, item);
  if (overflow) return overflow;
  const { grid, row } = layout, css = styleOf(item), container = styleOf(parent);
  const align = css.alignSelf === 'auto' ? container.alignItems : css.alignSelf;
  const justify = css.justifySelf === 'auto' ? container.justifyItems : css.justifySelf;
  const detail = grid ? `align-self · ${align}, justify-self · ${justify}` : `grow ${css.flexGrow} · shrink ${css.flexShrink} · basis ${css.flexBasis}`;
  for (const option of stretchOptions({ grid, row, grow: css.flexGrow, align, justify })) {
    await pace();
    const before = size(item, option.axis), over = excess(parent), inside = excess(item);
    let after;
    const fix = await firstThatWorks(item.ownerDocument, item, [[[item, option.prop, option.value]]], () => {
      after = size(item, option.axis);
      return after > 0 && after < before - 1 && excess(parent) <= over + 1 && excess(item) <= inside + 1;
    });
    if (fix) return reason(layout, item, `Why it stretches ${option.axis === 'width' ? 'horizontally' : 'vertically'}`,
      `${option.reason} If you want it to follow the content, try ${option.prop} set to ${option.value}.`, detail,
      { fix, preview: `Item ${option.axis} · ${before}px → ${after}px`, result: `its ${option.axis} becomes ${after}px` });
  }
  return reason(layout, item, 'How this item is sized',
    `${callOf(item)} measures ${size(item, 'width')} × ${size(item, 'height')}px inside ${callOf(parent)}. ${grid
      ? 'Grid tracks set the space available to this item. Its alignment controls how it fills that space.'
      : `The flex basis sets its starting size. Grow shares extra space and shrink controls how it gives space back. Its minimum width is ${css.minWidth}.`}`,
    detail, { isFine: true });
}
