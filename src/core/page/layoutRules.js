// These are hypotheses. The debugger measures each one on a copy before suggesting it.
export function gridColumns(columns) {
  const repeat = /^repeat\(\s*(\d+)\s*,\s*(\d+(?:\.\d+)?px)\s*\)$/.exec(columns);
  const values = columns.trim().split(/\s+/);
  const count = repeat ? Number(repeat[1]) : values.length;
  if (count < 2 || (!repeat && !values.every((value) => value === values[0] && /^\d+(?:\.\d+)?px$/.test(value)))) return null;
  return `repeat(${count}, minmax(0, 1fr))`;
}

export function shrinkOptions({ grid, row, shrink, minWidth, whiteSpace }) {
  const options = [];
  if (!grid && row && shrink === '0') {
    options.push({ prop: 'flex-shrink', value: '1', reason: 'This item has flex-shrink set to 0, so it keeps its width when the row runs out of room.' });
  }
  if (parseFloat(minWidth) > 0 || minWidth === 'auto') {
    options.push({ prop: 'min-width', value: '0px', reason: minWidth === 'auto'
      ? 'The automatic minimum width makes this item hold on to the space its content needs.'
      : `The ${minWidth} minimum width prevents this item from getting narrower.` });
  }
  if (whiteSpace === 'nowrap' || whiteSpace === 'pre') {
    options.push({ prop: 'white-space', value: whiteSpace === 'pre' ? 'pre-wrap' : 'normal', reason: 'The text must stay on one line, so the item cannot fit in the space available.' });
  }
  options.push({ prop: 'overflow-wrap', value: 'anywhere', reason: 'A long run of text has no place to break, which keeps the content too wide.' });
  return options;
}

export function stretchOptions({ grid, row, grow, align, justify }) {
  const options = [];
  if (!grid && Number(grow) > 0) {
    options.push({ prop: 'flex-grow', value: '0', axis: row ? 'width' : 'height', reason: `With flex-grow set to ${grow}, this item takes a share of the remaining space.` });
  }
  if (grid && ['stretch', 'normal'].includes(justify)) {
    options.push({ prop: 'justify-self', value: 'start', axis: 'width', reason: 'Grid stretches this item to fill the width of its cell.' });
  }
  if (['stretch', 'normal'].includes(align)) {
    const axis = grid || row ? 'height' : 'width';
    options.push({ prop: 'align-self', value: 'start', axis, reason: `The alignment stretches this item to fill the ${axis} of its ${grid ? 'grid cell' : row ? 'flex row' : 'flex column'}.` });
  }
  return options;
}
