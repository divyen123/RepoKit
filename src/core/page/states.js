import { element, fresh, mainOf, section } from './tree.js';

export const PAGE_STATES = ['success', 'loading', 'empty', 'error'];
const COPY = {
  loading: ['Loading…', 'Please wait while we load your data.'],
  empty: ['No results', 'Try changing the search or filters.'],
  error: ['Something went wrong', 'The request failed. Please try again.'],
};

// Each alternative keeps the successful page's frame and gets independently editable content.
export function starterFor(tree, state) {
  if (state === 'success') return fresh(tree);
  const copy = fresh({ ...tree, children: tree.children.map((child) => child.tag === 'main' ? { ...child, children: [] } : child) });
  const [title, message] = COPY[state];
  const parts = [
    element('h2', { 'data-rk-prop': state + 'Title' }, [title]),
    element('p', { 'data-rk-prop': state + 'Message' }, [message]),
  ];
  if (state === 'error') parts.push(element('button', { type: 'button', 'data-rk-retry': 'true' }, ['Try again'], { style: { padding: '10px 18px' } }));
  mainOf(copy).children = [section(parts, {
    name: state + ' message', attrs: { role: state === 'error' ? 'alert' : 'status' },
    style: { 'align-items': 'center', 'text-align': 'center', gap: '12px', padding: '64px 20px' },
  })];
  return copy;
}

export function allStates(pages) {
  return Object.fromEntries(PAGE_STATES.map((state) => [state, pages[state]?.tree || starterFor(pages.success.tree, state)]));
}

export function dataField(name) {
  return typeof name === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,49}$/.test(name) && !Object.hasOwn(Object.prototype, name);
}
