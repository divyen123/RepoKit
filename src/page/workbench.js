import { prepare } from './frame.js';
import { asideOf } from './aside.js';
import { scanPage } from './overflow.js';
import { workbenchText } from './workbenchText.js';

// Read unscaled CSS pixels inside the sandbox. The preview outside can be smaller than the viewport.
export function measureWorkbench(doc, touch) {
  prepare(doc);
  const frame = doc.defaultView;
  const root = doc.querySelector('main > [data-rk]');
  const rect = root.getBoundingClientRect();
  const scan = scanPage(frame, { isTouch: touch }, asideOf(frame));
  return {
    ...scan, left: rect.x, top: rect.y,
    boxWidth: Math.round(rect.width), boxHeight: Math.round(rect.height),
    contrast: workbenchText(doc),
    missingName: !root.getAttribute('aria-label')?.trim() && !root.innerText?.trim()
      && !(root.matches('img') ? root : root.querySelector('img'))?.alt?.trim(),
  };
}
