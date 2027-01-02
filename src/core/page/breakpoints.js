import { KINDS } from './devices.js';

export const presets = {
  standard: ['Custom viewport', 320, 1024, 800],
  landscape: ['Landscape', 568, 1024, 375],
  short: ['Short screen', 320, 1280, 480],
  keyboard: ['Mobile keyboard', 320, 480, 844],
};

export function initialRange(profile) {
  const [, start, end, height] = presets[profile];
  return { profile, start, end, height, keyboard: 300, touch: true };
}

export function scanRange(settings) {
  const { profile, touch } = settings;
  const start = Number(settings.start), end = Number(settings.end), height = Number(settings.height);
  const keyboard = profile === 'keyboard' ? Number(settings.keyboard) : 0;
  if (![start, end].every((w) => Number.isInteger(w) && w >= 240 && w <= 2560) || end < start) return { error: 'Choose increasing whole widths from 240 to 2560 px.' };
  if (!Number.isInteger(height) || height < 160 || height > 2560) return { error: 'Choose a height from 160 to 2560 px.' };
  if (profile === 'landscape' && start <= height) return { error: 'Landscape widths must exceed the height.' };
  if (profile === 'keyboard' && (!Number.isInteger(keyboard) || keyboard < 1 || height - keyboard < 120)) return { error: 'Enter a keyboard height that leaves at least 120 px visible.' };
  return { profile, start, end, height, keyboard, touch, visibleHeight: height - keyboard, count: end - start + 1 };
}

// Merge only consecutive findings on the same element. A healthy gap splits the ranges.
export function breakpointCollector(range) {
  const last = new Map(), ranges = [];
  const kinds = new Map([...KINDS, ['cropped', 'Fixed control outside visible height']]);
  function record(width, found) {
    for (const item of found) {
      const key = JSON.stringify([item.kind, item.id || item.selector, item.otherId || item.other, item.side]);
      const previous = last.get(key);
      if (previous && previous.end >= width - 1) {
        previous.end = width;
        previous.maxPixels = Math.max(previous.maxPixels, item.by);
      } else {
        const row = { start: width, end: width, name: item.name, selector: item.selector, other: item.other,
          problem: kinds.get(item.kind), maxPixels: item.by };
        ranges.push(row);
        last.set(key, row);
      }
    }
  }
  function results() {
    return ranges.map((row) => {
      const { start, end } = row;
      const query = start === range.start && end === range.end ? null : '@media (min-width: ' + start + 'px) and (max-width: ' + end + 'px)';
      return { ...row, query, fromEdge: start === range.start, toEdge: end === range.end };
    });
  }
  return { record, results };
}

export function breakpointReport(range, rows, localization) {
  return { ...range, localization, note: 'Suggested queries cover observed failures at this height only. Edge ranges may extend farther.',
    findings: rows.map(({ name: _name, ...row }) => row) };
}
