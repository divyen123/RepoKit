import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';
import { checkLayout } from './layoutChecks.mjs';
import { checkGeometry } from './geometryChecks.mjs';
import { checkRendering } from './renderingChecks.mjs';
import { checkPreviewEditing } from './previewEditing.mjs';

// Opens a small React project from a folder, from a .zip and by dropping it, and saves a change into it. The folder is a real one in the
// browser's own file system, and its React is a tiny one of our own, so nothing has to be downloaded.
const REACT = {
  'node_modules/react/package.json': '{"name":"react","version":"19.0.0","main":"index.js"}',
  'node_modules/react/index.js': 'exports.Fragment = ({ children }) => children; exports.createElement = (type, props, ...children) => ({ type, props: { ...props, children } });',
  'node_modules/react/jsx-runtime.js': "const { Fragment } = require('react'); exports.Fragment = Fragment; exports.jsx = exports.jsxs = (type, props) => ({ type, props: props || {} });",
  'node_modules/react-dom/package.json': '{"name":"react-dom","version":"19.0.0","exports":{"./client":"./client.js"}}',
  'node_modules/react-dom/client.js': `const draw = (part) => Array.isArray(part) ? part.flatMap(draw) : part === null || part === undefined || typeof part === 'boolean' ? [] : typeof part !== 'object' ? [new Text(part)] : typeof part.type === 'function' ? draw(part.type(part.props)) : [Object.entries(part.props).reduce((el, [name, value]) => { if (name === 'children') el.append(...draw(value)); else if (name === 'onClick') el.onclick = value; else el.setAttribute(name === 'className' ? 'class' : name, value); return el; }, document.createElement(part.type))];
exports.createRoot = (home) => ({ render: (part) => home.replaceChildren(...draw(part)) });`,
};
const BOAT = "<svg xmlns='http://www.w3.org/2000/svg' width='320' height='200'><rect width='320' height='200' fill='teal'/></svg>";
const FILES = {
  ...REACT,
  'package.json': '{"name":"corner-bakery","dependencies":{"react":"^19.0.0","react-dom":"^19.0.0"}}',
  'index.html': '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Corner Bakery</title></head>\n<body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body>\n</html>\n',
  'large.html': 'x'.repeat(500 * 1024 + 1),
  'about/index.html': '<!doctype html><html lang="en"><head><title>About</title><link rel="stylesheet" href="../src/style.css"></head><body><h1>Three people and an oven</h1><img src="/boat.svg" alt="Our boat"></body></html>',
  'public/boat.svg': BOAT,
  'src/main.jsx': "import { createRoot } from 'react-dom/client';\nimport App from '@/App';\nimport './style.css';\ncreateRoot(document.getElementById('root')).render(<App />);\n",
  // Everything but the last line is as it should be, and is easily taken for a mistake.
  'src/App.jsx': `import looks from './Look.module.css';
import oven from './oven.svg';

export default function App() {
  return (
    <>
      <h1 className={looks.shine}>Fresh bread</h1>
      <div className="band"><div className="run">{['Rye', 'Wheat', 'Spelt', 'Oat', 'Corn', 'Barley', 'Rice', 'Millet'].map((name) => <b key={name}>{name} bread, baked today</b>)}</div></div>
      <div className="frame"><img src={oven} alt="The oven" /></div>
      <img src="/boat.svg" alt="Our boat" />
      <nav className="menu"><a href="/about/">About us</a></nav>
      <button className="buy" type="button" onClick={() => document.body.append('Thank you')}>Order now</button>
      <p className="long">A line that is much too long for a phone and does not break</p>
    </>
  );
}
`,
  'src/Look.module.css': '.shine { background: linear-gradient(90deg, #7a2, #0a5); background-clip: text; color: transparent; font-size: 40px }',
  'src/oven.svg': BOAT,
  'src/style.css': `* { box-sizing: border-box }
body { margin: 0; padding: 24px; font: 16px/1.5 system-ui; background: linear-gradient(#fff8, #fff0) fixed, #f4f7f6 }
.band { overflow: hidden } .run { display: flex; width: max-content; gap: 32px; animation: run 9s linear infinite }
@keyframes run { to { transform: translateX(-50%) } }
.frame { width: 200px; height: 120px; overflow: hidden } .frame img { width: 100%; height: 100%; object-fit: cover; transform: scale(1.4) }
.menu { position: fixed; inset: 0 0 0 auto; width: 260px; transform: translateX(100%); background: #fff }
.buy { padding: 12px 18px; border: 0; border-radius: 8px; background: #0a5; color: #fff; font: inherit; transition: background 2s !important }
.long { white-space: nowrap; width: 460px }
`,
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' }), page = await context.newPage(), url = process.env.REPOKIT_URL || 'http://localhost:5173';
page.setDefaultTimeout(20000);
const errors = [], outside = [];
page.on('pageerror', (error) => errors.push(error.stack));
page.on('request', (request) => { if (!/^(?:data|blob|about):/.test(request.url()) && new URL(request.url()).origin !== new URL(url).origin) outside.push(request.url()); });
const go = async (id) => { await page.evaluate((next) => { location.hash = `#/${next}`; }, id); }, dialog = page.locator('.rk-fe-dialog[open]');
/** What the page that is shown looks like by now. */
const shown = () => page.evaluate(() => {
  const frame = [...document.querySelectorAll('.rk-desk-sheet > iframe')].find((one) => one.offsetParent), doc = frame?.contentDocument;
  return doc && { title: doc.querySelector('h1')?.textContent, places: doc.querySelector('h1')?.dataset.rkSrc, pictures: [...doc.images].map((one) => one.naturalWidth > 0), clip: doc.querySelector('h1') && doc.defaultView.getComputedStyle(doc.querySelector('h1')).backgroundClip, button: doc.querySelector('.buy') && doc.defaultView.getComputedStyle(doc.querySelector('.buy')).backgroundColor };
});
const until = async (test, what) => { const end = Date.now() + 20000; for (let now; Date.now() < end; await page.waitForTimeout(100)) { now = await shown(); if (now && test(now)) return now; } throw new Error(`${what}: ${JSON.stringify(await shown())}, ${await dialog.innerText().catch(() => '')}`); };
const open = async () => { await page.locator('.rk-fe-bar button:visible').first().click(); await dialog.waitFor(); };

try {
  await page.goto(`${url}/#/ui-check`);
  await page.evaluate(async (files) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('corner-bakery', { create: true }), folder = async (parts) => { let at = root; for (const part of parts) at = await at.getDirectoryHandle(part, { create: true }); return at; };
    for (const [path, text] of Object.entries(files)) { const parts = path.split('/'), name = parts.pop(), file = await (await (await folder(parts)).getFileHandle(name, { create: true })).createWritable(); await file.write(text); await file.close(); }
    window.showDirectoryPicker = async () => root;
    window.onDisk = async (path) => { const parts = path.split('/'), name = parts.pop(); return (await (await (await folder(parts)).getFileHandle(name)).getFile()).text(); };
  }, FILES);

  // A React project from a folder: its scripts run, its pictures and packages are found, and every part knows its line.
  await open();
  await dialog.getByRole('button', { name: 'Open a folder' }).click();
  await dialog.getByRole('button', { name: 'index.html', exact: true }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'large.html' }).count(), 0);
  await dialog.getByRole('button', { name: 'index.html', exact: true }).click();
  await dialog.getByRole('button', { name: 'Run app in sandbox' }).click();
  const first = await until(({ title, pictures }) => title === 'Fresh bread' && pictures.length === 2 && pictures.every(Boolean), 'the folder opens with its pictures');
  assert.deepEqual([first.places, first.clip, first.button], ['src/App.jsx:7:7', 'text', 'rgb(0, 170, 85)']);

  // Only the line that is too long for a phone is a mistake. The rest moves, waits beside the page or fills its frame.
  const found = page.getByRole('complementary', { name: 'What was found' });
  await page.getByRole('button', { name: 'Phone', exact: true }).click();
  await found.getByText(/A line that is much too long/).first().waitFor();
  assert.doesNotMatch(await found.innerText(), /baked today|The oven|About us/);
  await page.getByRole('button', { name: 'Desktop', exact: true }).click();

  // A new colour shows at once although the project lets it fade in slowly, and it is saved into the stylesheet.
  const spot = await page.evaluate(() => { const frame = [...document.querySelectorAll('.rk-desk-sheet > iframe')].find((one) => one.offsetParent), outer = frame.getBoundingClientRect(), scale = outer.width / frame.contentWindow.innerWidth, box = frame.contentDocument.querySelector('.buy').getBoundingClientRect(); return { x: outer.left + (box.left + 9) * scale, y: outer.top + (box.top + box.height / 2) * scale }; });
  await page.mouse.click(spot.x, spot.y);
  await found.getByLabel('Look: Background', { exact: true }).last().evaluate((field) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '#aa3300'); field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true })); });
  await until(({ button }) => button === 'rgb(170, 51, 0)', 'the new colour shows');
  await found.getByRole('tab', { name: /Changes/ }).click();
  await found.getByRole('button', { name: /^Save/ }).click();
  await found.getByText('Saved to corner-bakery.').waitFor();
  assert.match(await page.evaluate(() => window.onDisk('src/style.css')), /background: #aa3300; color: #fff;/);

  // Match the project's updated colours without changing the source file.
  await go('asset-workbench');
  await page.getByRole('button', { name: 'Tokens', exact: true }).click();
  const settings = page.getByRole('complementary', { name: 'Token settings' });
  const brand = settings.getByLabel('Brand colour hex', { exact: true });
  const previous = await brand.inputValue();
  await settings.getByText('Match Repository Hub styles').click();
  await settings.getByText('src/style.css · background', { exact: true }).waitFor();
  await settings.getByRole('button', { name: 'Apply project styles' }).click();
  assert.equal(await brand.inputValue(), '#aa3300');
  await settings.getByRole('button', { name: 'Undo match' }).click();
  assert.equal(await brand.inputValue(), previous);

  // The other modules look at the same page, and the scanner shows it on four screens.
  await go('overflow-scanner');
  await page.locator('.rk-scan-screen:visible iframe').nth(3).waitFor();
  await page.waitForFunction(() => { const frames = [...document.querySelectorAll('.rk-scan-screen iframe')].filter((one) => one.offsetParent); return frames.length === 4 && frames.every((one) => one.contentDocument?.querySelector('h1')?.textContent === 'Fresh bread'); });
  const misfits = page.getByRole('complementary', { name: 'What does not fit' });
  await misfits.getByText(/A line that is much too long/).first().waitFor();
  assert.doesNotMatch(await misfits.innerText(), /Sticks out[\s\S]*(?:baked today|The oven|About us)/);
  await go('page-builder');
  await page.getByRole('button', { name: 'Start page', exact: true }).click();
  await until(({ title }) => title === 'Say what you offer', 'the page builder uses the parts of this page');
  await go('layout-debugger');
  await until(({ title }) => title === 'Fresh bread', 'the layout debugger shows it');

  // Another page of the project. The new page in Page Builder would be lost, so it asks first.
  await open();
  await dialog.getByRole('button', { name: 'about/index.html', exact: true }).click();
  await dialog.getByRole('button', { name: 'Open the other page' }).click();
  await until(({ title, pictures }) => title === 'Three people and an oven' && pictures[0], 'the second page opens with a local image');

  // The same project as a .zip, and then dropped onto the window.
  const zip = new JSZip();
  for (const [path, text] of Object.entries(FILES)) zip.file(`bakery-main/${path}`, text.replace('Fresh bread', 'Bread from a zip'));
  await open();
  await dialog.getByLabel('Files or a .zip').setInputFiles({ name: 'bakery-main.zip', mimeType: 'application/zip', buffer: await zip.generateAsync({ type: 'nodebuffer' }) });
  await dialog.getByRole('button', { name: 'index.html', exact: true }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'large.html' }).count(), 0);
  await dialog.getByRole('button', { name: 'index.html', exact: true }).click();
  await dialog.getByRole('button', { name: 'Run app in sandbox' }).click();
  await until(({ title, pictures }) => title === 'Bread from a zip' && pictures.length === 2 && pictures.every(Boolean), 'the .zip opens with its pictures');
  // An explicitly started app can still be used and copied into a script-free frame.
  await page.getByRole('button', { name: 'Use the page' }).click();
  const live = page.locator('.rk-live-page[open]');
  await live.frameLocator('iframe').getByRole('button', { name: 'Order now' }).click();
  await live.getByRole('button', { name: 'Check what it shows' }).click();
  await live.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => [...document.querySelectorAll('.rk-desk-sheet > iframe')].some((one) => one.offsetParent && one.contentDocument?.body?.innerText.includes('Thank you')));

  await page.getByRole('main').evaluate((main) => {
    const data = new DataTransfer();
    data.items.add(new File(['<!doctype html><title>Note</title><h1>Dropped page</h1>'], 'note.html', { type: 'text/html' }));
    for (const type of ['dragenter', 'dragover', 'drop']) main.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  await page.getByRole('dialog', { name: 'Open “note.html”?' }).getByRole('button', { name: 'Open', exact: true }).click();
  await until(({ title }) => title === 'Dropped page', 'a dropped file opens');

  // A script in a single imported page must not run automatically, on cancel or in the preview.
  await page.evaluate(() => {
    window.scriptRan = false;
    window.addEventListener('message', (event) => { if (event.data === 'ran-import') window.scriptRan = true; });
  });
  await open();
  const scripted = '<h1>Static note</h1><script>parent.postMessage("ran-import","*");document.querySelector("h1").textContent="Changed"</script><link rel="stylesheet" href="https://example.invalid/x.css"><img src="https://example.invalid/x.png" onerror="parent.postMessage(\'ran-import\',\'*\')">';
  const controls = '<label for="find">Search</label><input id="find"><button tabindex="1">Start</button><button aria-label="Close"></button>' +
    '<button disabled>Skip</button><div role="button"></div><p style="background:#fff;color:#eee">Low contrast</p>';
  await dialog.getByLabel('Files or a .zip').setInputFiles({ name: 'scripted.html', mimeType: 'text/html', buffer: Buffer.from(scripted + controls) });
  await dialog.getByRole('button', { name: 'Preview without scripts' }).waitFor();
  assert.equal(await page.locator('iframe[sandbox~="allow-scripts"][aria-hidden="true"]').count(), 0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: 'scripted.html' }).click();
  await dialog.getByRole('button', { name: 'Preview without scripts' }).click();
  await until(({ title }) => title === 'Static note', 'the script-free preview opens');
  assert.equal(await page.evaluate(() => window.scriptRan), false);
  assert.equal(await page.getByRole('button', { name: 'Use the page' }).count(), 0);
  await go('ui-check');
  await found.getByRole('tab', { name: 'Accessibility' }).click();
  const audit = found.getByRole('region', { name: 'Accessibility inspector' });
  await audit.getByText('Tab order (3)').waitFor();
  await audit.getByRole('button', { name: 'Next stop' }).click();
  await audit.getByText('Stop 1 · Start').waitFor();
  await page.locator('.rk-check:visible .rk-marks [data-tone="pick"] em').filter({ hasText: /^1$/ }).waitFor();
  await audit.getByRole('button', { name: 'Next stop' }).click();
  await audit.getByText('Stop 2 · Search').waitFor();
  await audit.getByRole('button', { name: /Issues/ }).click();
  await audit.getByText('Control has no accessible name').waitFor();
  await audit.getByText('Check keyboard access').waitFor();
  await audit.getByText('Low text contrast').waitFor();
  await audit.getByText('Positive tabindex changes the focus order').click();
  await audit.getByRole('button', { name: 'Inspect styles' }).click();
  await found.getByRole('tab', { name: 'Style', selected: true }).waitFor();
  assert.equal(await page.evaluate(() => window.scriptRan), false);
  await go('layout-debugger');
  await page.locator('.rk-why:visible').waitFor();
  // React 19's installed production renderer is larger than the import limit.
  // This example uses real hooks and the packages installed by npm ci, without a network request.
  const installed = new JSZip(), require = createRequire(import.meta.url);
  for (const [name, paths] of [
    ['react', ['index.js', 'jsx-runtime.js', 'cjs/react.production.js', 'cjs/react-jsx-runtime.production.js']],
    ['react-dom', ['index.js', 'client.js', 'cjs/react-dom.production.js', 'cjs/react-dom-client.production.js']],
    ['scheduler', ['index.js', 'cjs/scheduler.production.js']],
  ]) {
    const folder = dirname(require.resolve(name + '/package.json'));
    for (const path of ['package.json', ...paths]) installed.file('test/node_modules/' + name + '/' + path, readFileSync(join(folder, path)));
  }
  installed.file('test/index.html', FILES['index.html']);
  installed.file('test/package.json', FILES['package.json']);
  installed.file('test/src/main.jsx', `import { useState } from 'react';
import { createRoot } from 'react-dom/client';
function App() {
  const [count, setCount] = useState(1);
  return <><h1>Loaves {count}</h1><button onClick={() => setCount(count + 1)}>Add one</button></>;
}
createRoot(document.getElementById('root')).render(<App />);`);
  await open();
  await dialog.getByLabel('Files or a .zip').setInputFiles({ name: 'react.zip', mimeType: 'application/zip', buffer: await installed.generateAsync({ type: 'nodebuffer' }) });
  await dialog.getByRole('button', { name: 'Run app in sandbox' }).click();
  await until(({ title }) => title === 'Loaves 1', 'React 19 renders with hooks');
  await page.getByRole('button', { name: 'Use the page' }).click();
  await live.frameLocator('iframe').getByRole('button', { name: 'Add one' }).click();
  await live.frameLocator('iframe').getByText('Loaves 2').waitFor();
  await live.getByRole('button', { name: 'Check what it shows' }).click();
  await until(({ title }) => title === 'Loaves 2', 'React state is captured after a click');
  // Start from the example so the previous React capture is no longer open.
  await page.goto(url + '/#/layout-debugger');
  await page.reload();
  await checkLayout(page);
  await checkGeometry(page);
  await checkRendering(context, url);
  await checkPreviewEditing(context, url);
  assert.equal(await page.locator('.rk-crash').count(), 0);
  assert.deepEqual(outside, [], 'nothing leaves the browser');
  assert.deepEqual(errors, []);
  console.log('Folders passed: folder, ZIP, drop, script-free previews, interactive React, local assets, saving to disk and Flexbox/Grid fixes.');
} finally {
  await browser.close();
}
