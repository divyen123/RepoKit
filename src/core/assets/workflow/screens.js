import { KINDS, sentence } from '../../page/devices.js';
import { DEVICES } from '../../page/widths.js';

export function screensFor(width) {
  return width ? [...DEVICES, { id: 'custom', label: 'Custom', width, height: 900 }] : DEVICES;
}

export function issuesFor(scan) {
  const issues = scan.found.map((item) => ({
    part: item.id, text: KINDS.find(([id]) => id === item.kind)?.[1] + ' · ' + sentence(item),
  }));
  if (scan.pageWidth > scan.width && !scan.found.some((item) => item.kind === 'past')) {
    issues.push({ text: `The page is ${scan.pageWidth - scan.width}px wider than its screen.` });
  }
  if (scan.missingName) issues.push({ text: 'Check the visible label or accessible name.' });
  for (const item of scan.contrast || []) issues.push({ text: item.title + ' · ' + item.detail, check: true });
  return issues;
}

export function testReport(title, screens, results) {
  return [title, ...screens.map(({ id, label, width }) => {
    const scan = results[id], issues = issuesFor(scan);
    return `${label} (${width}px) · ${scan.boxWidth} × ${scan.boxHeight}px\n`
      + (issues.length ? issues.map(({ text }) => '- ' + text).join('\n') : 'No issues detected');
  })].join('\n\n');
}

// Centre the component, with enough room to see nearby shadows. The frame keeps its actual CSS width.
export function previewPosition(room, scan) {
  if (!room || !scan) return { visibility: 'hidden' };
  const scale = Math.min(1, room.width / (scan.boxWidth + 48), room.height / (scan.boxHeight + 48));
  const x = (room.width - scan.boxWidth * scale) / 2 - scan.left * scale;
  const y = (room.height - scan.boxHeight * scale) / 2 - scan.top * scale;
  return { transform: `translate(${x}px, ${y}px) scale(${scale})` };
}
