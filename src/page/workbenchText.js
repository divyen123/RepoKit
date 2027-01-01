import { contrastIssue } from '../core/assets/workflow/readability.js';
import { inkOf, paperOf } from './colors.js';
import { idOf, isShown, styleOf } from './frame.js';

// Read only visible text from the selected state. Other states may have their own hidden captions.
export function workbenchText(doc) {
  return textContrast(doc.querySelectorAll('main [data-rk]'));
}

export function textContrast(elements) {
  const issues = [];
  for (const el of elements) {
    if (el.matches('style,script,noscript,textarea,option,svg,template') || el.closest('svg')) continue;
    if (!isShown(el) || el.closest('[aria-hidden=true], [aria-disabled=true], :disabled')) continue;
    const text = [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.data).join(' ').trim();
    if (!text) continue;
    const css = styleOf(el);
    const finding = contrastIssue({ id: idOf(el), text, ink: inkOf(el), paper: paperOf(el),
      size: parseFloat(css.fontSize), weight: Number(css.fontWeight) });
    if (finding) issues.push(finding);
  }
  return issues;
}
