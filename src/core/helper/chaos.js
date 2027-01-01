import { matchesScenario, scenarioError } from './scenario.js';
import { matchesFixture, fixtureError } from './fixture.js';

// Holds back, reorders and breaks answers from a server. The same code runs in the helper's service worker, in the page
// itself where no service worker is possible, and in the example. It never changes what is sent.

/** The levers when nothing is disturbed. `only` is a part of an address or the name of a GraphQL query. */
export const CALM = { order: 'normal', wait: 'normal', answer: 'normal', only: '' };

export const LEVERS = [
  ['order', 'Order of answers', [['normal', 'As sent'], ['swapped', 'First one last']]],
  ['wait', 'Waiting time', [['normal', 'As it is'], ['3g', '3G'], ['slow', 'Slow 3G'], ['timeout', 'Time out'], ['pin', 'Hold']]],
  ['answer', 'What comes back', [['normal', 'As it is'], ['cut', 'Half of the JSON'], ['broken', 'Broken JSON'], ['429', '429'], ['500', '500'], ['once', '500 once'], ['offline', 'No connection']]],
];

/** A recovery check starts with normal timing so the next attempt can reach the real server. */
export function changeLevers(current, change) {
  if (change.fixture) return fixtureError(change.fixture) || !isData(change.fixture.url) ? CALM : { ...CALM, fixture: change.fixture };
  if (change.scenario) {
    const run = change.scenario;
    if (scenarioError(run) || !Number.isInteger(run.index) || !run.steps[run.index]) return CALM;
    return { ...CALM, scenario: run };
  }
  const next = { ...(current.scenario || current.fixture ? CALM : current), ...change };
  if (change.answer === 'once') return { ...CALM, only: next.only, answer: 'once' };
  if (next.answer === 'once' && (next.wait !== 'normal' || next.order !== 'normal')) next.answer = 'normal';
  return next;
}

const SPEEDS = { '3g': { wait: 560, perSecond: 180_000 }, slow: { wait: 2000, perSecond: 50_000 } };
const TIMEOUT = 10_000, ALONE = 3000, AFTER = 400;
// Code, styles and what a dev server needs for itself are not answers from an API.
const NOT_DATA = /\/(?:@|__|node_modules\/|_next\/|\.well-known\/)|\.(?:m?[jt]sx?|css|map|vue|svelte|html?|wasm|woff2?)$/i;

export const isData = (url) => { try { const { protocol, pathname } = new URL(url); return /^https?:$/.test(protocol) && !NOT_DATA.test(pathname); } catch { return false; } };

/** The name of a GraphQL query, or '' when it is something else. */
export function operationOf(body) {
  if (typeof body !== 'string' || !/"query"|"operationName"/.test(body)) return '';
  try { const sent = JSON.parse(body), first = Array.isArray(sent) ? sent[0] : sent; return first?.operationName || /\b(?:query|mutation|subscription)\s+(\w+)/.exec(first?.query || '')?.[1] || ''; } catch { return ''; }
}

/** What a request asks for, without the values in it, so that two searches count as the same question. */
export const questionOf = ({ method, url, operation }) => `${method} ${url.split(/[?#]/)[0]} ${operation || ''}`.trim();

const isMeant = ({ url, operation }, { only }) => isData(url) && (!only.trim() || `${url} ${operation || ''}`.toLowerCase().includes(only.trim().toLowerCase()));

/** The levers that will touch this request: ['order', 'wait', 'answer']. */
export function leversFor(request, levers) {
  if (levers.fixture) return isData(request.url) && matchesFixture(request, levers.fixture) ? ['fixture'] : [];
  if (levers.scenario) return isData(request.url) && matchesScenario(request, levers.scenario) ? ['scenario'] : [];
  return isMeant(request, levers) ? ['order', 'wait', 'answer'].filter((name) => levers[name] !== 'normal') : [];
}

