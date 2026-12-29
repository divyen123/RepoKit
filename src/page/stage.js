import { DEVICES } from '../core/page/widths.js';
import { createDisk, typed } from '../core/run/disk.js';

// Opens pages of a project the way a browser does, scripts included. The page runs in a frame of its own that has no way into RepoKit,
// and RepoKit gets a copy of how it looks. See src/core/run for the preparation and src/runner for what happens inside the frame.

// Resolve the marker in RepoKit so the code runs only inside the frame.
async function withRuntime(page) {
  const fallback = page.modules?.find((one) => one.bundledReact);
  if (fallback) fallback.react = (await import('virtual:repokit-react')).react;
  return page;
}

/** Prepares the pages of one project. `disk` is { list(folder), blob(path) }. */
export function createBuilder(source, options) {
  const disk = createDisk(source, options);
  const worker = new Worker(new URL('../core/run/run.worker.js', import.meta.url), { type: 'module' }), waiting = new Map();
  worker.postMessage({ type: 'init', options });
  let next = 1, onRead = () => {}, isOver = false;
  const fail = (error) => { isOver = true; for (const { reject } of waiting.values()) reject(error); waiting.clear(); };
  worker.onerror = (event) => { event.preventDefault(); fail(new Error(event.message || 'RepoKit could not read the project.')); };
  worker.onmessage = async ({ data }) => {
    if (data.type === 'read') { onRead(data.count); return; }
    if (data.type === 'done') { const job = waiting.get(data.id); waiting.delete(data.id); if (data.error) job?.reject(new Error(data.error)); else job?.resolve(data.value); return; }
    let answer;
    try { answer = { value: data.type === 'list' ? await source.list(data.folder) : await source.blob(data.path) }; } catch (error) { answer = { error: String(error?.message || error), tooLarge: error instanceof RangeError }; }
    if (!isOver) worker.postMessage({ type: 'answer', ask: data.ask, ...answer });
  };
  const send = (message) => new Promise((resolve, reject) => { if (isOver) { reject(new Error('RepoKit could not read the project.')); return; } const id = next++; waiting.set(id, { resolve, reject }); worker.postMessage({ ...message, id }); });
  return {
    disk, options,
    /** Prepares a page for one frame. `report(count)` hears how many files were read. */
    async open(path, report) { onRead = report || (() => {}); const run = next, page = await send({ type: 'open', path, run }); return withRuntime({ ...page, run }); },
    more: ({ path, run }, name, from) => send({ type: 'more', path, run, name, from }).then(withRuntime),
    files: (paths) => Promise.all(paths.map(async (path) => [path, typed(path, await disk.blob(path).catch(() => null))])).then((list) => list.filter(([, blob]) => blob)),
    /** Lets a page have packages that its folder does not have: [{ name, version }]. */
    addPackages: (path, packages) => send({ type: 'packages', path, packages }),
    /** The page behind an address that `page` wants to open: a file of its own, or the same one if a script draws every address. */
    async fileFor(page, address) {
      const own = decodeURI(address.split(/[?#]/)[0]).replace(/^\/+|\/+$/g, ''), top = page.root ? `${page.root}/` : '';
      for (const option of [own, own ? `${own}/index.html` : 'index.html', `${own}.html`]) for (const base of [top, `${top}public/`]) if (/\.html?$/i.test(option) && await disk.isFile(base + option)) return base + option;
      return page.entries.length ? page.path : null;
    },
    stop() { fail(new DOMException('No longer needed', 'AbortError')); worker.terminate(); },
  };
}

const LONGEST = 40_000;

/**
 * Runs a prepared page inside `frame`, which is on the screen. Gives { copy(), close() } once it stands. `onGo(address)` hears when the page
 * wants to open another one, `onAway(url)` when it wants to leave for another site.
 */
export async function startPage({ frame, builder, page, isLive = false, onGo = () => {}, onAway = () => {}, signal }) {
  const [{ page: code }, engine] = await Promise.all([import('virtual:repokit-runner'), page.tailwind?.version === 4 ? import('virtual:repokit-tailwind') : null]), files = await builder.files(page.assets);
  signal?.throwIfAborted();
  const waiting = [];
  let isOpen = false, wasMoved = false;
  const say = (message, transfer) => frame.contentWindow?.postMessage(message, '*', transfer);
  const wait = (type, longest = LONGEST) => new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('The page took too long to open.')), longest); waiting.push({ type, resolve: (data) => { clearTimeout(timer); resolve(data); }, reject: (error) => { clearTimeout(timer); reject(error); } }); });
  const settle = (type, data) => { for (const one of waiting.filter((item) => item.type === type)) { waiting.splice(waiting.indexOf(one), 1); one.resolve(data); } };
  const fail = (error) => { for (const one of waiting.splice(0)) one.reject(error); };
  async function hear({ source, data }) {
    if (source !== frame.contentWindow || data?.rk !== 'run') return;
    if (data.type === 'ready') { if (isOpen) return; isOpen = true; say({ rk: 'open', isLive, files, page: { ...page, tailwind: page.tailwind && { ...page.tailwind, engine: engine?.tailwind } } }); }
    if (data.type === 'need') {
      let answer;
      try { const more = await builder.more(page, data.name, data.from); answer = { ...more, assets: await builder.files(more.assets) }; } catch (error) { answer = { error: String(error?.message || error) }; }
      say({ rk: 'answer', ask: data.ask, ...answer });
    }
    if (data.type === 'copy') settle('copy', data.page);
    if (data.type === 'settled' || data.type === 'turned') settle(data.type, data);
    if (data.type === 'failed') fail(new Error(data.error.split('\n')[0]));
    if (data.type === 'away') onAway(data.url);
    // A page that sends people on while it opens, such as to its login page.
    if (data.type === 'go') { wasMoved = true; onGo(data.address); }
  }
  const close = () => { removeEventListener('message', hear); fail(new DOMException('No longer needed', 'AbortError')); };
  addEventListener('message', hear);
  signal?.addEventListener('abort', close, { once: true });
  const first = wait(isLive ? 'settled' : 'copy');
  frame.setAttribute('sandbox', 'allow-scripts');
  const policy = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; connect-src data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; form-action 'none'; base-uri https://page.invalid";
  frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;
  try { const result = await first; return { first: result, wasMoved, copy: () => { const next = wait('copy'); say({ rk: 'copy' }); return next; }, turn: (isCopied) => { const next = wait('turned', 15_000); say({ rk: 'turn', isCopied }); return next; }, close }; } catch (error) { close(); throw error; }
}

