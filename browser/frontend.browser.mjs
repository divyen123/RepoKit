import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { checkTuner } from './tunerChecks.mjs';
import { checkScenes } from './sceneChecks.mjs';
import { checkComponents } from './componentChecks.mjs';
import { checkSurfaces } from './surfaceChecks.mjs';
import { checkMotion } from './motionChecks.mjs';
import { checkTokens } from './tokenChecks.mjs';
import { checkLibrary } from './libraryChecks.mjs';
import { checkWorkbench } from './workbenchChecks.mjs';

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
/** Where a part of the shown page lies in the window. RepoKit draws the page smaller than it is. */
const spotOn = (selector, down = 0.5) => page.evaluate(([name, share]) => { const frame = [...document.querySelectorAll('.rk-desk-sheet > iframe')].find((one) => one.offsetParent), outer = frame.getBoundingClientRect(), scale = outer.width / frame.contentWindow.innerWidth, box = frame.contentDocument.querySelector(name).getBoundingClientRect(); return { x: outer.left + (box.left + box.width / 2) * scale, y: outer.top + (box.top + box.height * share) * scale }; }, [selector, down]);
/** Drags a part of the shelf to a place and gives what RepoKit says there, before the part is let go. */
async function drag(name, to) {
  const from = await page.locator('.rk-shelf').getByRole('button', { name, exact: true }).boundingBox();
  await page.mouse.move(from.x + 20, from.y + 14); await page.mouse.down(); await page.mouse.move(from.x + 32, from.y + 24, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 6 }); await page.waitForTimeout(150);
  const said = await page.locator('.rk-ghost').innerText(), isWarning = await page.locator('.rk-ghost[data-warn]').count();
  await page.mouse.up(); await page.waitForTimeout(150);
  return { said: said.trim(), isWarning: isWarning > 0 };
}
const partsOf = () => page.evaluate(() => [...[...document.querySelectorAll('.rk-desk-sheet > iframe')].find((one) => one.offsetParent).contentDocument.querySelectorAll('main > *')].map((part) => [...part.children].map(({ localName }) => localName).join(' ')));
const saved = async (button) => { const [file] = await Promise.all([page.waitForEvent('download'), button.click()]); return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'latin1') }; };

