import { accessibilityReview } from '../core/page/accessibility.js';
import { idOf, isShown } from './frame.js';
import { textContrast } from './workbenchText.js';

const widgets = new Set('button link checkbox radio combobox listbox menuitem option slider switch tab textbox searchbox spinbutton treeitem'.split(' '));
const native = 'a[href],button,select,textarea,input:not([type="hidden"]),summary,iframe';
const clean = (text) => text?.replace(/\s+/g, ' ').trim().slice(0, 120) || '';

function nameFor(el) {
  const labelled = el.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent).join(' ');
  const labels = Array.from(el.labels || [], (label) => label.innerText).join(' ');
  const caption = el.matches('button,a,summary,[role]') && !el.matches('input,textarea,select,[contenteditable]') ?
    clean(el.innerText) || clean(el.querySelector('img[alt]')?.alt) : '';
  const value = el.matches('input[type=submit],input[type=reset],input[type=button]') ? el.value || (el.type !== 'button' && el.type) : '';
  return clean(labelled) || clean(el.getAttribute('aria-label')) || clean(labels) || caption || clean(el.alt) || clean(value || '') || clean(el.title);
}

// Never focus or activate controls in a captured page. Use the current DOM and styles only.
export function inspectAccessibility(doc) {
  const controls = [];
  for (const el of doc.querySelectorAll(native + ',img,[role],[tabindex],[contenteditable]')) {
    if (el.closest('[inert]') || !isShown(el)) continue;
    const role = el.getAttribute('role'), kind = role || (el.localName === 'input' ? el.type : el.localName);
    const interactive = el.matches(native) || widgets.has(role) || el.isContentEditable;
    const tab = el.tabIndex < 0 && el.isContentEditable && !el.hasAttribute('tabindex') ? 0 : el.tabIndex;
    const name = nameFor(el), rect = el.getBoundingClientRect();
    const needsAlt = el.localName === 'img' && !el.hasAttribute('alt') && !name && !['presentation', 'none'].includes(role);
    if (tab < 0 && !interactive && !needsAlt) continue;
    controls.push({
      id: idOf(el), name, kind, interactive, needsAlt, tab, top: rect.top, bottom: rect.bottom,
      disabled: el.matches(':disabled'), hidden: !!el.closest('[aria-hidden="true"]'),
      composite: !!el.closest('[role=tablist],[role=menu],[role=listbox],[role=tree],[role=grid]'),
      group: kind === 'radio' && el.name ? `${idOf(el.form) || 'page'}:${el.name}` : null, checked: el.checked,
    });
    if (controls.length >= 500) break;
  }
  const nodes = doc.body.querySelectorAll('[data-rk]');
  const contrasts = textContrast(Array.from(nodes).slice(0, 2000)).map((item) => ({
    id: item.ids[0], title: item.title, detail: item.detail,
  }));
  return accessibilityReview(controls, contrasts, controls.length >= 500 || nodes.length > 2000);
}