/**
 * Copies the page on all screens, one after the other, because there is only one page, and then lets go of it. Gives (screen) => copy.
 * A screen that somebody waits for comes first.
 */
function copyScreens({ turnTo, close, signal }) {
  const left = DEVICES.map(({ id }) => id), copies = new Map();
  for (const screen of DEVICES) { const copy = { screen }; copy.made = new Promise((resolve, reject) => { Object.assign(copy, { resolve, reject }); }); copy.made.catch(() => {}); copies.set(screen.id, copy); }
  (async () => {
    while (left.length) {
      const { screen, resolve, reject } = copies.get(left.shift());
      try { signal.throwIfAborted(); resolve(await turnTo(screen)); } catch (error) { reject(error); }
    }
    close();
  })();
  return ({ id }) => { const at = left.indexOf(id); if (at > 0) left.unshift(...left.splice(at, 1)); return copies.get(id).made; };
}

const PHONE = DEVICES[0];
/**
 * Runs a page out of sight and gives a copy of it. The frame lies in front of everything, very small and almost clear: Chrome lets a
 * frame that is covered, or outside of the window, draw only once a second. Inside of it the page has its full size.
 *
 * `stand` is there when scripts arrange the page anew on other screens, which a copy can't do. The page then stays open until there is a
 * copy of every screen, which `stand.on(screen)` gives. `follows` has the numbers of the parts that scripts move.
 */
export async function copyPage({ builder, page, width, height, signal }) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;top:0;left:0;width:${width}px;height:${height}px;border:0;z-index:2147483647;pointer-events:none;opacity:0.01;transform:scale(0.04);transform-origin:0 0`;
  let next = null;
  document.body.append(frame);
  let running;
  const close = () => { running?.close(); frame.remove(); };
  try {
    running = await startPage({ frame, builder, page, signal, onGo: (address) => { next ??= address; } });
    const copy = running.first;
    if (!copy.isWatched || copy.isEmpty || next) { close(); return { copy, next, follows: [] }; }
    const size = (screen) => { frame.style.width = `${screen.width}px`; frame.style.height = `${screen.height}px`; };
    size(PHONE);
    const { moved } = await running.turn(false);
    if (!moved.length) { close(); return { copy, next, follows: [] }; }
    const stop = new AbortController(), end = () => { stop.abort(); close(); };
    const on = copyScreens({ turnTo: async (screen) => { size(screen); return (await running.turn(true)).page; }, close, signal: stop.signal });
    return { copy, next, follows: moved, stand: { on, close: end } };
  } catch (error) { close(); throw error; }
}

const FILE = /rk-asset:([^\s"'`)\\<>#?&]+)/g;
/** One object URL per asset, shared across the screen copies until the user closes the page. */
export function pageAssets(disk) {
  const urls = new Map();
  let closed = false;
  async function fill(html) {
    const names = new Set([...html.matchAll(FILE)].map(([, name]) => name));
    await Promise.all([...names].map(async (name) => {
      if (closed || urls.has(name)) return;
      try {
        const path = decodeURI(name), blob = typed(path, await disk.blob(path));
        if (blob && !closed && !urls.has(name)) urls.set(name, URL.createObjectURL(blob));
      } catch { /* a missing asset stays empty */ }
    }));
    return html.replace(FILE, (_, name) => urls.has(name) ? `${urls.get(name)}#rk=${name}` : 'data:,');
  }
  function close() {
    closed = true;
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  }
  return { fill, close };
}

