import { createChaos, isData, operationOf } from '../core/helper/chaos.js';

// The helper's service worker. It passes every request on untouched until a page with the helper asks for something
// else, and takes itself out when no page has the helper any more.

const chaosOf = new Map(), ASK_MS = 250;

const make = (client) => createChaos({ fail: () => Response.error(), onHeld: ({ method, url }) => client.postMessage({ repokit: 'held', method, url }) });

/** Asks the page for its levers, because a service worker forgets everything when it sleeps. */
const ask = (client) => new Promise((done) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }) => done(data.levers);
  setTimeout(() => done(null), ASK_MS);
  client.postMessage({ repokit: 'levers?' }, [port2]);
});

async function find(id) {
  const own = await self.clients.get(id), pages = await self.clients.matchAll({ type: 'window' });
  for (const client of own?.type === 'window' ? [own] : pages) {
    if (chaosOf.has(client.id)) return chaosOf.get(client.id);
    const levers = await ask(client);
    if (levers) { const chaos = make(client); chaos.set(levers); chaosOf.set(client.id, chaos); return chaos; }
  }
  if (!chaosOf.size) self.registration.unregister();
  return null;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('message', ({ data, source, ports }) => {
  if (data?.repokit === 'levers') { if (!chaosOf.has(source.id)) chaosOf.set(source.id, make(source)); chaosOf.get(source.id).set(data.levers); }
  if (data?.repokit === 'release') chaosOf.get(source.id)?.release();
  ports[0]?.postMessage('ok');
});

async function answer(request, id) {
  const chaos = chaosOf.get(id) || await find(id);
  if (!chaos) return fetch(request);
  const body = /json|graphql/.test(request.headers.get('content-type') || '') && request.method !== 'GET' ? await request.clone().text() : '';
  return chaos.handle({ method: request.method, url: request.url, operation: operationOf(body) }, () => fetch(request));
}
self.addEventListener('fetch', (event) => {
  const { request, clientId } = event;
  if (request.destination || request.mode === 'navigate' || !isData(request.url) || (request.cache === 'only-if-cached' && request.mode !== 'same-origin')) return;
  event.respondWith(answer(request, clientId));
});