try {
  await page.goto(`${url}/#/ui-check`);
  const found = panel('What was found');
  await found.getByRole('button', { name: /Almost the same height in/ }).first().click();
  await found.getByRole('button', { name: 'Both 38px' }).click();
  await found.getByRole('tab', { name: /Changes/ }).click();
  await found.getByText('38px').first().waitFor();
  // The whole page can be seen, down to its end, and with nothing beside it when somebody wants that.
  const seen = () => page.evaluate(() => { const frame = [...document.querySelectorAll('.rk-desk-sheet > iframe')].find((one) => one.offsetParent), box = frame.getBoundingClientRect(), desk = frame.closest('.rk-desk').getBoundingClientRect(), { scrollingElement: root } = frame.contentDocument; root.scrollTo({ top: root.scrollHeight, behavior: 'instant' }); const end = frame.contentDocument.querySelector('footer').getBoundingClientRect(); return { fits: box.bottom <= desk.bottom + 1 && box.right <= desk.right + 1 && box.bottom <= innerHeight, end: end.bottom <= frame.contentWindow.innerHeight + 1, width: Math.round(box.width) }; });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(300);
  const small = await seen();
  await page.getByRole('button', { name: 'Only the page' }).click();
  await page.waitForTimeout(300);
  const big = await seen();
  assert.deepEqual([small.fits, small.end, big.fits, big.end, big.width > small.width * 1.2], [true, true, true, true, true], JSON.stringify([small, big]));
  await page.getByRole('button', { name: 'Only the page' }).click();
  await page.setViewportSize({ width: 1440, height: 900 });

  await go('page-builder');
  const shelf = page.getByRole('region', { name: 'Parts' }), newPage = panel('The new page'), tab = (name) => shelf.getByRole('tab', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Start page', exact: true }).click();
  await tab('Basic');
  const title = await drag('Title', await spotOn('main h2', 0.9));
  assert.deepEqual([title.isWarning, title.said.startsWith('The page has two main titles')], [true, true], title.said);
  const strip = page.locator('.rk-tools-warn');
  await strip.getByRole('button', { name: 'Make it a smaller heading' }).click();
  await strip.waitFor({ state: 'hidden' });
  assert.ok(!(await drag('Button', await spotOn('main h1', 0.95))).isWarning);
  assert.match((await partsOf())[0], /^h1 button/);
  // One of the page's own sections, and a new part after it, which gets a section of its own.
  await page.getByRole('button', { name: 'Start over' }).click();
  await tab('Your parts');
  await shelf.getByRole('button', { name: /^Sections/ }).click();
  await shelf.getByRole('button', { name: /^Add Section/ }).first().click();
  await tab('Basic');
  await shelf.getByRole('button', { name: 'Text', exact: true }).click();
  await page.waitForTimeout(200);
  assert.deepEqual([(await partsOf()).length, (await partsOf())[1]], [2, 'p']);
  await tab('Your parts');
  await shelf.getByRole('button', { name: 'bookings' }).click();
  await newPage.getByRole('tab', { name: /Code/ }).click();
  await newPage.getByRole('textbox', { name: 'Name of the page' }).fill('Gift cards');
  await newPage.getByText(/maxlength/i).first().waitFor();
  const statePicker = page.getByRole('combobox', { name: 'Page state', exact: true });
  const pageCode = newPage.locator('pre[aria-label="Code of the new page"]');
  const successful = await pageCode.innerText();
  await statePicker.selectOption('error');
  await pageCode.getByText(/Try again/).waitFor();
  await page.getByRole('button', { name: 'Copy success layout' }).click();
  assert.equal(await pageCode.innerText(), successful);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await pageCode.getByText(/Try again/).waitFor();
  await statePicker.selectOption('loading');
  assert.match(await pageCode.innerText(), /Loading/);
  await statePicker.selectOption('empty');
  assert.match(await pageCode.innerText(), /No results/);
  await statePicker.selectOption('success');
  assert.equal(await pageCode.innerText(), successful);
  await newPage.getByRole('checkbox', { name: 'Export all states as React' }).check();
  const stateCode = await pageCode.innerText();
  assert.match(stateCode, /switch \(state\)/);
  assert.match(stateCode, /onClick=\{onRetry\}/);
  assert.match(stateCode, /data\?\.\["errorMessage"\]/);
  assert.equal((await saved(newPage.getByRole('button', { name: 'Download', exact: true }))).name, 'GiftCardsStates.jsx');
  await newPage.getByRole('checkbox', { name: 'Export all states as React' }).uncheck();

  await go('layout-debugger');
  const reasons = panel('Reasons').locator('.rk-why-cause'), count = await reasons.first().waitFor().then(() => reasons.count());
  for (let i = 0; i < count; i++) { await reasons.nth(i).locator('button').first().click(); await page.waitForTimeout(80); assert.ok(await shown('.rk-desk-sheet > iframe').count(), `the page stays when reason ${i + 1} is opened`); }
  await reasons.first().locator('button').first().click();
  await panel('Reasons').getByRole('button', { name: 'Use this fix' }).first().click();
  const layoutCopy = shown('.rk-desk-sheet > iframe');
  await layoutCopy.evaluate((frame) => {
    const doc = frame.contentDocument;
    const style = doc.createElement('style');
    style.id = 'container-rules';
    style.textContent = '#probe-box{container: card / inline-size; width:500px; padding:0} #probe-box div{width:357px; height:8px} @container card (min-width: 400px){#probe-box div{height:20px}}';
    const box = doc.createElement('section');
    box.id = 'probe-box'; box.dataset.rk = 'container-demo';
    box.append(doc.createElement('div'));
    doc.head.append(style); doc.body.prepend(box);
  });
  const inspector = panel('Reasons').getByRole('region', { name: 'Container query inspector' });
  await panel('Reasons').getByRole('tab', { name: 'Container' }).click();
  await inspector.getByRole('combobox', { name: 'Container box' }).selectOption('container-demo');
  await inspector.getByText('Matches', { exact: true }).waitFor();
  await inspector.getByRole('slider').press('Home');
  await inspector.getByText('Inactive', { exact: true }).waitFor();
  await inspector.getByText(/horizontal overflow\./).waitFor();
  await inspector.getByRole('button', { name: 'Find overflow widths' }).click();
  await inspector.getByRole('button', { name: 'Fits at 357px' }).click();
  await inspector.getByText(/No horizontal overflow/).waitFor();
  await panel('Reasons').getByRole('tab', { name: /Changes/ }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.rk-desk-sheet iframe')].find((f) => f.offsetParent)?.contentDocument.getElementById('probe-box')?.style.width === '');
  await layoutCopy.evaluate((frame) => {
    for (const id of ['probe-box', 'container-rules']) frame.contentDocument.getElementById(id).remove();
  });

  await go('overflow-scanner');
  const misfits = panel('What does not fit');
  await misfits.locator('.rk-check-group li').first().waitFor();
  assert.equal(await shown('.rk-scan-screen').count(), 4);
  assert.match((await saved(page.getByRole('button', { name: 'Save picture' }))).name, /\.png$/);
  const comparison = misfits.getByRole('region', { name: 'Scan comparison' });
  await comparison.getByRole('button', { name: 'Pin scan' }).click();
  await comparison.getByText('0 new', { exact: true }).waitFor();
  const localization = page.getByRole('combobox', { name: 'Localization' });
  const sampleText = () => shown('.rk-scan-screen iframe').evaluateAll((frames) => frames.map((f) => f.contentDocument.body.innerText));
  const original = await sampleText();
  const waitForScan = () => page.waitForFunction(() => document.querySelector('.rk-scan-compare button:not(:disabled)')?.textContent.includes('Replace pin'));
  await localization.selectOption('arabic');
  await waitForScan();
  assert.ok((await sampleText()).every((text) => text.includes('نص تجريبي')));
  assert.ok(await shown('.rk-scan-screen iframe').evaluateAll((frames) => frames.every((f) => f.contentDocument.documentElement.dir === 'rtl')));
  await localization.selectOption('username');
  await waitForScan();
  assert.ok((await sampleText()).every((text) => text.includes('@alexandra')));
  await localization.selectOption('longer');
  await waitForScan();
  assert.ok((await sampleText()).every((text) => text.includes('extend')));
  await localization.selectOption('unbroken');
  await page.getByRole('combobox', { name: 'Sample length' }).selectOption('120');
  await waitForScan();
  assert.ok((await sampleText()).every((text) => text.includes('OrderReference')));
  await misfits.getByRole('button', { name: 'Restore original' }).click();
  await comparison.getByText('0 new', { exact: true }).waitFor();
  assert.deepEqual(await sampleText(), original);
  await misfits.locator('.rk-check-group li > button').first().click();
  await misfits.getByRole('button', { name: 'Use this fix' }).first().click();
  await comparison.getByRole('button', { name: /^[1-9]\d* resolved$/ }).click();
  assert.match(await comparison.innerText(), /Phone/);
  await comparison.getByRole('button', { name: 'Replace pin' }).click();
  await comparison.getByText('0 resolved', { exact: true }).waitFor();
  await comparison.getByRole('button', { name: 'Unpin' }).click();
  assert.match((await saved(misfits.getByRole('button', { name: 'Download repokit-scan.mjs' }))).text, /function compareScans\(/);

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
  await levers.getByLabel('Only addresses or queries with').fill('/api/weather');
  await levers.getByText('500 once', { exact: true }).click();
  await levers.getByText('Waiting for a match').waitFor();
  await app.locator('#q').fill('lo');
  await app.locator('#said').filter({ hasText: 'rooms for' }).waitFor();
  assert.ok(await levers.getByRole('radio', { name: '500 once' }).isChecked());
  await app.getByRole('button', { name: 'Show the weather' }).click();
  await levers.getByText('Waiting for a retry').waitFor();
  await app.getByRole('button', { name: 'Try weather again' }).click();
  await levers.getByText(/Retry returned 200/).waitFor();
  await app.getByText(/Today: sunny/).waitFor();
  const simulated = levers.getByRole('listitem').filter({ hasText: '500 · simulated' });
  await simulated.getByText(/The page says/).waitFor();
  assert.doesNotMatch(await simulated.innerText(), /Today: sunny/);
  assert.equal(await levers.getByRole('listitem').filter({ hasText: '/api/weather' }).count(), 2);
  await levers.getByRole('button', { name: 'Clear' }).click();
  await levers.getByText(/Retry returned 200/).waitFor({ state: 'hidden' });

  // A sequence consumes only the app's own matching requests and ends after the normal response.
  const scenario = page.getByRole('dialog', { name: 'Scenario builder' });
  const builder = page.getByRole('button', { name: 'Scenario builder' });
  await builder.click();
  await scenario.getByLabel('Retry-After 1').fill('60');
  await scenario.getByLabel('Delay 2').fill('25');
  await scenario.getByLabel('Scenario name').fill('Weather retry');
  await scenario.getByRole('button', { name: 'Save in this tab' }).click();
  await scenario.getByRole('button', { name: 'Reset steps' }).click();
  await scenario.getByRole('button', { name: 'Weather retry', exact: true }).click();
  assert.equal(await scenario.getByLabel('Retry-After 1').inputValue(), '60');
  const routeFile = await saved(scenario.getByRole('button', { name: 'Export Playwright route' }));
  assert.match(routeFile.text, /route\.fulfill/);
  await scenario.getByRole('button', { name: 'Start scenario' }).click();
  const timeline = page.getByRole('region', { name: 'Scenario progress' });
  await timeline.getByRole('button', { name: 'Stop scenario' }).waitFor();
  await app.getByRole('button', { name: 'Show the weather' }).click();
  await timeline.getByText('429', { exact: true }).waitFor();
  await app.getByRole('button', { name: 'Try weather again' }).click();
  await timeline.getByText('503', { exact: true }).waitFor();
  await timeline.getByText(/Earlier than Retry-After/).waitFor();
  await app.getByRole('button', { name: 'Try weather again' }).click();
  await app.getByText(/Today: sunny/).waitFor();
  await timeline.getByText(/Server returned success.*Page changed/).waitFor();
  await timeline.getByRole('button', { name: 'Dismiss scenario' }).click();
  await builder.click();
  await scenario.getByRole('button', { name: 'Start scenario' }).click();
  await timeline.getByRole('button', { name: 'Stop scenario' }).click();
  await timeline.getByRole('button', { name: 'Dismiss scenario' }).click();
  await builder.click();
  await scenario.getByRole('button', { name: 'Build test in Bug Reporter' }).click();
  await page.getByText(/Playwright export includes GET \/api\/weather/).waitFor();

  await go('bug-reporter');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await app.locator('main').evaluate((el) => {
    const field = document.createElement('input');
    field.type = 'password';
    field.id = 'pin';
    el.append(field);
  });
  await app.locator('#pin').pressSequentially('private-password');
  await app.locator('#pay').click();
  await page.getByText(/2 of 50 actions/).waitFor();
  await page.waitForTimeout(400); // the answer and the error it causes
  async function markBug(selector) {
    await page.getByRole('button', { name: 'Point at a bug' }).click();
    await page.getByRole('button', { name: 'Click it in the app' }).waitFor();
    const box = await app.locator(selector).boundingBox();
    await page.mouse.move(box.x - 12, box.y - 12); await page.mouse.down(); await page.mouse.move(box.x + box.width + 14, box.y + box.height + 12, { steps: 4 }); await page.mouse.up();
  }
  await markBug('.price');
  const reports = panel('Bug reports'), preview = reports.locator('pre'), prompt = await preview.innerText();
  assert.match(prompt, /Code: src\/parts\/PriceSum\.vue:4/); assert.match(prompt, /reading 'number'/); assert.match(prompt, /Failed requests:[\s\S]*\[hidden\]/);
  assert.doesNotMatch(prompt, /Steps to reproduce|Expected behavior|Actual behavior/);
  const steps = reports.getByLabel('Steps to reproduce'), actual = reports.getByLabel('Actual behavior');
  await steps.fill('Open /stay?token=private-test\nCheck the total');
  await reports.getByLabel('Expected behavior').fill('The price fits.');
  await reports.getByRole('button', { name: /Generate test · 2 actions/ }).click();
  const testDialog = page.getByRole('dialog', { name: 'Playwright test' }), spec = testDialog.getByLabel('Playwright code');
  const recorded = await spec.inputValue();
  assert.equal(await testDialog.getByLabel('Starting path').inputValue(), '/');
  assert.match(recorded, /page\.route[\s\S]*locator\("#pin"\)\.fill\(input1\)[\s\S]*locator\("#pay"\)\.click\(\)/);
  assert.match(recorded, /getByText\("The price fits\."/);
  assert.doesNotMatch(recorded, /private-password|private-test|4242424242424242|PriceSum|api\/pay/);
  await testDialog.getByRole('checkbox', { name: /Include GET/ }).uncheck();
  await testDialog.getByRole('combobox', { name: 'Check' }).selectOption('contains');
  await testDialog.getByLabel('Expected text').fill('Payment failed');
  const checked = await spec.inputValue();
  assert.doesNotMatch(checked, /page\.route|scenario/);
  assert.match(checked, /toContainText\("Payment failed"\)/);
  const adjusted = checked.replace('Regression test', 'Checkout failure');
  await spec.fill(adjusted);
  const exported = await saved(testDialog.getByRole('button', { name: 'Download test' }));
  assert.equal(exported.name, 'regression.spec.js');
  assert.equal(exported.text.replaceAll('\r', ''), adjusted);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
  await testDialog.getByRole('button', { name: 'Copy test' }).click();
  await testDialog.getByText('Test copied').waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', ''), adjusted);
  await testDialog.getByRole('button', { name: 'Close test' }).click();
  await actual.fill('The last digits overflow.');
  await reports.getByRole('checkbox', { name: /Requests/ }).uncheck();
  const edited = await preview.innerText();
  assert.match(edited, /Steps to reproduce\n1\. Open \/stay\?token=\[hidden\]\n2\. Check the total\n\nExpected behavior\nThe price fits\.\n\nActual behavior\nThe last digits overflow\./);
  assert.match(edited, /reading 'number'/);
  assert.doesNotMatch(edited, /private-test|Failed requests:/);
  await reports.getByRole('button', { name: 'Copy prompt' }).click();
  await reports.getByRole('button', { name: 'Copied' }).waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', '').trim(), edited.trim());
  await markBug('#pay');
  const tabs = reports.getByRole('group', { name: 'Reports' });
  await tabs.getByRole('button', { name: '2' }).waitFor();
  assert.equal(await steps.inputValue(), '');
  assert.equal(await actual.inputValue(), '');
  await actual.fill('No booking number.');
  await reports.getByRole('button', { name: 'Generate test', exact: true }).click();
  await testDialog.getByLabel('Expected text').fill('Booking confirmed');
  assert.doesNotMatch(await spec.inputValue(), /#pin|REPOKIT_INPUT_|#pay/);
  await testDialog.getByRole('button', { name: 'Close test' }).click();
  await tabs.getByRole('button', { name: '1' }).click();
  assert.equal(await preview.innerText(), edited);
  await reports.getByRole('button', { name: 'Delete this report' }).click();
  assert.equal(await actual.inputValue(), 'No booking number.');

  await go('asset-workbench');
  const files = page.getByRole('navigation', { name: 'Files' });
  await page.waitForFunction(() => { const sizes = [...document.querySelectorAll('.rk-assets nav small')]; return sizes.length === 3 && sizes.every(({ textContent }) => / to /.test(textContent)); }, null, { timeout: 60000 });
  await files.getByRole('button', { name: /^lighthouse\.svg/ }).click();
  const drawing = await saved(page.getByRole('button', { name: 'Save lighthouse.svg' }));
  assert.ok(drawing.text.startsWith('<svg') && !/inkscape|sodipodi/.test(drawing.text));
  await files.getByRole('button', { name: /^lighthouse\.glb/ }).click();
  await page.getByText(/Drawn with (?:WebGPU|WebGL 2): 28 draw calls, 10,320 triangles/).waitFor();
  assert.ok((await saved(page.getByRole('button', { name: 'Save lighthouse.glb' }))).text.startsWith('glTF'));
  await checkTuner(page);
  await checkScenes(page);
  await checkComponents(page);
  await checkSurfaces(page);
  await checkMotion(page);
  await checkTokens(page);

  // Every module once more in the same visit, with everything still open in it. Leaving one and coming back once made the window blank.
  for (const id of ['ui-check', 'layout-debugger', 'page-builder', 'overflow-scanner', 'bug-reporter', 'network-chaos', 'schema', 'asset-workbench', 'layout-debugger', 'ui-check']) {
    await go(id);
    if (id === 'schema') await page.getByRole('button', { name: 'More schema options' }).waitFor();
    else await page.waitForTimeout(350);
    assert.equal(await page.locator('.rk-crash').count(), 0, id);
    assert.ok((await page.locator('main:not(.rk-welcome)').innerText()).trim().length > 60, `${id} is not blank`);
  }

  for (const width of [390, 1440]) { await page.setViewportSize({ width, height: 850 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scrolling at ${width}`); }
  await go('asset-workbench');
  await checkLibrary(page);
  await checkWorkbench(page);
  assert.deepEqual(outside, [], 'nothing leaves the browser');
  assert.deepEqual(errors, []);
  console.log('Frontend passed: UI Check, Page Builder, Layout Debugger, Overflow Scanner, Network Chaos, Bug Reporter and Asset Workbench.');
} finally {
  await browser.close();
}
