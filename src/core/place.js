import { DEFAULT_HUB_TAB, HUB_TABS, SUITE_IDS } from './suites.js';

// Where someone is in RepoKit, as it appears in the address. It only ever holds these fixed names,
// never a project, file or key name, because addresses end up in browser history.
const PAGES = { home: '', suites: 'suites', backend: 'backend', frontend: 'frontend', upload: 'open', handoff: 'handoff' };

/** `page` is a welcome page, a suite, or `hub` together with a `tab`. */
export function placeToHash({ page, tab = DEFAULT_HUB_TAB }) {
  if (page === 'hub') return `#/hub/${tab}`;
  return `#/${PAGES[page] ?? page}`;
}

/** Anything unknown opens the home page. */
export function hashToPlace(hash) {
  const [name = '', tab] = String(hash || '').replace(/^#\/?/, '').split('/');
  if (name === 'hub') return { page: 'hub', tab: HUB_TABS.some((item) => item.id === tab) ? tab : DEFAULT_HUB_TAB };
  if (SUITE_IDS.includes(name)) return { page: name };
  return { page: Object.keys(PAGES).find((page) => PAGES[page] === name) || 'home' };
}
