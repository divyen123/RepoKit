import { STATES } from '../components/catalog.js';
import { settings } from '../components/design.js';

export function motionTriggers(design) {
  return new Set(STATES.map((state) => settings(design, state).motionEffect?.trigger).filter(Boolean));
}

// Emit only the listeners used by the selected triggers. Standalone files have no runtime dependency.
export function listenerCode(triggers, ts = false) {
  const click = triggers.has('click'), pointer = triggers.has('pointer'), scroll = triggers.has('scroll');
  if (!click && !scroll && !pointer) return '';
  const setup = [], cleanup = [];
  if (click) {
    setup.push(`function replay() {
    if (node.getAttribute('aria-disabled') === 'true') return;
    node.removeAttribute('data-play');
    void node.offsetWidth;
    node.setAttribute('data-play', '');
  }
  node.addEventListener('click', replay);`);
    cleanup.push("node.removeEventListener('click', replay);");
  }
  if (pointer) {
    setup.push(`function move(event${ts ? ': PointerEvent' : ''}) {
    if (node.getAttribute('aria-disabled') === 'true') return;
    const rect = node.getBoundingClientRect();
    const ratio = (n${ts ? ': number' : ''}) => String(Math.max(-1, Math.min(1, n * 2 - 1)));
    node.style.setProperty('--pull-x', ratio((event.clientX - rect.left) / (rect.width || 1)));
    node.style.setProperty('--pull-y', ratio((event.clientY - rect.top) / (rect.height || 1)));
    node.setAttribute('data-pull', '');
  }
  function release() {
    node.removeAttribute('data-pull');
  }
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerleave', release);
  node.addEventListener('pointercancel', release);`);
    cleanup.push("node.removeEventListener('pointermove', move);", "node.removeEventListener('pointerleave', release);", "node.removeEventListener('pointercancel', release);");
  }
  if (scroll) {
    setup.push(`const observer = new IntersectionObserver(([entry]) => {
    node.toggleAttribute('data-in-view', entry.isIntersecting);
  });
  observer.observe(node);`);
    cleanup.push('observer.disconnect();');
  }
  return `function bindMotion(node${ts ? ': HTMLElement' : ''}) {
  ${setup.join('\n  ')}
  return () => {
    ${cleanup.join('\n    ')}
  };
}`;
}
