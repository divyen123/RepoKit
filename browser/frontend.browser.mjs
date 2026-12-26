import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

// Goes through the seven modules of the Frontend side with their example pages, and does the main job of each.
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
page.setDefaultTimeout(20000);
const errors = [], outside = [], url = process.env.REPOKIT_URL || 'http://localhost:5173';
// The example apps lie in frames and are broken on purpose. Only RepoKit's own errors count.
page.on('pageerror', (error) => { if (!/about:srcdoc/.test(error.stack)) errors.push(error.stack); });
page.on('request', (request) => { if (!/^(?:data|blob|about):/.test(request.url()) && new URL(request.url()).origin !== new URL(url).origin) outside.push(request.url()); });
const panel = (name) => page.getByRole('complementary', { name }), shown = (selector) => page.locator(`${selector}:visible`);
const go = async (id) => { await page.evaluate((next) => { location.hash = `#/${next}`; }, id); };
const saved = async (button) => { const [file] = await Promise.all([page.waitForEvent('download'), button.click()]); return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'latin1') }; };

try {
  await page.goto(`${url}/#/ui-check`);
  const found = panel('What was found');
  await found.getByRole('button', { name: /Almost the same height in/ }).first().click();
  await found.getByRole('button', { name: 'Both 38px' }).click();
  await found.getByRole('tab', { name: /Changes/ }).click();
  await found.getByText('38px').first().waitFor();

  await go('page-builder');
  const shelf = page.getByRole('region', { name: 'Parts' });
  await page.getByRole('button', { name: 'Start with your header and footer' }).click();
  await shelf.getByRole('button', { name: 'bookings' }).click();
  const newPage = panel('The new page');
  await newPage.getByRole('tab', { name: /Code/ }).click();
  await newPage.getByRole('textbox', { name: 'Name of the page' }).fill('Gift cards');
  await newPage.getByText(/maxlength/i).first().waitFor();

  await go('layout-debugger');
  const reasons = panel('Reasons').locator('.rk-why-cause');
  await reasons.first().locator('button').first().click();
  await panel('Reasons').getByRole('button', { name: 'Use this fix' }).first().click();

  await go('overflow-scanner');
  const misfits = panel('What does not fit');
  await misfits.locator('.rk-check-group li').first().waitFor();
  assert.equal(await shown('.rk-screen').count(), 4);
  assert.match((await saved(page.getByRole('button', { name: 'Save picture' }))).name, /\.png$/);

  // The app in the frame comes late, as on slow internet. A lever that was pulled before that must still count.
  await page.route(/helperFiles/, async (route) => { await new Promise((resolve) => { setTimeout(resolve, 1500); }); await route.continue(); });
  await go('network-chaos');
  const levers = panel('Levers and requests'), app = shown('.rk-app iframe').contentFrame();
  await levers.getByRole('group', { name: 'Order of answers' }).getByText('First one last', { exact: true }).click();
  await app.locator('#q').pressSequentially('lo', { delay: 90 });
  await levers.getByText(/old answer/i).first().waitFor();
  await page.getByRole('button', { name: 'Load again' }).click();
  await app.locator('#q').waitFor();
  assert.ok(await levers.getByRole('radio', { name: 'First one last' }).isChecked(), 'levers stay after loading again');

  await go('bug-reporter');
  await app.locator('#pay').click();
  await page.waitForTimeout(400); // the answer and the error it causes
  await page.getByRole('button', { name: 'Point at a bug' }).click();
  const price = await app.locator('.price').boundingBox();
  await page.mouse.move(price.x - 12, price.y - 12); await page.mouse.down(); await page.mouse.move(price.x + price.width + 14, price.y + price.height + 12, { steps: 4 }); await page.mouse.up();
  const prompt = await panel('Bug reports').locator('pre').innerText();
  assert.match(prompt, /Code: src\/parts\/PriceSum\.vue:4/); assert.match(prompt, /reading 'number'/); assert.match(prompt, /Failed requests:[\s\S]*\[hidden\]/);

  await go('asset-workbench');
  const files = page.getByRole('navigation', { name: 'Files' });
  await page.waitForFunction(() => { const sizes = [...document.querySelectorAll('.rk-assets nav small')]; return sizes.length === 3 && sizes.every(({ textContent }) => / to /.test(textContent)); }, null, { timeout: 60000 });
  await files.getByRole('button', { name: /^lighthouse\.svg/ }).click();
  const drawing = await saved(page.getByRole('button', { name: 'Save lighthouse.svg' }));
  assert.ok(drawing.text.startsWith('<svg') && !/inkscape|sodipodi/.test(drawing.text));
  await files.getByRole('button', { name: /^lighthouse\.glb/ }).click();
  await page.getByText(/Drawn with (?:WebGPU|WebGL 2): 28 draw calls, 10,320 triangles/).waitFor();
  assert.ok((await saved(page.getByRole('button', { name: 'Save lighthouse.glb' }))).text.startsWith('glTF'));
  await page.getByRole('button', { name: 'Tuner' }).click();
  await page.getByRole('tab', { name: 'Shader' }).click();
  await page.getByText(/^Drawn with/).last().waitFor();

  for (const width of [390, 1440]) { await page.setViewportSize({ width, height: 850 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scrolling at ${width}`); }
  assert.deepEqual(outside, [], 'nothing leaves the browser');
  assert.deepEqual(errors, []);
  console.log('Frontend passed: UI Check, Page Builder, Layout Debugger, Overflow Scanner, Network Chaos, Bug Reporter and Asset Workbench.');
} finally {
  await browser.close();
}
