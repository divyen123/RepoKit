// Makes RepoKit installable as an app, and lets it open without internet.
// It saves RepoKit's own files only: never projects, secrets or anything from /api.
const BUILD = { version: 'dev', files: [] }; // vite.config.js fills this in
const PAGE = '/';
const SAVED = `repokit-${BUILD.version}`;
const LONGEST_WAIT_MS = 3_000;

// All or nothing: if one file is missing, nothing is saved and the browser tries again later.
self.addEventListener('install', (event) => {
  const files = [PAGE, '/favicon.svg', ...BUILD.files].map((path) => new Request(path, { cache: 'no-cache' }));
  event.waitUntil(caches.open(SAVED).then((saved) => saved.addAll(files)));
});

// Runs after every window with an older version is closed, so an open window never loses files it still needs.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((name) => name !== SAVED).map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

/** The newest page, so updates show at once. Without internet, or on a very slow connection, the saved one. */
async function openPage(request) {
  const saved = await caches.match(PAGE);
  if (!saved) return fetch(request);
  const tooSlow = new Promise((resolve) => { setTimeout(resolve, LONGEST_WAIT_MS, saved); });
  return Promise.race([fetch(request), tooSlow]).catch(() => saved);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/')) return;
  event.respondWith(request.mode === 'navigate'
    ? openPage(request)
    // Built files get a new name when they change, so a saved one is never out of date.
    : caches.match(request, { ignoreVary: true }).then((saved) => saved || fetch(request)));
});
