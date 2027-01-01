import { sampleText } from '../core/page/localization.js';

// Only a fresh, script-free scanner copy reaches this function. Keep element IDs and structure for comparisons.
export function localizeCopy(doc, { mode, amount }) {
  if (mode === 'original') return;
  if (mode === 'arabic') {
    doc.documentElement.dir = 'rtl';
    doc.documentElement.lang = 'ar';
    doc.body.dir = 'rtl';
  }
  const walker = doc.createTreeWalker(doc.body, 4); // SHOW_TEXT
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!node.data.trim() || parent.closest('script, style, pre, code, noscript, template, svg, math, textarea, [data-rk-own], [contenteditable], [translate="no"]')) continue;
    node.data = sampleText(node.data, mode, amount);
  }
  for (const field of doc.querySelectorAll('input[placeholder], textarea[placeholder]')) {
    if (!field.closest('[translate="no"], [data-rk-own]')) field.placeholder = sampleText(field.placeholder, mode, amount);
  }
}
