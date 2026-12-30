#!/usr/bin/env node
// Opens an address on a phone, a foldable, a tablet and a desktop screen, and finds what does not fit.
// Needs Node 22 or newer and an installed Chrome, Edge or Chromium. Nothing leaves this computer.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { joinScans, KINDS, reportText } from '../../src/core/page/devices.js';
import { checkBaseline, compareScans } from '../../src/core/page/scanChanges.js';
import { asideOf } from '../../src/page/aside.js';
import { scanPage } from '../../src/page/overflow.js';
// The checks are the same as in the web app.

const SCREENS = [{ id: 'phone', label: 'Phone', width: 390, height: 844 }, { id: 'foldable', label: 'Foldable', width: 673, height: 841 }, { id: 'tablet', label: 'Tablet', width: 820, height: 1180 }, { id: 'desktop', label: 'Desktop', width: 1440, height: 900 }];
const HELP = `Usage: node repokit-scan.mjs <address> [options]

  --out <file>       where to save the picture (screens.png)
  --json <file>      also save the list as JSON
  --baseline <file>  compare with a previous JSON report and fail only on new findings
  --screens <list>   phone,foldable,tablet,desktop or widths such as 360,1024
  --wait <ms>        extra time before looking (400)
  --browser <path>   the browser to use, if it is not found

Exit codes: 0 for a pass, 1 for findings (only new ones with --baseline), 2 for a scan or input error.`;
const TALLEST = 6000, SCALE = 0.6;

function readArgs(argv) {
  const args = { address: '', out: 'screens.png', json: '', wait: 400, browser: process.env.CHROME_PATH || '', screens: SCREENS };
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    if (/^--(?:out|json|baseline|wait|browser)$/.test(name) && argv[i + 1] && !argv[i + 1].startsWith('--')) args[name.slice(2)] = argv[++i];
    else if (name === '--screens' && argv[i + 1]) args.screens = argv[++i].split(',').map((item) => SCREENS.find(({ id }) => id === item.trim()) || (Number(item) >= 240 ? { id: item.trim(), label: `${Number(item)}px`, width: Number(item), height: 900 } : null)).filter(Boolean);
    else if (!name.startsWith('--') && !args.address) args.address = /^[a-z]+:\/\//i.test(name) ? name : `http://${name}`;
    else return null;
  }
  return args.address && args.screens.length ? args : null;
}

function findBrowser(wanted) {
  const { env } = process, list = wanted ? [wanted] : process.platform === 'win32'
    ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((folder) => ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'Chromium\\Application\\chrome.exe'].map((path) => join(folder, path)))
    : process.platform === 'darwin' ? ['Google Chrome', 'Microsoft Edge', 'Chromium'].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`)
      : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap((name) => ['/usr/bin', '/usr/local/bin', '/snap/bin'].map((folder) => `${folder}/${name}`));
  return list.find((path) => existsSync(path)) || null;
}

const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** Starts a browser without a window and talks to it. */
async function openBrowser(path) {
  const folder = mkdtempSync(join(tmpdir(), 'repokit-scan-')), child = spawn(path, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${folder}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
  const close = async () => { child.kill(); await sleep(300); try { rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser still holds a file */ } };
  try {
    let port = null;
    for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = readFileSync(join(folder, 'DevToolsActivePort'), 'utf8').split('\n'); } catch { /* not ready yet */ } }
    if (!port) throw new Error('The browser did not start.');
    const socket = new WebSocket(`ws://127.0.0.1:${port[0].trim()}${port[1].trim()}`), waiting = new Map(), listeners = new Set();
    let next = 1;
    await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('The browser does not answer.')); });
    socket.onmessage = ({ data }) => { const message = JSON.parse(data), wait = waiting.get(message.id); if (wait) { waiting.delete(message.id); if (message.error) wait.fail(new Error(message.error.message)); else wait.done(message.result); } else for (const listen of listeners) listen(message); };
    const send = (method, params = {}, sessionId = undefined) => new Promise((done, fail) => { waiting.set(next, { done, fail }); socket.send(JSON.stringify({ id: next++, method, params, sessionId })); });
    return { send, listeners, close };
  } catch (error) { await close(); throw error; }
}

async function openPage(browser, { width, height, id }) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true }), send = (method, params) => browser.send(method, params, sessionId);
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (id !== 'desktop' && width < 1000) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const run = async (expression) => { const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text); return result.value; };
  return { send, run, sessionId };
}

/** Waits until the page is there and has stopped growing. */
async function visit(browser, page, address, wait) {
  const loaded = new Promise((done) => { const listen = (message) => { if (message.sessionId === page.sessionId && message.method === 'Page.loadEventFired') { browser.listeners.delete(listen); done(); } }; browser.listeners.add(listen); });
  const { errorText } = await page.send('Page.navigate', { url: address });
  if (errorText) throw new Error(`${address} could not be opened (${errorText}). Is the server running?`);
  let timer;
  await Promise.race([loaded, new Promise((done) => { timer = setTimeout(done, 20000); })]);
  clearTimeout(timer);
  await page.run('document.fonts.ready.then(() => true)');
  let before = -1;
  for (let i = 0; i < 20; i++) { const now = await page.run('document.querySelectorAll("*").length * 100000 + document.documentElement.scrollHeight'); if (now === before) break; before = now; await sleep(200); }
  await sleep(Number(wait) || 0);
}