/** Why a page has nothing to show: { kind, text, files }. */
function whyEmpty(page, copy) {
  const kinds = [...new Set(page.unsupported.map((path) => path.split('.').pop()))];
  if (kinds.length) return { kind: 'language', text: `RepoKit can’t run .${kinds.join(' and .')} files yet, and this page is made of them.`, files: page.unsupported };
  if (page.packages.length) return { kind: 'packages', text: `The page stays empty without ${page.packages.slice(0, 4).map(({ name }) => name).join(', ')}${page.packages.length > 4 ? ' and others' : ''}.` };
  if (copy.server.length) return { kind: 'server', text: `The page stays empty until a server answers. It asked for ${copy.server.slice(0, 3).join(', ')}. Start the app and use the bookmark to get the page with its data.` };
  const [error] = [...page.problems, ...copy.errors];
  return error ? { kind: 'error', text: `The page stays empty, because its code stopped: ${error}` } : { kind: 'empty', text: 'The page opened, but it shows nothing.' };
}
/** Finished sites in the folder, such as `dist/index.html`. They open even when RepoKit can't run the code they were made from. */
export async function builtPages(disk, files) {
  const folders = new Set(['', ...Object.keys(files || {}).filter((path) => /(?:^|\/)package\.json$/.test(path)).map((path) => path.slice(0, -12))]), found = [];
  await Promise.all([...folders].slice(0, 40).flatMap((folder) => ['dist', 'build', 'out'].map(async (name) => { const at = `${folder}${name}`; try { if ((await disk.list(at))?.some(([file, isFolder]) => file === 'index.html' && !isFolder)) found.push(`${at}/index.html`); } catch { /* no such folder */ } })));
  return found.sort((a, b) => a.length - b.length || a.localeCompare(b));
}
const failure = (reason) => Object.assign(new Error(reason.text), { reason });

/** What RepoKit works with: a copy of the running page, with everything that did not work. */
export async function pageFrom({ page, copy, disk, width, height, follows = [], stand = null }) {
  if (copy.isEmpty) { stand?.close(); throw failure(whyEmpty(page, copy)); }
  const assets = pageAssets(disk);
  return {
    source: 'folder', release: assets.close, ranApp: true, bundledReact: page.modules.some((one) => one.bundledReact), isApp: page.entries.length > 0, title: copy.title || page.title, url: page.path, address: copy.url, html: await assets.fill(copy.html), width, height,
    missing: [...new Set([...page.missing, ...copy.missing, ...copy.notes.missing])], shadow: copy.notes.shadow, failed: [], server: copy.server, errors: [...page.problems, ...copy.errors], packages: page.packages.map(({ name }) => name), unsupported: page.unsupported,
    follows, stand: stand && { on: async (screen) => assets.fill((await stand.on(screen)).html), close: stand.close },
  };
}

/**
 * Opens a page of the project and gives RepoKit's copy of it. `onStep({ step, count })` says how far it is. `askFor(packages)` is asked
 * whether packages that the folder does not have may come from the internet.
 */
export async function takePage({ builder, path, width, height, signal, onStep, askFor }) {
  let at = path, address = null, mayAsk = true;
  for (let turn = 0; ; turn += 1) {
    const read = () => builder.open(at, (count) => onStep({ step: 'read', count }));
    let page = await read();
    signal.throwIfAborted();
    // Packages don't help a page that is written in a language RepoKit can't run.
    if (page.packages.length && mayAsk && !page.unsupported.some((path) => /\.(?:vue|svelte|astro)$/i.test(path))) {
      mayAsk = false;
      if (await askFor(page.packages)) { onStep({ step: 'read', count: 0, isFetching: true }); await builder.addPackages(at, page.packages); page = await read(); }
      signal.throwIfAborted();
    }
    onStep({ step: 'run' });
    const { copy, next, ...more } = await copyPage({ builder, page: address ? { ...page, address } : page, width, height, signal });
    // Some pages only send people on, such as to a start page or a login page.
    const to = next && turn < 3 ? await builder.fileFor(page, next) : null;
    signal.throwIfAborted();
    if (!to || (to === at && next === address)) return pageFrom({ page, copy, disk: builder.disk, width, height, ...more });
    more.stand?.close();
    at = to; address = next;
  }
}
