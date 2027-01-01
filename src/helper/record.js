import { KEYS } from '../core/helper/playwright.js';

const simple = (id) => /^[a-zA-Z][a-zA-Z_-]{0,39}$/.test(id || '') && !/(token|secret|session|key)[_-]/i.test(id);

// Prefer a unique test id or stable id. Avoid labels, link URLs, CSS classes and all user-entered text.
export function testSelector(element) {
  const parts = [];
  for (let el = element; el; el = el.parentElement) {
    const id = el.getAttribute('data-testid');
    const anchor = simple(id) ? `[data-testid="${id}"]` : simple(el.id) ? '#' + el.id : null;
    if (anchor && document.querySelectorAll(anchor).length === 1) {
      parts.unshift(anchor);
      break;
    }
    if (el === document.body || el === document.documentElement) { parts.unshift(el.localName); break; }
    let index = 1;
    for (let node = el.previousElementSibling; node; node = node.previousElementSibling) if (node.localName === el.localName) index++;
    parts.unshift(`${CSS.escape(el.localName)}:nth-of-type(${index})`);
  }
  return parts.join(' > ');
}

export function recordActions(send) {
  const controller = new AbortController();
  function capture(event) {
    const el = event.target;
    if (!event.isTrusted || !el.closest || el.closest('[data-rk-own]') || el.type === 'file') return;
    const emit = (method, target = el, key) => send({ method, selector: testSelector(target), key });
    if (event.type === 'keydown') {
      const key = event.key === 'Tab' && event.shiftKey ? 'Shift+Tab' : event.key;
      if (!event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && KEYS.includes(key)) emit('press', el, key);
      return;
    }
    if (event.type === 'change') {
      if (el.matches('select')) emit('selectOption');
      if (el.matches('input[type=checkbox],input[type=radio]')) emit(el.checked ? 'check' : 'uncheck');
      return;
    }
    if (event.type === 'input') {
      if (el.isContentEditable || el.matches('textarea') || (el.matches('input') && !['checkbox', 'radio', 'range', 'color'].includes(el.type))) emit('fill');
      return;
    }
    // Keyboard activation already produced a press. Labels forward clicks to their controls.
    if (!event.detail || el.closest('label, select, input[type=checkbox], input[type=radio]')) return;
    emit('click', el.closest('button, a, [role=button], [role=link]') || el);
  }
  for (const type of ['click', 'input', 'change', 'keydown']) document.addEventListener(type, capture, { capture: true, signal: controller.signal });
  return () => controller.abort();
}