function drawMarks(marks) {
  const layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647';
  for (const { number, box } of marks) {
    const mark = document.createElement('div'), tag = document.createElement('b');
    mark.style.cssText = `position:absolute;box-sizing:border-box;left:${Math.max(0, box.x)}px;top:${box.y}px;width:${Math.max(8, Math.min(box.width, document.documentElement.clientWidth - Math.max(0, box.x)))}px;height:${Math.max(8, box.height)}px;border:3px solid #d11a42`;
    tag.style.cssText = `position:absolute;left:-3px;${box.y < 26 ? 'top:0' : 'bottom:100%'};padding:0 6px;background:#d11a42;color:#fff;font:700 18px/24px system-ui,sans-serif`;
    tag.textContent = number; mark.append(tag); layer.append(mark);
  }
  document.body.append(layer);
}

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** All screens on one page, with the list below. */
function gridHtml(address, shots, items) {
  return `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:44px;width:max-content;background:#e9edf1;color:#17202b;font:16px/1.5 system-ui,"Segoe UI",sans-serif}main{display:flex;gap:40px;align-items:flex-start}h1{margin:0 0 22px;font-size:22px}h2{margin:0 0 8px;font-size:17px}img{display:block}ol{margin:36px 0 0;padding-left:28px;max-width:1500px}li{margin-bottom:8px}code{display:block;color:#51606f;font:14px ui-monospace,Consolas,monospace}</style><h1>${escape(address)}, ${items.length} place${items.length === 1 ? '' : 's'} to fix</h1><main>${shots.map(({ label, width, data }) => `<section><h2>${label}, ${width}px</h2><img src="data:image/png;base64,${data}"></section>`).join('')}</main><ol>${items.map((item) => `<li><b>${escape(item.name)}</b>: ${escape(item.screens[0].text)} ${item.screens.map(({ label }) => label).join(', ')}.${item.places.slice(0, 4).map(({ selector }) => `<code>${escape(selector)}</code>`).join('')}${item.places.length > 4 ? `<code>and ${item.places.length - 4} more</code>` : ''}</li>`).join('')}</ol>`;
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  if (!args) { console.log(HELP); return process.argv.length > 2 ? 2 : 0; }
  if (typeof WebSocket === 'undefined') throw new Error('This needs Node 22 or newer.');
  if (args.baseline && [args.out, args.json].some((file) => file && resolve(file) === resolve(args.baseline))) {
    throw new Error('Save the current report separately from the baseline.');
  }
  const baseline = args.baseline ? checkBaseline(JSON.parse(readFileSync(resolve(args.baseline), 'utf8')), args.screens) : null;
  const path = findBrowser(args.browser);
  if (!path) throw new Error('No Chrome, Edge or Chromium was found. Give its path with --browser.');
  const browser = await openBrowser(path);
  try {
    const pages = await Promise.all(args.screens.map(async (screen) => {
      const page = await openPage(browser, screen);
      await visit(browser, page, args.address, args.wait);
      return { screen, page, scan: await page.run(`(${scanPage})(window, ${JSON.stringify({ isTouch: screen.width < 1000 })}, (${asideOf})(window))`) };
    }));
    const items = joinScans(pages.map(({ screen, scan }) => ({ ...screen, found: scan.found })));
    const shots = [];
    for (const { screen, page, scan } of pages) {
      const marks = items.flatMap((item, i) => item.screens.filter(({ id }) => id === screen.id).flatMap(({ boxes }) => boxes.map(({ box }) => ({ number: i + 1, box }))));
      await page.run(`(${drawMarks})(${JSON.stringify(marks)})`);
      const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: screen.width, height: Math.min(TALLEST, scan.pageHeight), scale: SCALE } });
      shots.push({ ...screen, data });
    }
    const board = await openPage(browser, { id: 'board', width: 2600, height: 1200 }), { frameTree } = await board.send('Page.getFrameTree');
    await board.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: gridHtml(args.address, shots, items) });
    await board.run('Promise.all([...document.images].map((image) => image.decode())).then(() => true)');
    const [width, height] = await board.run('[document.documentElement.scrollWidth, document.documentElement.scrollHeight]'), { data } = await board.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.max(width, 800), height, scale: 1 } });
    writeFileSync(resolve(args.out), Buffer.from(data, 'base64'));
    const comparison = baseline && compareScans(baseline, items);
    if (args.json) writeFileSync(resolve(args.json), `${JSON.stringify({ address: args.address, screens: args.screens, items, comparison: comparison || undefined }, null, 2)}\n`);
    console.log(reportText(items, args.address));
    console.log(`${KINDS.map(([kind, title]) => [title, items.filter((item) => item.kind === kind).length]).filter(([, count]) => count).map(([title, count]) => `${title}: ${count}`).join(', ') || 'Nothing to fix'}. Picture: ${resolve(args.out)}`);
    if (comparison) {
      console.log(`${comparison.new.length} new, ${comparison.resolved.length} resolved, ${comparison.existing.length} existing (per screen and selector).`);
      for (const finding of comparison.new) console.log(`New on ${finding.label} · ${finding.kind} · ${finding.selector}`);
      return comparison.new.length ? 1 : 0;
    }
    return items.length ? 1 : 0;
  } finally { await browser.close(); }
}

main().then((code) => { process.exitCode = code; }, (error) => { console.error(`Error: ${error.message}`); process.exitCode = 2; });
