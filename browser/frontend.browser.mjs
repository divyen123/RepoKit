import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { checkTuner } from './tunerChecks.mjs';
import { checkScenes } from './sceneChecks.mjs';
import { checkComponents } from './componentChecks.mjs';
import { checkDesignSystem } from './designSystemChecks.mjs';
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
async function assertSameRow(...controls) {
  const centers = await Promise.all(controls.map((control) => control.evaluate((el) => {
    const { top, height } = el.getBoundingClientRect();
    return top + height / 2;
  })));
  assert.ok(Math.max(...centers) - Math.min(...centers) < 2, 'Toolbar controls should share a row');
}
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
const saved = async (button, encoding = 'latin1') => { const [file] = await Promise.all([page.waitForEvent('download'), button.click()]); return { name: file.suggestedFilename(), text: await readFile(await file.path(), encoding) }; };

try {
  await page.goto(`${url}/#/ui-check`);
  const found = panel('What was found');
  await found.getByRole('button', { name: /Almost the same height in/ }).first().click();
  const compareScreens = page.getByRole('button', { name: 'Visual regression', exact: true });
  await compareScreens.click();
  const visual = page.getByRole('dialog', { name: 'Visual regression' });
  const visualButton = (name) => visual.getByRole('button', { name, exact: true });
  await visualButton('Capture baseline').click();
  await visualButton('Save baseline PNG').waitFor();
  const baselineFile = await saved(visualButton('Save baseline PNG'));
  assert.equal(baselineFile.name, 'baseline.png');
  assert.ok(baselineFile.text.startsWith('\x89PNG'));
  await visualButton('Capture current').click();
  await visual.getByText(/Pass · 0 changed pixels/).waitFor();
  await visualButton('Close visual regression').click();
  await found.getByRole('button', { name: 'Both 38px' }).click();
  await found.getByRole('tab', { name: /Changes/ }).click();
  await found.getByText('38px').first().waitFor();
  await compareScreens.click();
  await visualButton('Capture current').click();
  await visual.getByText(/Review · [1-9]/).waitFor();
  const visualReport = JSON.parse((await saved(visualButton('Export report'), 'utf8')).text);
  assert.ok(visualReport.changed > 0 && visualReport.regions.length > 0);
  assert.deepEqual(visualReport.baseline, visualReport.current);
  await visualButton('Before / after').click();
  const visualImage = visual.locator('.rk-visual-image');
  const dragPicture = async (from, to) => {
    await visualImage.scrollIntoViewIfNeeded();
    const box = await visualImage.boundingBox();
    const move = ([x, y]) => page.mouse.move(box.x + x * box.width, box.y + y * box.height);
    await move(from);
    await page.mouse.down();
    await move(to);
    await page.mouse.up();
  };
  await dragPicture([0.5, 0.5], [0.72, 0.5]);
  assert.equal(await visual.getByLabel('Before and after split').inputValue(), '72');
  await visualButton('Ignore area').click();
  await dragPicture([0.1, 0.1], [0.55, 0.55]);
  await visualButton('Remove ignored area 1').click();
  await visualButton('Clear images').click();
  await visual.getByLabel('Baseline PNG file').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken') });
  await visual.getByRole('alert').filter({ hasText: 'Choose a PNG screenshot.' }).waitFor();
  const picture = async (label, change) => {
    const png = await page.evaluate((change) => {
      const c = document.createElement('canvas');
      c.width = 100; c.height = 100;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'black'; ctx.fillRect(0, 0, 100, 100);
      if (change) { ctx.fillStyle = 'rgb(40,0,0)'; ctx.fillRect(15, 15, 10, 10); }
      return c.toDataURL().split(',')[1];
    }, change);
    await visual.getByLabel(label + ' PNG file').setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await visual.getByText(label + ' · 100 × 100').waitFor();
  };
  await picture('Baseline', false);
  await picture('Current', true);
  await visual.getByText(/Review · 100 changed pixels/).waitFor();
  await visual.getByLabel('Channel tolerance').fill('40');
  await visual.getByText(/Pass · 0 changed pixels/).waitFor();
  await visual.getByLabel('Channel tolerance').fill('0');
  await visual.getByLabel('Allowed change (%)').fill('1');
  await visual.getByText(/Pass · 100 changed pixels/).waitFor();
  await visualButton('Ignore area').click();
  await dragPicture([0.05, 0.05], [0.4, 0.4]);
  const ignoredPixels = JSON.parse((await saved(visualButton('Export report'), 'utf8')).text);
  assert.equal(ignoredPixels.changed, 0);
  assert.equal(ignoredPixels.ignored, 1225);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await visual.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await visualButton('Clear images').click();
  await visualButton('Close visual regression').click();
  await page.setViewportSize({ width: 1440, height: 900 });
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
  await page.getByRole('button', { name: 'Data bindings' }).click();
  const bindings = page.getByRole('dialog', { name: 'Data bindings' });
  const bindButton = (name) => bindings.getByRole('button', { name, exact: true });
  const bound = page.frameLocator('iframe[title="Bound page preview"]');
  await bindings.getByLabel('Sample API JSON file').setInputFiles({
    name: 'catalog.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ catalog: { items: [{ title: 'Player piano', active: true, meta: { button: 'Order now' } }, { title: 'Synth', active: false, meta: { button: 'Order synth' } }] } })),
  });
  await bindButton('Add cards').click();
  await bound.getByText('Synth', { exact: true }).waitFor();
  await bindings.getByLabel('Visibility field').selectOption('active');
  await bound.getByText('Synth', { exact: true }).waitFor({ state: 'hidden' });
  const boundPart = bindings.getByRole('combobox', { name: 'Page part' });
  await boundPart.selectOption(await boundPart.locator('option').filter({ hasText: /button .*Button/ }).first().getAttribute('value'));
  await bindings.getByLabel('Text field').selectOption('meta.button');
  await bindings.getByLabel('Button callback').fill('onOrder');
  await bound.getByRole('button', { name: 'Order now' }).click();
  await bindings.getByText('Preview callback · onOrder').waitFor();
  await bindButton('Add table').click();
  await bound.locator('tbody tr').nth(1).waitFor();
  await bindButton('Add form').click();
  await bound.getByRole('button', { name: 'Subscribe' }).click();
  await bindings.getByText('Check the form fields first.').waitFor();
  await bound.getByLabel('Email').fill('example@example.test');
  await bound.getByRole('button', { name: 'Subscribe' }).click();
  await bindings.getByText('Preview callback · onSubscribe').waitFor();
  const tsxFile = await saved(bindButton('Download ProductGrid.tsx'), 'utf8');
  assert.match(tsxFile.text, /interface ProductGridProps/);
  assert.match(tsxFile.text, /props\.onOrder/);
  assert.doesNotMatch(tsxFile.text, /Player piano|Order synth|example@example/);
  await bindings.getByLabel('Code format').selectOption('jsx');
  assert.doesNotMatch((await saved(bindButton('Download ProductGrid.jsx'))).text, /interface ProductGridProps/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await bindings.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await bindButton('Close data bindings').click();
  await page.getByRole('button', { name: 'Start over' }).click();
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
  await assertSameRow(shown('.rk-fe-tools .rk-build-state'), statePicker, page.getByRole('button', { name: 'Data bindings' }));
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
  await page.getByRole('button', { name: 'Layout shifts', exact: true }).click();
  const shifts = page.getByRole('dialog', { name: 'Layout shifts' });
  await shifts.getByRole('button', { name: /moved 84px/ }).first().click();
  await shifts.getByText(/Content inserted/).waitFor();
  assert.ok(await shifts.locator('svg[aria-label="Recorded movement"] rect').count() >= 2);
  await shifts.getByLabel('Show recorded positions').uncheck();
  assert.equal(await shifts.locator('svg[aria-label="Recorded movement"]').count(), 0);
  for (const dismiss of ['button', 'escape', 'backdrop']) {
    await shifts.getByRole('button', { name: 'Get the helper' }).click();
    const helper = shifts.getByRole('dialog', { name: 'The helper for your app' });
    await helper.waitFor();
    if (dismiss === 'button') await helper.getByRole('button', { name: 'Close', exact: true }).click();
    if (dismiss === 'escape') await page.keyboard.press('Escape');
    if (dismiss === 'backdrop') await page.mouse.click(5, 5);
    await shifts.locator('dialog').waitFor({ state: 'detached' });
    assert.ok(await shifts.getByText(/moved 84px/).first().isVisible());
    assert.equal(await shifts.getByLabel('Show recorded positions').isChecked(), false);
  }
  await shifts.getByRole('button', { name: 'Reload preview' }).click();
  await shifts.getByText(/moved 84px/).first().waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await shifts.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await shifts.getByRole('button', { name: 'Close layout shifts' }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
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
  await page.getByRole('button', { name: 'Find breakpoints' }).click();
  const discovery = page.getByRole('dialog', { name: 'Breakpoint discovery' });
  await discovery.getByLabel('Viewport preset').selectOption('landscape');
  await discovery.getByLabel('Last width (px)').fill('580');
  await discovery.getByRole('button', { name: 'Scan widths' }).click();
  await discovery.getByText(/13 widths checked/).waitFor();
  await discovery.getByLabel('Viewport preset').selectOption('keyboard');
  await discovery.getByLabel('Last width (px)').fill('342');
  await discovery.getByLabel('Keyboard height (px)').fill('900');
  await discovery.getByText(/leaves at least/).waitFor();
  await discovery.getByLabel('Keyboard height (px)').fill('300');
  // A control fails only between device widths. Add it to the isolated measurement copy.
  await page.evaluate(() => {
    const observer = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.tagName !== 'IFRAME' || node.style.position !== 'fixed') continue;
        observer.disconnect();
        node.addEventListener('load', () => {
          const doc = node.contentDocument, style = doc.createElement('style'), button = doc.createElement('button');
          style.textContent = '#width-probe{width:30px;height:30px}@media(min-width:329px) and (max-width:332px){#width-probe{width:15px}}';
          button.id = 'width-probe';
          button.textContent = 'X';
          doc.head.append(style);
          doc.body.prepend(button);
        }, { once: true });
      }
    });
    observer.observe(document.body, { childList: true });
  });
  await discovery.getByRole('button', { name: 'Scan widths' }).click();
  await discovery.getByText(/23 widths checked/).waitFor();
  const rangeFile = JSON.parse((await saved(discovery.getByRole('button', { name: 'Export breakpoints' }), 'utf8')).text);
  assert.equal(rangeFile.visibleHeight, 544);
  assert.ok(rangeFile.findings.some((r) => r.selector === '#width-probe' && r.start === 329 && r.end === 332));
  assert.ok(rangeFile.findings.length && rangeFile.findings.every(({ start, end }) => start >= 320 && end <= 342));
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await discovery.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await discovery.getByRole('button', { name: 'Close breakpoint discovery' }).click();
  assert.equal(await shown('.rk-scan-screen').count(), 4);
  assert.match((await saved(page.getByRole('button', { name: 'Save picture' }))).name, /\.png$/);
  const comparison = misfits.getByRole('region', { name: 'Scan comparison' });
  await comparison.getByRole('button', { name: 'Pin scan' }).click();
  await comparison.getByText('0 new', { exact: true }).waitFor();
  const localization = page.getByRole('combobox', { name: 'Localization' });
  const sampleLength = page.getByRole('combobox', { name: 'Sample length' });
  const checkLocaleRow = () => assertSameRow(shown('.rk-scan .rk-fe-page'), localization, sampleLength,
    page.getByRole('button', { name: 'Find breakpoints' }), page.getByRole('button', { name: 'Copy selectors' }), shown('.rk-scan .rk-fe-steps'));
  const sampleText = () => shown('.rk-scan-screen iframe').evaluateAll((frames) => frames.map((f) => f.contentDocument.body.innerText));
  const original = await sampleText();
  const waitForScan = () => page.waitForFunction(() => document.querySelector('.rk-scan-compare button:not(:disabled)')?.textContent.includes('Replace pin'));
  await localization.selectOption('arabic');
  await waitForScan();
  assert.ok((await sampleText()).every((text) => text.includes('نص تجريبي')));
  assert.ok(await shown('.rk-scan-screen iframe').evaluateAll((frames) => frames.every((f) => f.contentDocument.documentElement.dir === 'rtl')));
  await localization.selectOption('username');
  await waitForScan();
  await checkLocaleRow();
  assert.ok((await sampleText()).every((text) => text.includes('@alexandra')));
  await localization.selectOption('longer');
  await sampleLength.selectOption('200');
  await waitForScan();
  await checkLocaleRow();
  assert.ok((await sampleText()).every((text) => text.includes('extend')));
  await localization.selectOption('unbroken');
  await sampleLength.selectOption('120');
  await waitForScan();
  await checkLocaleRow();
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
  const editor = page.getByRole('dialog', { name: 'Response editor' });
  await page.getByRole('button', { name: 'Response editor' }).click();
  const capturedWeather = editor.getByRole('option', { name: /GET \/api\/weather · 200/ });
  await editor.getByLabel('Captured answer').selectOption(await capturedWeather.getAttribute('value'));
  await editor.getByRole('button', { name: /0 · "Today: sunny/ }).click();
  await editor.getByLabel('Replacement JSON').fill('"Forecast from fixture"');
  await editor.getByRole('button', { name: 'Replace', exact: true }).click();
  await editor.getByLabel('Fixture name').fill('Forecast');
  await editor.getByRole('button', { name: 'Save fixture' }).click();
  await editor.getByLabel('Response JSON').fill('invalid');
  assert.ok(await editor.getByRole('button', { name: 'Start mock' }).isDisabled());
  await editor.getByRole('button', { name: 'Forecast', exact: true }).click();
  assert.match((await saved(editor.getByRole('button', { name: 'Export Playwright mock' }))).text, /Forecast from fixture/);
  await editor.getByRole('button', { name: 'Start mock' }).click();
  await page.getByText(/Mocking JSON/).waitFor();
  await app.getByRole('button', { name: 'Show the weather' }).click();
  await app.getByText('Forecast from fixture').waitFor();
  await levers.getByText('200 · mock').waitFor();
  await page.getByRole('button', { name: 'Stop mock' }).click();
  await app.getByRole('button', { name: 'Show the weather' }).click();
  await app.getByText(/Today: sunny/).waitFor();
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
  await testDialog.getByRole('button', { name: 'Add checkpoint' }).click();
  await testDialog.getByLabel('Check 1 after').selectOption('0');
  await testDialog.getByLabel('Text 1', { exact: true }).fill('Checkout started');
  const checked = await spec.inputValue();
  assert.match(checked, /Check 1 after navigation[\s\S]*Checkout started[\s\S]*Action 1/);
  assert.doesNotMatch(checked, /page\.route|scenario/);
  assert.match(checked, /toContainText\("Payment failed"\)/);
  const adjusted = checked.replace('Regression test', 'Checkout failure');
  await spec.fill(adjusted);
  const exported = await saved(testDialog.getByRole('button', { name: 'Download test' }), 'utf8');
  assert.equal(exported.name, 'regression.spec.js');
  assert.equal(exported.text.replaceAll('\r', ''), adjusted);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
  await testDialog.getByRole('button', { name: 'Copy test' }).click();
  await testDialog.getByText('Test copied').waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', ''), adjusted);
  await testDialog.getByRole('button', { name: 'Close test' }).click();
  await actual.fill('The last digits overflow.');
  await reports.getByRole('button', { name: /Verify fix/ }).click();
  const verify = page.getByRole('dialog', { name: 'Verify fix' });
  const runJson = (status) => JSON.stringify({ suites: [{ title: 'Checkout', specs: [{ title: 'Submit order', tests: [{ projectName: 'Chrome', results: [{
    status, steps: status === 'failed' ? [{ title: 'Final check', error: { message: 'Expected: saved\nReceived: discarded' } }] : [],
  }] }] }] }] });
  await verify.getByLabel('Before results file').setInputFiles({ name: 'before.json', mimeType: 'application/json', buffer: Buffer.from(runJson('failed')) });
  await verify.getByLabel('Before test').selectOption('0');
  await verify.getByText('Failed step 1 · Final check').waitFor();
  await verify.getByText('Actual · discarded').waitFor();
  await verify.getByLabel('Fix applied').check();
  await verify.getByText('Fixed · awaiting test').waitFor();
  await verify.getByLabel('After results', { exact: true }).fill(runJson('passed'));
  await verify.getByLabel('After test').selectOption('0');
  await verify.getByText('Verified', { exact: true }).waitFor();
  const verificationFile = await saved(verify.getByRole('button', { name: 'Export verification' }), 'utf8');
  assert.equal(JSON.parse(verificationFile.text).status, 'Verified');
  assert.doesNotMatch(verificationFile.text, /discarded|saved|data:image/);
  await verify.getByRole('button', { name: 'Close verification' }).click();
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
  await reports.getByRole('button', { name: 'Verify fix · Verified' }).waitFor();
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
  await checkDesignSystem(page);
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
