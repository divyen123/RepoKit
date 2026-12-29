import { BARS_CSS } from '../core/page/widths.js';
import { collectPage } from '../page/collector.js';
import { clock, installClock, now, setSpeed } from './clock.js';
import { addFiles, here, mapping, missing, nameOf, unanswered } from './files.js';
import { installWatchers, keepSeen, lookThrough, quiet, rowsThatRun, screen } from './look.js';
import { prepare, stylesReady } from './modules.js';
import { followLinks, setPlace } from './place.js';
import { HOME, answered, busy, noteError, pause, real, tell } from './real.js';
import { installAddresses, installRequests, installStorage, watchPage } from './standIns.js';

// Runs a page of a project. This code is alone in a frame that has no address and no way into RepoKit: a page can do there what it
// wants, and RepoKit gets a copy of how it looks.

let loadedAt = 0;
const loaded = async () => { while (!loadedAt) await pause(30); };

/** Whether there is anything to see: words, a picture, or something people can use. */
const showsNothing = () => ![...document.body?.querySelectorAll('*') || []].some((el) => {
  if (!el.matches('img, svg, canvas, video, iframe, input, button, select, textarea') && ![...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim())) return false;
  const box = el.getBoundingClientRect();
  return box.width > 1 && box.height > 1 && !/^(?:script|style|noscript)$/.test(el.localName) && getComputedStyle(el).visibility !== 'hidden';
});

// A part has the same number in every copy, so what RepoKit knows about it holds on all screens.
const numbers = new WeakMap();
let count = 0, before = [];
const numberOf = (el) => { if (!numbers.has(el)) { numbers.set(el, count); count += 1; } return numbers.get(el); };
const lookOf = (el) => [el.getAttribute('style'), el.getAttribute('class'), el.childElementCount, el.localName === 'canvas' && `${el.width} ${el.height}`].join('|');
const standing = () => [document.documentElement, ...document.documentElement.querySelectorAll('*')].map((el) => [el, lookOf(el)]);

/** A page that sleeps does nothing, and its videos stand still too. */
function sleep(isAsleep) {
  clock.isStill = isAsleep;
  for (const video of document.querySelectorAll('video')) video.playbackRate = isAsleep ? 0 : 1;
}

/** The window has another size now. Gives the numbers of the parts that a script has moved because of it, and a copy when RepoKit wants one. */
async function turn(isCopied) {
  sleep(false);
  setSpeed(8);
  await pause(60);
  await quiet(120, 1500);
  const moved = before.filter(([el, look]) => !el.isConnected || lookOf(el) !== look).map(([el]) => numberOf(el)), page = isCopied ? await takeCopy(true) : null;
  if (!isCopied) before = standing();
  sleep(true);
  return { moved, page };
}

async function takeCopy(looksAround) {
  const seen = looksAround ? await lookThrough() : new Map(), was = clock.isStill, running = await rowsThatRun();
  clock.isStill = true;
  try {
    await pause(20);
    keepSeen(seen);
    mapping.isOn = false;
    const page = await collectPage({ nameOf, keepsRemote: true, numberOf, running });
    if (screen.isWatched) before = standing();
    return { ...page, isWatched: screen.isWatched, url: here.url.pathname + here.url.search + here.url.hash, missing: [...missing], server: [...unanswered], errors: busy.errors, isEmpty: showsNothing() };
  } finally { clock.isStill = was; mapping.isOn = true; }
}

const listen = () => { addEventListener('message', hear); addEventListener('error', (event) => noteError(event.message)); addEventListener('unhandledrejection', (event) => noteError(event.reason?.message || event.reason)); };

/** `isLive` keeps the page running at its own speed, for people to use. Otherwise it is opened quickly and copied. */
async function open({ page, files, isLive }) {
  // document.open() replaces the bootstrap document. Keep its policy ahead of all project markup.
  const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]').outerHTML;
  addFiles(files, page.root);
  setPlace(page.address);
  installStorage(); installRequests(); installAddresses(); installClock(); installWatchers();
  const html = await prepare(page);
  // Before the first script runs, so that its timers are quick as well.
  clock.opened = now();
  if (!isLive) setSpeed(8);
  document.open();
  addEventListener('load', () => { loadedAt = real.now(); });
  listen(); watchPage();
  document.write(`<!doctype html>${policy}<meta name="referrer" content="no-referrer"><base href="${HOME}${here.url.pathname.replace(/"/g, '%22')}"><style data-rk-own>${BARS_CSS}</style>${html}`);
  document.close();
  followLinks();
  tell({ type: 'opened' });
  await Promise.race([loaded(), pause(6000)]);
  await stylesReady();
  // People see for themselves when a running page has loaded everything.
  if (isLive) { await pause(200); tell({ type: 'settled', errors: busy.errors }); return; }
  await Promise.race([document.fonts.ready, pause(3000)]);
  await quiet(250, 3000);
  const copy = await takeCopy(true);
  // It sleeps until RepoKit wants to see it on another screen.
  sleep(true);
  tell({ type: 'copy', page: copy });
}

async function hear({ source, data }) {
  if (source !== parent || typeof data?.rk !== 'string') return;
  try {
    if (data.rk === 'open') await open(data);
    if (data.rk === 'copy') tell({ type: 'copy', page: await takeCopy(false) });
    if (data.rk === 'turn') tell({ type: 'turned', ...await turn(data.isCopied) });
    if (data.rk === 'answer') answered(data);
  } catch (error) { tell({ type: 'failed', error: String(error?.stack || error) }); }
}
listen();
tell({ type: 'ready' });
