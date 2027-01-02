import { CALM, changeLevers, createChaos, LEVERS } from '../core/helper/chaos.js';
import { startPath } from '../core/helper/playwright.js';
import { asideOf } from '../page/aside.js';
import { scanPage } from '../page/overflow.js';
import { measureRendering, watchRendering } from '../page/rendering.js';
import { openDock } from './dock.js';
import { watchErrors } from './errors.js';
import { showMarks } from './marks.js';
import { hideBars, pathOf, scrollToPart, watchHand } from './mirror.js';
import { pickPart, showReport } from './pick.js';
import { recordActions } from './record.js';
import { reportOn } from './report.js';
import { watchScreen } from './screen.js';
import { watchRequests } from './watch.js';

// The RepoKit Helper runs inside of an app while it is being developed. It sends nothing anywhere: what it sees stays
// in this tab, and only the RepoKit address below may ask for it, when it shows the app in a frame.
const HOME = '%REPOKIT_HOME%', WORKER = '%REPOKIT_WORKER%', KEPT = 'repokit:levers';
const workers = (() => { try { return WORKER ? navigator.serviceWorker : null; } catch { return null; } })(); // a sandbox has none

function start() {
  const hasPassedOn = () => Boolean(workers?.controller?.scriptURL.endsWith(WORKER));
  const isClean = (levers) => LEVERS.every(([name]) => levers[name] === 'normal');
  let home = null, dock = null, isKnown = false;
  const tell = (message) => { if (home) window.parent.postMessage({ repokit: 'helper', ...message }, home === 'null' ? '*' : home); };
  const plain = ({ question, ...sent }) => sent; // eslint-disable-line no-unused-vars
  const onChange = (sent) => {
    if (!watch.list.includes(sent)) return; // delayed observations after Clear
    dock?.draw();
    tell({ type: 'request', request: plain(sent) });
  };
  const chaos = createChaos({
    fail: () => { throw new TypeError('Failed to fetch'); },
    onHeld: (request) => watch.hold(request),
    onOnce: (sent) => { sent.failedOnce = true; session.setLevers({ answer: 'normal' }); },
    onStep: (sent) => { onChange(sent); tell({ type: 'levers', levers: chaos.levers }); },
  });
  // The page owns the one-use switch for both fetch and XHR. Never arm a second copy in the worker.
  const inPage = () => chaos.levers.answer === 'once' || !!chaos.levers.scenario || !!chaos.levers.fixture;
  const workerLevers = () => inPage() ? CALM : chaos.levers;
  const watch = watchRequests({ chaos, isElsewhere: () => !inPage() && isKnown && hasPassedOn(), onChange });
  const toWorker = (message) => new Promise((done) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = done; workers.controller.postMessage(message, [port2]); });

  /** The service worker starts with the first lever, and only where the app has none of its own. */
  async function passOn() {
    if (!workers) return;
    if (!hasPassedOn()) {
      if (isClean(workerLevers()) || workers.controller) return;
      const there = await workers.getRegistration('/');
      if (there && !there.active?.scriptURL.endsWith(WORKER)) return;
      await workers.register(WORKER, { scope: '/' });
      return;
    }
    await toWorker({ repokit: 'levers', levers: workerLevers() });
    isKnown = true;
  }
  const session = {
    get levers() { return chaos.levers; },
    get requests() { return watch.list; },
    setLevers(change) {
      chaos.set(changeLevers(chaos.levers, change));
      try { sessionStorage.setItem(KEPT, JSON.stringify(chaos.levers.scenario || chaos.levers.fixture ? CALM : chaos.levers)); } catch { /* not allowed here */ }
      passOn().catch(() => {});
      dock?.draw();
      tell({ type: 'levers', levers: chaos.levers });
    },
    release() { chaos.release(); if (hasPassedOn()) toWorker({ repokit: 'release' }); },
    clear() { watch.clear(); dock?.draw(); tell({ type: 'cleared' }); },
  };

  try { chaos.set({ ...CALM, ...JSON.parse(sessionStorage.getItem(KEPT) || '{}') }); } catch { /* not allowed here */ }
  watchErrors();
  const followShifts = watchScreen();
  if (workers) {
    workers.addEventListener('message', ({ data, ports }) => { if (data?.repokit === 'levers?') { ports[0].postMessage({ levers: workerLevers() }); isKnown = true; } if (data?.repokit === 'held') watch.hold(data); });
    workers.addEventListener('controllerchange', () => passOn().catch(() => {}));
    workers.startMessages();
    passOn().catch(() => {});
  }

  let isPicking = false, endRecording = null;
  function record({ enabled }) {
    endRecording?.();
    endRecording = null;
    if (!enabled || isPicking) return;
    tell({ type: 'recording', path: startPath(location.href) });
    endRecording = recordActions((action) => tell({ type: 'action', action }));
  }
  async function report() {
    record({ enabled: false });
    dock?.hide(true); isPicking = true; tell({ type: 'picking' });
    const picked = await pickPart(), result = picked && await reportOn(picked.el, picked.area, watch.list);
    isPicking = false; dock?.hide(Boolean(home));
    if (home) tell({ type: 'report', report: result }); else if (result) showReport(result);
  }

  const hand = watchHand((message) => { if (!isPicking && !endRecording) tell(message); });
  let stopVerification;
  function verifyRendering() {
    stopVerification?.();
    stopVerification = watchRendering(document, () => {
      tell({ type: 'rendering', data: measureRendering(window, true) });
    }, true);
  }
  const orders = {
    hello: () => { tell({ type: 'here', title: document.title, url: location.href, levers: chaos.levers, requests: watch.list.map(plain), canFailOnce: true, canSequence: true, canRecord: true, canMockJson: true, canShifts: !!followShifts, canVerifyRendering: true }); dock?.hide(true); },
    verifyRendering,
    observeShifts: () => followShifts?.((entries) => tell({ type: 'shifts', entries })),
    record,
    levers: ({ levers }) => session.setLevers(levers),
    release: session.release,
    clear: session.clear,
    scan: ({ options, id }) => { if (options?.isTouch) hideBars(); const scan = scanPage(window, options, asideOf(window)); for (const item of scan.found) try { item.id = pathOf(document.querySelector(item.selector)); } catch { /* it is gone */ } tell({ type: 'scan', id, scan }); },
    scroll: ({ place }) => hand.scroll(place),
    hand: (message) => hand.hand(message),
    show: ({ path }) => scrollToPart(path),
    marks: ({ marks }) => showMarks(marks),
    report,
  };
  window.addEventListener('message', (event) => {
    const { data } = event;
    if (window.parent === window || event.source !== window.parent || data?.repokit !== 'order' || event.origin !== HOME) return;
    home = event.origin;
    if (Object.hasOwn(orders, data.type)) orders[data.type](data);
  });

  const ready = () => { dock = openDock({ session, tools: [['Report a bug', report]] }); if (home) dock.hide(true); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
}

if (!window.repokitHelper) { window.repokitHelper = true; start(); }