async function brokenAnswer(response, how) {
  const text = await response.text(), headers = new Headers(response.headers);
  for (const name of ['content-length', 'content-encoding']) headers.delete(name);
  return new Response(how === 'cut' ? text.slice(0, Math.floor(text.length * 0.55)) : `${text || '{'},}`, { status: response.status, statusText: response.statusText, headers });
}
function refusal(status, retry = 30) {
  const error = status === 429 ? 'Too many requests' : status === 503 ? 'Service unavailable' : 'Something went wrong on the server';
  const headers = { 'content-type': 'application/json', ...(status === 429 ? { 'retry-after': String(retry) } : {}) };
  return new Response(JSON.stringify({ error }), { status, headers, statusText: { 429: 'Too Many Requests', 500: 'Internal Server Error', 503: 'Service Unavailable' }[status] });
}

/**
 * `fail` makes the answer of a lost connection, and `onHeld(request)` hears of answers that wait for something.
 * `timer` is setTimeout, or a faster one in tests.
 */
export function createChaos({ fail, onHeld = () => {}, onOnce = () => {}, onStep = () => {}, timer = setTimeout }) {
  const sleep = (ms) => new Promise((done) => { timer(done, ms); }), pinned = new Set(), bursts = new Map();
  let levers = CALM;
  const release = () => { for (const go of pinned) go(); pinned.clear(); };

  async function runStep(request, send, run) {
    // Reserve synchronously so simultaneous fetch and XHR calls each use exactly one step.
    const { index, steps, id } = run, step = steps[index];
    request.scenario = { id, index, answer: step.answer };
    levers = index + 1 === steps.length ? CALM : { ...CALM, scenario: { ...run, index: index + 1 } };
    onStep(request);
    const response = step.answer === 'pass' ? await send() : null;
    if (step.delay) await sleep(step.delay);
    if (step.answer === 'offline') return fail();
    return response || refusal(Number(step.answer), step.retry);
  }

  async function answerFor(request, send, { wait, answer }) {
    if (wait === 'timeout') { await sleep(TIMEOUT); return fail(); }
    const speed = SPEEDS[wait], refused = answer === '429' || answer === '500';
    if (answer === 'offline') { if (speed) await sleep(speed.wait); return fail(); }
    let response = refused ? refusal(Number(answer)) : await send();
    if (answer === 'cut' || answer === 'broken') response = await brokenAnswer(response, answer);
    if (speed) await sleep(speed.wait + (Number(response.headers.get('content-length')) || (response.body && response.type !== 'opaque' ? (await response.clone().arrayBuffer()).byteLength : 0)) / speed.perSecond * 1000);
    if (wait === 'pin') { onHeld(request); await new Promise((go) => { pinned.add(go); }); }
    return response;
  }

  // The first question of a series is answered last: when all later ones are, or after a while if it stays alone.
  async function lastOfSeries(request, answer) {
    const key = questionOf(request), series = bursts.get(key);
    if (series) {
      series.open += 1; series.turn += 1;
      try { return await answer(); } finally { series.open -= 1; const { turn } = series; if (!series.open) timer(() => { if (turn === series.turn) series.go(); }, AFTER); }
    }
    const own = { open: 0, turn: 0 }, done = new Promise((go) => { own.go = () => { bursts.delete(key); go(); }; }), response = answer();
    response.catch(() => {});
    bursts.set(key, own); onHeld(request);
    timer(() => { if (!own.turn) own.go(); }, ALONE);
    await done;
    return response;
  }

  return {
    get levers() { return levers; },
    set(next) {
      levers = changeLevers(CALM, next);
      if (levers.wait !== 'pin') release();
      if (levers.order !== 'swapped') for (const series of [...bursts.values()]) series.go();
    },
    release,
    /** `request` is { method, url, operation }, and `send` asks the real server. */
    handle(request, send) {
      if (!leversFor(request, levers).length) return send();
      if (levers.fixture) return Promise.resolve(new Response(levers.fixture.body, { headers: { 'content-type': 'application/json' } }));
      if (levers.scenario) return runStep(request, send, levers.scenario);
      if (levers.answer === 'once') {
        // Consume synchronously. A second request can arrive before the first promise resolves.
        levers = { ...levers, answer: 'normal' };
        onOnce(request);
        return Promise.resolve(refusal(500));
      }
      const now = levers, answer = () => answerFor(request, send, now);
      return now.order === 'swapped' ? lastOfSeries(request, answer) : answer();
    },
  };
}
