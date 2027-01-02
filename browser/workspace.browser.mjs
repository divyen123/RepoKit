import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';
import { SIDES, suitesOf } from '../src/core/suites.js';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width: 1520, height: 920 },
  reducedMotion: 'reduce',
  permissions: ['clipboard-read', 'clipboard-write'],
  acceptDownloads: true,
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const url = process.env.REPOKIT_URL || 'http://localhost:5173';

try {
  await page.goto(url);
  await page.getByRole('button', { name: 'Get Started' }).click();
  await page.getByRole('heading', { name: 'What are you working on?' }).waitFor();
  for (const side of SIDES) {
    await page.getByRole('button', { name: new RegExp(`^${side.title} `) }).click();
    await page.getByRole('heading', { name: `${side.title} modules` }).waitFor();
    assert.equal(await page.getByRole('list', { name: `${side.title} modules` }).getByRole('listitem').count(), suitesOf(side.id).length);
    await page.getByRole('button', { name: 'Backend or Frontend' }).click();
  }
  await page.getByRole('button', { name: 'Team .env', exact: true }).click();

  // Repeated lines and layered files are distinguishable without revealing old values.
  const envFile = (name, content) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) });
  await page.getByLabel('Environment files').setInputFiles([
    envFile('.env', 'PORT=3000\nAPI_TOKEN=old-private-value\nexport API_TOKEN=next-private-value\nHOST=localhost'),
    envFile('.env.local', '# local\nPORT=8080'),
    envFile('.env.production', 'PORT=3000\nHOST=prod'),
  ]);
  await page.getByRole('button', { name: 'Duplicates (2)' }).click();
  await page.getByLabel('Duplicate definitions for API_TOKEN in development').click();
  await page.getByLabel('Override definitions for PORT in development').click();
  const portRow = page.getByRole('row').filter({ hasText: 'PORT' });
  assert.match(await portRow.innerText(), /8080/);
  assert.match(await portRow.innerText(), /\.env\.local:2\s*Used in preview/);
  assert.equal(await page.getByRole('row').filter({ hasText: 'HOST' }).count(), 0);
  const tokenRow = page.getByRole('row').filter({ hasText: 'API_TOKEN' });
  assert.match(await tokenRow.innerText(), /\.env:2\s*\.env:3\s*Used in preview/);
  assert.doesNotMatch(await tokenRow.innerText(), /private-value/);
  const [envExport] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export .env.example' }).click()]);
  const sanitized = await readFile(await envExport.path(), 'utf8');
  assert.doesNotMatch(sanitized, /private-value|8080/);
  assert.equal(sanitized.match(/^PORT=$/gm)?.length, 1);
  await page.getByRole('button', { name: 'Resolution inspector' }).click();
  const resolution = page.getByRole('dialog', { name: 'Environment resolution' });
  const portSources = resolution.getByRole('article', { name: 'PORT', exact: true });
  assert.match(await portSources.innerText(), /Build\s*\.env\.production:1/);
  await resolution.getByLabel('Framework').selectOption('next');
  assert.match(await portSources.innerText(), /Build\s*\.env\.local:2/);
  await portSources.locator('summary').nth(1).click();
  assert.match(await portSources.innerText(), /\.env\.production:1/);
  assert.doesNotMatch(await resolution.innerText(), /private-value|8080|localhost/);
  await resolution.getByLabel('Framework').selectOption('node');
  await resolution.getByLabel('Build env file').selectOption('.env.local');
  await resolution.getByLabel('Build env file').selectOption('.env.production');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await resolution.evaluate((el) => el.scrollWidth <= el.clientWidth));
  const [sourceReport] = await Promise.all([page.waitForEvent('download'), resolution.getByRole('button', { name: 'Export sources' }).click()]);
  const sourceText = await readFile(await sourceReport.path(), 'utf8');
  assert.doesNotMatch(sourceText, /private-value|8080|localhost/);
  assert.deepEqual(JSON.parse(sourceText).orders[1], ['.env.local', '.env.production']);
  await resolution.getByRole('button', { name: 'Close resolution' }).click();
  await page.setViewportSize({ width: 1520, height: 920 });
  await page.getByRole('button', { name: 'Validation rules' }).click();
  const validation = page.getByRole('dialog', { name: 'Environment validation' });
  await validation.getByLabel('Key', { exact: true }).fill('PORT');
  await validation.getByRole('combobox', { name: 'Type', exact: true }).selectOption('port');
  await validation.getByLabel('Requires when set').fill('API_TOKEN');
  await validation.getByRole('button', { name: 'Add rule' }).click();
  await validation.getByText('PORT · Requires API_TOKEN', { exact: true }).waitFor();
  await validation.getByRole('region', { name: 'Validation results' }).getByText('development').locator('..').filter({ hasText: 'Passed' }).waitFor();
  const [policy] = await Promise.all([page.waitForEvent('download'), validation.getByRole('button', { name: 'Export CI validator' }).click()]);
  const validator = await readFile(await policy.path(), 'utf8');
  assert.doesNotMatch(validator, /private-value|8080|localhost/);
  const ci = (env) => spawnSync(process.execPath, ['--input-type=module', '-', 'production'], { env, input: validator, encoding: 'utf8' });
  assert.equal(ci({ PORT: '3000', API_TOKEN: 'placeholder' }).status, 0);
  assert.equal(ci({ PORT: 'bad' }).status, 1);
  await validation.getByRole('button', { name: 'Edit PORT' }).click();
  await validation.getByLabel('Requires when set').fill('');
  await validation.getByRole('button', { name: 'Update rule' }).click();
  await validation.getByRole('region', { name: 'Validation results' }).getByText('production').locator('..').filter({ hasText: 'Passed' }).waitFor();
  await validation.getByRole('button', { name: 'Remove PORT' }).click();
  await validation.getByRole('button', { name: 'Close validation' }).click();
  await page.getByLabel('Add environment key').fill('PORT');
  await page.getByLabel('Add environment key').press('Enter');
  await page.getByText(/PORT already exists/).waitFor();
  assert.match(await portRow.innerText(), /8080/);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])), /private-value/);
  await page.getByRole('button', { name: 'Demo Envs' }).click();

  // Dropdowns open with an animation, and the three-dot menu on the database page is one of them
  await page.evaluate(() => {
    window.popIns = 0;
    document.addEventListener('transitionend', ({ target, propertyName, elapsedTime }) => {
      if (target.matches('.glide-select__menu') && propertyName === 'opacity' && elapsedTime > 0.15) window.popIns += 1;
    });
  });
  const switcher = page.getByRole('combobox', { name: 'Switch RepoKit module' });
  await switcher.click();
  await page.waitForFunction(() => window.popIns === 1);
  await page.getByRole('option', { name: /DB Schema/ }).click();
  await page.getByRole('button', { name: 'More schema options' }).click();
  await page.waitForFunction(() => window.popIns === 2);
  const schemaMenu = page.getByRole('menu', { name: 'More schema options' });
  assert.deepEqual(await schemaMenu.getByRole('menuitem').allInnerTexts(), ['Upload .sql', 'Copy Summary', 'Export Notes']);
  await schemaMenu.getByRole('menuitem', { name: 'Copy Summary' }).click();
  await schemaMenu.getByRole('menuitem', { name: 'Copied MD' }).waitFor();
  await page.keyboard.press('End');
  const [schemaNotes] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  assert.equal(schemaNotes.suggestedFilename(), 'repokit-schema-notes.json');
  await schemaMenu.waitFor({ state: 'detached' });

  // Outage Lab with its example shop: the switches, one screen in detail, the fix list, and the list view
  await switcher.click();
  await page.getByRole('option', { name: /Outage Lab/ }).click();
  const outage = page.getByRole('status').filter({ hasText: /^With / });
  await outage.filter({ hasText: 'With PostgreSQL off, 3 screens hide it and 2 tell the user.' }).waitFor();
  await page.getByRole('switch', { name: 'Resend' }).click();
  await outage.filter({ hasText: 'With PostgreSQL and Resend off, 3 screens hide it and 2 tell the user.' }).waitFor();
  const priority = page.locator('summary').filter({ hasText: 'Recovery priority' });
  assert.match(await priority.innerText(), /Turn on PostgreSQL first to restore 4 screens/);
  await priority.click();
  const options = page.getByRole('list', { name: 'Recovery options' }).getByRole('listitem');
  assert.equal(await options.count(), 2);
  assert.match(await options.first().innerText(), /Still affected · Checkout/);
  await page.getByRole('button', { name: 'Turn on PostgreSQL' }).click();
  await priority.waitFor({ state: 'detached' });
  await outage.filter({ hasText: 'With Resend off, 1 screen hides it.' }).waitFor();
  await page.getByRole('button', { name: /^Checkout Hides the failure/ }).click();
  await page.getByRole('heading', { name: 'The server hides the failure' }).waitFor();
  await page.getByRole('button', { name: 'Copy fix list' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /## Checkout\s+- \[ \] \*\*server\/routes\/orders\.js:\d+\*\*/);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.getByRole('button', { name: 'All parts and screens' }).click();
  const parts = page.getByRole('region', { name: 'What the app needs' });
  const screens = page.getByRole('region', { name: 'What the user sees' });
  const left = await parts.boundingBox(), right = await screens.boundingBox();
  assert.ok(left.y === right.y && left.x + left.width < right.x, 'the switches and screens sit side by side');
  await page.setViewportSize({ width: 390, height: 844 });
  const top = await parts.boundingBox(), bottom = await screens.boundingBox();
  assert.ok(top.y + top.height <= bottom.y && bottom.x + bottom.width <= 390, 'the screens fit below the switches on a phone');
  await page.getByRole('switch', { name: 'PostgreSQL' }).click();
  await priority.click();
  assert.ok(await priority.evaluate((el) => el.parentElement.scrollWidth <= el.parentElement.clientWidth));
  await page.getByRole('button', { name: 'Turn on PostgreSQL' }).click();
  await page.setViewportSize({ width: 1520, height: 920 });
  await page.getByRole('switch', { name: 'Resend' }).click();
  await page.getByRole('status').filter({ hasText: 'Everything is on.' }).waitFor();
  await page.getByRole('button', { name: 'Missing configuration' }).click();
  const config = page.getByRole('dialog', { name: 'Missing configuration' });
  await config.getByLabel('DATABASE_URL', { exact: true }).check();
  await config.getByText('GET /api/orders', { exact: true }).waitFor();
  assert.match(await config.getByRole('region', { name: 'Configuration screens' }).innerText(), /Reviews · Hides the failure/);
  await config.getByLabel('RESEND_API_KEY', { exact: true }).check();
  await config.getByLabel('Service for RESEND_API_KEY').selectOption({ label: 'Trace references only' });
  await config.getByText(/No service linked/).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await config.evaluate((el) => el.scrollWidth <= el.clientWidth));
  const [impactFile] = await Promise.all([page.waitForEvent('download'), config.getByRole('button', { name: 'Export impact' }).click()]);
  const missingReport = JSON.parse(await readFile(await impactFile.path(), 'utf8'));
  assert.deepEqual(missingReport.keys.map((item) => item.services), [['PostgreSQL'], []]);
  await config.getByRole('button', { name: 'Add failures to map' }).click();
  await outage.filter({ hasText: 'With PostgreSQL off, 3 screens hide it and 2 tell the user.' }).waitFor();
  await page.getByRole('button', { name: 'Turn everything on' }).click();
  await page.setViewportSize({ width: 1520, height: 920 });

  await page.getByRole('button', { name: 'Slow services', exact: true }).click();
  const slow = page.getByRole('dialog', { name: 'Slow services' });
  await slow.getByText(/24 service attempts · 8 screen timeouts/).waitFor();
  await slow.getByLabel('Service delay (ms)').fill('420');
  await slow.getByLabel('Fail every Nth').fill('2');
  await slow.getByText(/15 service attempts · 0 screen timeouts/).waitFor();
  await slow.locator('summary').nth(1).click();
  await slow.getByText('Attempt 2 · 670–1090 ms · Success').first().waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await slow.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1520, height: 920 });
  await slow.getByRole('button', { name: 'Review in Network Chaos' }).click();
  await page.getByRole('button', { name: 'Review slow service' }).click();
  const draft = page.getByRole('dialog', { name: 'Scenario builder' });
  assert.equal(await draft.getByLabel('Delay 2', { exact: true }).inputValue(), '1090');
  assert.equal(await draft.getByLabel('Request path').inputValue(), '/api/products');
  await draft.getByRole('button', { name: 'Close scenario builder' }).click();
  assert.equal(await page.getByRole('region', { name: 'Scenario progress' }).count(), 0);

  // Migration Rehearsal with its example workshop: the keys, a stop where a screen breaks, a change in the diagram, the fix list
  await switcher.click();
  await page.getByRole('option', { name: /Migration Rehearsal/ }).click();
  const film = page.getByRole('slider', { name: 'Place in the film' }), filmAt = async (text) => assert.equal(await film.getAttribute('aria-valuetext'), text);
  await page.getByText('After the last migration, 3 of 8 screens use names that are gone.').waitFor();
  await page.getByRole('button', { name: 'Speed 1' }).click();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight');
  await filmAt('Step 8 of 20. Creates mechanics with 2 columns');
  await page.getByRole('button', { name: 'Speed 2' }).blur();
  await page.keyboard.press('Space');
  await page.getByText('CustomerList stops working.').waitFor();
  await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
  await filmAt('Step 10 of 20. Renames name to full_name in customers');
  await page.getByRole('button', { name: 'Deployment compatibility' }).click();
  const deployment = page.getByRole('dialog', { name: 'Deployment compatibility' });
  await deployment.getByText(/Neither order fits/).waitFor();
  await deployment.getByRole('region', { name: 'Old app after' }).getByText('Missing column customers.name').waitFor();
  await deployment.getByLabel('Old app requirements').fill('customers.id');
  await deployment.getByText(/Migrate first/).waitFor();
  await deployment.getByRole('button', { name: 'Restore suggestions' }).click();
  await deployment.getByText(/Neither order fits/).waitFor();
  const [checks] = await Promise.all([page.waitForEvent('download'), deployment.getByRole('button', { name: 'Export checks' }).click()]);
  assert.equal(JSON.parse(await readFile(await checks.path(), 'utf8')).checks.length, 4);
  await deployment.getByRole('button', { name: 'Close compatibility' }).click();
  await page.getByRole('button', { name: 'Data checks' }).click();
  const dataCheck = page.getByRole('dialog', { name: 'Migration data checks' });
  await dataCheck.getByLabel('Check migration').selectOption('5');
  await dataCheck.getByLabel('Table samples', { exact: true }).fill('{"invoices":[{"amount_due":"sample-private"},{"amount_due":12}]}');
  await dataCheck.getByRole('button', { name: 'Check samples' }).click();
  await dataCheck.getByText('1 of 2 flagged · 0 unknown').waitFor();
  await dataCheck.getByText(/Preview affected rows/).click();
  await dataCheck.getByText(/Row 1 ·.*sample-private/).waitFor();
  const [validationSql] = await Promise.all([page.waitForEvent('download'), dataCheck.getByRole('button', { name: 'Export validation SQL' }).click()]);
  const sqlText = await readFile(await validationSql.path(), 'utf8');
  assert.match(sqlText, /pg_input_is_valid\("amount_due"/);
  assert.doesNotMatch(sqlText, /sample-private/);
  await dataCheck.getByRole('button', { name: 'Close data checks' }).click();
  await filmAt('Step 10 of 20. Renames name to full_name in customers');
  await page.getByRole('button', { name: /^CustomerList/ }).click();
  await page.getByRole('heading', { name: 'customers.name is now full_name' }).waitFor();
  await page.getByRole('article', { name: 'Table bikes' }).getByRole('button', { name: /^brand/ }).click();
  await page.getByRole('button', { name: 'Drop this column' }).click();
  await page.getByText('With your change, 5 of 8 screens use names that are gone.').waitFor();
  await page.getByRole('button', { name: 'Copy fix list' }).click();
  await page.getByRole('button', { name: 'Copied', exact: true }).waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /## bikes\.brand was dropped\s+Changed by the draft migration\.\s+- \[ \] `server\/routes\/workshop\.js:\d+`/);
  const rollback = page.getByRole('dialog', { name: 'Rollback simulation' });
  const reverse = rollback.getByRole('textbox', { name: 'Rollback SQL' });
  const simulate = rollback.getByRole('button', { name: 'Simulate rollback' });
  await page.getByRole('button', { name: 'Test rollback' }).click();
  assert.equal(await simulate.isDisabled(), true);
  await reverse.fill('ALTER TABLE bikes ADD COLUMN brand text;');
  await simulate.click();
  await rollback.getByText(/Dropping bikes\.brand/).waitFor();
  await rollback.getByRole('button', { name: 'Close rollback simulation' }).click();
  await page.getByText('With your change, 5 of 8 screens use names that are gone.').waitFor();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByText('Step 20 of 20', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Test rollback' }).click();
  await simulate.click();
  await rollback.getByText('Schema matches', { exact: true }).waitFor();
  await reverse.fill('ALTER TABLE jobs RENAME TO repairs;');
  assert.equal(await rollback.getByRole('status').count(), 0);
  await simulate.click();
  await rollback.getByText('Incomplete rollback').waitFor();
  await rollback.getByText('Missing table repair_parts').waitFor();
  await page.keyboard.press('Escape');
  await rollback.waitFor({ state: 'hidden' });

  // Growth Lab with its example shop: the keys of the slider, a drag over the curves, one route in detail, a fix, the fix list
  await switcher.click();
  await page.getByRole('option', { name: /Growth Lab/ }).click();
  const growth = page.getByRole('slider', { name: 'Rows in every table' }), growthSays = (text) => page.getByRole('status').filter({ hasText: text }).waitFor();
  await growthSays('With 1,000,000 rows in every table, 5 of 8 routes are heavy and 1 is getting heavy.');
  await growth.press('PageDown');
  await growthSays('With 100,000 rows in every table, 3 of 8 routes are heavy and 3 are getting heavy.');
  await growth.press('Home');
  await growthSays('With 100 rows in every table, every route is light.');
  const ordersLane = page.getByRole('button', { name: /^GET \/api\/orders / }), curves = await ordersLane.locator('svg').boundingBox();
  await page.mouse.move(curves.x + 5, curves.y + 20);
  await page.mouse.down();
  await page.mouse.move(curves.x + curves.width / 2, curves.y + 20, { steps: 4 });
  await page.mouse.up();
  await growthSays(/^With 10,000 rows/);
  assert.equal(await ordersLane.getAttribute('aria-pressed'), 'false', 'a drag does not open the route');
  await growth.press('End');
  await ordersLane.click();
  await page.getByRole('heading', { name: 'GET /api/orders' }).waitFor();
  await page.getByRole('img', { name: 'order_items: all 1,000,000 rows, 20 times' }).waitFor();
  await page.getByRole('switch', { name: 'Add an index on order_items (order_id)' }).click();
  await page.getByRole('img', { name: 'order_items: 10,000 of 1,000,000 rows' }).waitFor();
  await page.getByRole('button', { name: 'Traffic simulator' }).click();
  const traffic = page.getByRole('dialog', { name: 'Traffic simulator' });
  await traffic.getByLabel('Rate for every route').fill('0');
  await traffic.getByRole('button', { name: 'Set all rates' }).click();
  const orderRate = traffic.getByLabel('Requests per minute for GET /api/orders', { exact: true });
  await orderRate.fill('2');
  const exportTraffic = traffic.getByRole('button', { name: 'Export traffic JSON' });
  async function trafficReport() {
    const [report] = await Promise.all([page.waitForEvent('download'), exportTraffic.click()]);
    return JSON.parse(await readFile(await report.path(), 'utf8'));
  }
  const scenarioTwo = await trafficReport();
  assert.equal(scenarioTwo.requests, 2);
  assert.equal(scenarioTwo.tableRows, 1000000);
  assert.deepEqual([scenarioTwo.before, scenarioTwo.after, scenarioTwo.saved], [42000002, 2020002, 39980000]);
  await orderRate.fill('-5');
  assert.ok(await exportTraffic.isDisabled());
  await orderRate.fill('4');
  const scenarioFour = await trafficReport();
  assert.equal(scenarioFour.before, 2 * scenarioTwo.before);
  await traffic.locator('summary').click();
  const orderIndex = traffic.getByRole('checkbox', { name: 'Add an index on order_items (order_id)' });
  await orderIndex.uncheck();
  assert.equal((await trafficReport()).saved, 0);
  await orderIndex.check();
  await traffic.getByRole('button', { name: 'Close traffic simulator' }).click();
  await page.getByRole('button', { name: 'Data distribution' }).click();
  const distribution = page.getByRole('dialog', { name: 'Data distribution' });
  await distribution.getByLabel('Route and grouping field').selectOption({ label: 'GET /api/orders · orders.customer_id' });
  await distribution.getByLabel('Customers or groups').fill('101');
  await distribution.getByLabel('Seasonal multiplier').fill('0');
  await distribution.getByRole('alert').waitFor();
  assert.equal(await distribution.getByRole('button', { name: 'Export distribution' }).count(), 0);
  await distribution.getByLabel('Seasonal multiplier').fill('5');
  await distribution.getByText('700,000 rows', { exact: true }).waitFor();
  await distribution.getByText('3,000 rows', { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await distribution.evaluate((el) => el.scrollWidth <= el.clientWidth));
  const [skewFile] = await Promise.all([page.waitForEvent('download'), distribution.getByRole('button', { name: 'Export distribution' }).click()]);
  const skew = JSON.parse(await readFile(await skewFile.path(), 'utf8'));
  assert.equal(skew.seasonal.calls, 300);
  assert.equal(skew.seasonal.extraEntries, 50);
  assert.equal(skew.seasonal.cursor, 6000);
  assert.ok(skew.seasonal.offset > skew.seasonal.cursor);
  await distribution.getByLabel('Route and grouping field').selectOption({ label: 'GET /api/products/:id · reviews.product_id' });
  await distribution.getByText(/700,001 rows read for the largest group and 3,001 for a smaller group/).waitFor();
  await distribution.getByLabel('Largest group · % of calls').fill('0');
  await distribution.getByText('900,300', { exact: true }).waitFor();
  await distribution.getByRole('button', { name: 'Close distribution' }).click();
  await page.setViewportSize({ width: 1520, height: 920 });
  await page.getByRole('button', { name: 'Traffic simulator' }).click();
  assert.equal(await orderRate.inputValue(), '4');
  await traffic.getByRole('button', { name: 'Close traffic simulator' }).click();
  await page.getByRole('button', { name: 'Copy 1 fix' }).click();
  await page.getByRole('button', { name: 'Copied', exact: true }).waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /1\. \*\*Add an index on order_items \(order_id\)\*\* \(helps 1 route\)[^]+CREATE INDEX order_items_order_id_idx ON order_items \(order_id\);/);
  await page.getByRole('button', { name: 'How it counts' }).click();
  await page.getByRole('button', { name: 'orders', exact: true }).click();
  await growthSays(/^With 1 fix on and 1,000,000 rows/);

  await switcher.click();
  await page.getByRole('option', { name: /Repository Hub/ }).click();
  await page.getByRole('button', { name: 'Try Demo Project' }).click();

  // Verify grouped IDE sidebar with 9 modules
  const nav = page.getByRole('navigation', { name: 'Workspace workflow' });
  await nav.waitFor();
  assert.equal(await nav.getByRole('tab').count(), 9);
  assert.ok(await nav.getByText('Project', { exact: true }).isVisible());
  assert.ok(await nav.getByText('Explore', { exact: true }).isVisible());
  assert.ok(await nav.getByText('Context', { exact: true }).isVisible());
  assert.ok(await nav.getByText('Agents', { exact: true }).isVisible());

  // Test sidebar collapse & expand
  await page.getByRole('button', { name: 'Collapse sidebar navigation' }).click();
  await page.getByRole('button', { name: 'Expand sidebar navigation' }).click();

  // Needs Attention (default landing tab), then search with Ctrl+K
  await page.getByRole('heading', { name: 'Needs Attention' }).first().waitFor();
  assert.equal(await nav.getByRole('tab', { name: /Needs Attention/ }).getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search everything' }).fill('context packer');
  await page.keyboard.press('Enter');

  // 1. Context Packer
  await page.getByRole('heading', { name: 'Context Packer' }).waitFor();
  await page.getByRole('button', { name: 'Ignore', exact: true }).click();
  await page.getByRole('textbox', { name: 'Add ignore pattern' }).fill('sample-ignored-file.txt');
  await page.getByRole('textbox', { name: 'Add ignore pattern' }).press('Enter');
  await page.getByText('sample-ignored-file.txt', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('button', { name: 'Ignore', exact: true }).click();
  await page.getByRole('tabpanel').locator('summary', { hasText: 'Advanced Options' }).click();
  await page.getByText(/Exact tokens/).click();
  await page.getByText('cl100k_base', { exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Copy Bundle' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();

  // 2. Repository DNA (auto overview, folder graph, list switch)
  await nav.getByRole('tab', { name: 'Repository DNA' }).click();
  await page.getByRole('heading', { name: 'Repository DNA' }).waitFor();
  await page.getByText('React', { exact: true }).first().waitFor();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.getByLabel('Dependency list').waitFor();
  await page.getByRole('button', { name: 'Graph', exact: true }).click();

  // 3. Change Impact (click single file -> auto runs impact analysis)
  await nav.getByRole('tab', { name: 'Change Impact' }).click();
  await page.getByRole('heading', { name: 'Change Impact' }).waitFor();
  await page.getByRole('button', { name: /src\/utils\/storage\.js/ }).click();
  await page.getByRole('button', { name: 'Generate Fix Context' }).waitFor();
  assert.match(await page.getByRole('tabpanel').innerText(), /potential impact/i);
  await page.getByRole('button', { name: 'Test coverage', exact: true }).click();
  const coverage = page.getByRole('dialog', { name: 'Test coverage explorer' });
  await coverage.getByLabel('Git diff file').setInputFiles(envFile('patch.diff', '--- a/src/utils/storage.js\n+++ b/src/utils/storage.js\n@@ -1 +1,3 @@\n old\n+added-private\n+missed-line'));
  await coverage.getByLabel('Coverage report', { exact: true }).fill('SF:/work/src/utils/storage.js\nDA:2,3\nDA:3,0\nend_of_record');
  await coverage.getByRole('button', { name: 'Check changed lines' }).click();
  await coverage.getByText('50% of measured additions covered').waitFor();
  await coverage.getByRole('button', { name: '1 missed' }).click();
  const changedLines = coverage.getByRole('region', { name: 'Changed line coverage' });
  assert.match(await changedLines.innerText(), /missed-line/);
  assert.doesNotMatch(await changedLines.innerText(), /added-private/);
  const [lineReport] = await Promise.all([page.waitForEvent('download'), coverage.getByRole('button', { name: 'Export line report' }).click()]);
  assert.doesNotMatch(await readFile(await lineReport.path(), 'utf8'), /added-private|missed-line/);
  await coverage.getByRole('button', { name: 'Trace file impact' }).click();
  await coverage.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'API contracts', exact: true }).click();
  const contracts = page.getByRole('dialog', { name: 'API contracts' });
  const spec = (type) => JSON.stringify({ openapi: '3.1.0', paths: { '/orders': { get: { responses: {
    200: { content: { 'application/json': { schema: { type: 'object', properties: { total: { type, example: 'private-example' } } } } } },
  } } } } });
  await contracts.getByLabel('Before API file').setInputFiles(envFile('orders.json', spec('number')));
  await contracts.getByLabel('After API', { exact: true }).fill(spec('string'));
  await contracts.getByRole('button', { name: 'Compare APIs' }).click();
  await contracts.getByText('number → string').waitFor();
  await contracts.getByRole('region', { name: 'Project endpoints' }).waitFor();
  const [apiReport] = await Promise.all([page.waitForEvent('download'), contracts.getByRole('button', { name: 'Export API report' }).click()]);
  const apiText = await readFile(await apiReport.path(), 'utf8');
  assert.equal(JSON.parse(apiText).changes.length, 1);
  assert.doesNotMatch(apiText, /private-example/);
  await contracts.getByRole('button', { name: 'Close contracts' }).click();
  await page.getByRole('button', { name: 'Generate Fix Context' }).waitFor();

  // 4. AI Readiness (auto runs audit when opened)
  await nav.getByRole('tab', { name: 'AI Readiness' }).click();
  await page.getByRole('heading', { name: 'AI Readiness' }).waitFor();
  await page.getByText(/Top Improvements/).waitFor();
  await page.getByRole('button', { name: 'View Details' }).click();
  await page.getByText('Category Breakdown').waitFor();
  await page.getByRole('button', { name: 'Hide Details' }).click();

  // 5. Smart Context (single task -> Generate Context)
  await nav.getByRole('tab', { name: 'Smart Context' }).click();
  await page.getByRole('heading', { name: 'Smart Context' }).waitFor();
  await page.getByLabel('Development task').fill('storage tasks');
  await page.getByRole('button', { name: 'Generate Context' }).click();
  await page.getByRole('tabpanel').getByText(/src\/utils\/storage\.js/).first().waitFor();
  await page.getByRole('button', { name: 'Debug from Error' }).click();
  const debug = page.getByRole('dialog', { name: 'Debug from Error' });
  await debug.getByLabel('Paste a stack trace').fill('TypeError: private message\n    at loadTasks (http://localhost:3000/src/utils/storage.js?t=328:6:10)');
  await debug.getByRole('button', { name: 'Find source' }).click();
  await debug.getByText('1 of 1 frames matched').waitFor();
  await debug.locator('pre').getByText(/localStorage.getItem/).waitFor();
  await debug.getByRole('button', { name: 'Use as development task' }).click();
  const debugTask = await page.getByLabel('Development task').inputValue();
  assert.match(debugTask, /src\/utils\/storage\.js:6:10 near loadTasks/);
  assert.doesNotMatch(debugTask, /private message|localhost/);
  await page.getByRole('button', { name: 'Generate Context' }).click();
  await page.getByText(/Recommended Files \([1-9]/).waitFor();

  // 6. AGENTS.md Studio (auto draft + Rendered/Raw preview)
  await nav.getByRole('tab', { name: 'AGENTS.md Studio' }).click();
  await page.getByRole('heading', { name: 'AGENTS.md Studio' }).waitFor();
  await page.getByLabel('Rendered Markdown preview').waitFor();
  await page.getByRole('button', { name: 'Copy AGENTS.md' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();

  // 7. MCP Studio (template-first + import existing + inline validation)
  await nav.getByRole('tab', { name: 'MCP Studio' }).click();
  await page.getByRole('heading', { name: 'MCP Studio' }).waitFor();
  await page.getByRole('button', { name: 'Import Existing' }).click();
  await page.getByText(/warning\(s\)/).waitFor();
  await page.getByRole('button', { name: /Filesystem/ }).click();
  await page.getByRole('button', { name: /GitHub/ }).click();
  for (const label of ['Environment variable name', 'Environment variable value']) {
    const field = page.getByLabel(label).last();
    assert.match(await field.inputValue(), /GITHUB/);
    assert.ok(await field.evaluate((input) => input.clientWidth > 100 && input.scrollWidth <= input.clientWidth), `${label} is cut off`);
  }
  const serverCard = (name) => page.getByRole('article').filter({ has: page.getByRole('button', { name: `Remove server ${name}`, exact: true }) });
  await serverCard('local-files').getByRole('button', { name: './src' }).waitFor();
  assert.equal(await serverCard('github').getByText('Add folder:').count(), 0, 'GitHub does not take folders');
  await page.getByRole('button', { name: 'Copy JSON' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();

  // 8. Agent Handoff (auto HANDOFF.md, no .env leak, Next Agent Task, ZIP + MD export)
  await nav.getByRole('tab', { name: 'Agent Handoff' }).click();
  await page.getByRole('heading', { name: 'Agent Handoff Studio' }).waitFor();
  await page.getByText(/Draft ready/).waitFor();
  const handoffPreview = page.getByRole('tabpanel').getByLabel('Rendered Markdown preview');
  await handoffPreview.waitFor();
  const initialMd = await handoffPreview.innerText();
  assert.match(initialMd, /Project Handoff/);
  assert.match(initialMd, /task-tracker/);
  assert.doesNotMatch(initialMd, /sk-test-fake/);

  await page.locator('summary', { hasText: 'Next Agent Task' }).click();
  await page.getByRole('combobox', { name: 'Destination agent' }).click();
  await page.getByRole('option', { name: 'Cursor', exact: true }).click();
  await page.getByLabel(/Next task/).fill('Improve mobile layout and add tests for storage');
  await page.getByRole('button', { name: 'Copy HANDOFF.md' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();

  // Advanced Options + report import + ZIP export/re-import
  await page.getByRole('tabpanel').locator('summary', { hasText: 'Advanced Options' }).click();
  await page.locator('summary', { hasText: /Detailed task tracking/ }).click();
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.getByLabel('Task title').fill('Review the next change');
  await page.getByRole('button', { name: 'More Options' }).click();
  await page.getByRole('menuitem', { name: 'Import agent report' }).click();
  await page.getByLabel('Paste report or JSON').fill('# Tests\n- Tests passed\n# Pending tasks\n- Update docs');
  await page.getByRole('button', { name: 'Preview import' }).click();
  await page.getByRole('button', { name: 'Add extracted items' }).click();
  await page.getByRole('button', { name: 'More Options' }).click();
  const zipPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export ZIP package' }).click();
  const zipDownload = await zipPromise;
  const zip = await JSZip.loadAsync(await readFile(await zipDownload.path()));
  const json = await zip.file('repokit-handoff/handoff.json').async('string');
  assert.equal(JSON.parse(json).tasks.length, 2);

  // Direct HANDOFF.md download
  const mdPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download HANDOFF.md' }).click();
  assert.equal((await mdPromise).suggestedFilename(), 'HANDOFF.md');

  // Theme toggle check (dark -> light -> dark)
  const themeBtn = page.getByRole('button', { name: /Switch to (dark|light) theme/ });
  await themeBtn.click();
  await themeBtn.click();

  // Keyboard navigation inside vertical sidebar
  await nav.getByRole('tab', { name: 'Repository DNA' }).focus();
  await page.keyboard.press('End');
  assert.equal(await nav.getByRole('tab', { name: 'Agent Handoff' }).getAttribute('aria-selected'), 'true');

  // Narrow-screen drawer & Editor/Preview switch
  await page.setViewportSize({ width: 760, height: 900 });
  const viewSwitch = page.getByRole('tabpanel').getByRole('group', { name: 'Workspace view' });
  await viewSwitch.getByRole('button', { name: 'Preview' }).click();
  await handoffPreview.waitFor({ state: 'visible' });
  await viewSwitch.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Toggle module navigation' }).click();
  await nav.getByRole('tab', { name: 'Context Packer' }).click();
  await page.getByRole('group', { name: 'Packer pane' }).getByRole('button', { name: 'Preview' }).click();

  // Drop a real folder on the page, as from the file manager. RepoKit asks, then opens it in place of the demo.
  await page.setViewportSize({ width: 1520, height: 920 });
  const temp = await mkdtemp(join(tmpdir(), 'repokit-'));
  try {
    const folder = join(temp, 'dropped-app');
    await mkdir(join(folder, 'node_modules'), { recursive: true });
    await writeFile(join(folder, 'index.js'), 'export default 1;\n');
    await writeFile(join(folder, 'node_modules', 'skipped.js'), 'export default 2;\n');
    const cdp = await context.newCDPSession(page);
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await cdp.send('Input.dispatchDragEvent', { type, x: 700, y: 500, data: { items: [], files: [folder], dragOperationsMask: 1 } });
    }
    const question = page.getByRole('dialog', { name: 'Open “dropped-app”?' });
    await question.getByText(/Nothing is uploaded\./).waitFor();
    await question.getByRole('button', { name: 'Open', exact: true }).click();
    await page.getByRole('contentinfo').getByText('dropped-app').waitFor();
    await page.getByRole('contentinfo').getByText(/^1 eligible file/).waitFor();
  } finally {
    await rm(temp, { recursive: true, force: true });
  }

  // Someone is signed in and the database fails: RepoKit says so, and nothing they typed is lost. The answers are made up here.
  const account = await browser.newContext({ viewport: { width: 1520, height: 920 }, reducedMotion: 'reduce' }), sentNotes = [], evaluations = [];
  const liveSchema = { tables: [{ id: 'public.acme_clients', schema: 'public', name: 'acme_clients', columns: [{ name: 'email', type: 'text' }] }], relations: [] };
  let isDown = true;
  const samples = [];
  let finishTrial;
  const pendingTrial = new Promise((resolve) => { finishTrial = resolve; });
  await account.route(({ pathname }) => pathname.startsWith('/api/'), async (route) => {
    const request = route.request(), { pathname } = new URL(request.url());
    if (isDown && !request.url().endsWith('/api/health')) return route.fulfill({ status: 500, json: { error: 'Something went wrong on the server. Try again.' } });
    if (request.method() === 'PUT') sentNotes.push([pathname, request.postDataJSON().note]);
    if (request.method() === 'POST' && pathname.endsWith('/prompts')) {
      const body = request.postDataJSON();
      return route.fulfill({ json: { prompt: { ...body, id: body.slug === 'v1' ? 'older' : 'selected' } } });
    }
    if (pathname.endsWith('/evals/sample')) {
      const body = request.postDataJSON();
      samples.push(body);
      if (samples.length === 5) await pendingTrial;
      const text = body.promptId === 'older' ? 'invalid json' : JSON.stringify({ category: 'billing', priority: 'high', summary: 'Fresh response ' + samples.length });
      return route.fulfill({ json: { sample: { text, costMicros: 15, latencyMs: 52 } } });
    }
    if (pathname.endsWith('/evals/run')) {
      const body = request.postDataJSON();
      evaluations.push(body);
      return route.fulfill({ json: { run: { passRate: 100, totalTokens: 42, estimatedCostUsd: '0.00001',
        results: body.cases.map(({ id }) => ({ caseId: id, actual: '{"category":"billing","priority":"high","summary":"Second monthly invoice"}', pass: true, inputTokens: 22, outputTokens: 20, latencyMs: 83 })) } } });
    }
    return route.fulfill({ json: { ok: true, user: { id: 'u1', name: 'Ada', email: 'ada@example.com' }, projects: [{ id: 'p1', name: 'Acme', role: 'owner' }, { id: 'p2', name: 'Side shop', role: 'owner' }],
      connections: [{ id: `c-${pathname.split('/')[3]}`, name: 'primary' }], schema: liveSchema, notes: [], prompts: [{ id: 't1' }], runs: [], keys: [], tokens: [] } });
  });
  const signedIn = await account.newPage();
  signedIn.setDefaultTimeout(15000);
  signedIn.on('pageerror', (error) => errors.push(error.message));
  const alertAbout = (text) => signedIn.getByRole('alert').filter({ hasText: text });
  const openSuite = async (name) => {
    await signedIn.getByRole('combobox', { name: 'Switch RepoKit module' }).click();
    await signedIn.getByRole('option', { name }).click();
  };
  await signedIn.goto(url);
  await signedIn.getByRole('button', { name: 'Get Started' }).click();
  await signedIn.getByRole('button', { name: /Team \.env/ }).click();
  const serverButton = signedIn.getByRole('button', { name: /^Server connection status/ });
  await serverButton.getByText('Server problem').waitFor();
  await serverButton.click();
  await alertAbout('Something went wrong on the server.').waitFor();
  assert.equal(await signedIn.getByLabel('Password').count(), 0, 'nobody is asked to sign in again');
  isDown = false;
  await signedIn.getByRole('button', { name: 'Retry server connection' }).click();
  await signedIn.getByText('ada@example.com').waitFor();
  isDown = true;
  await signedIn.getByRole('button', { name: 'Sign out' }).click();
  await signedIn.getByText(/^You are still signed in\./).waitFor();
  await signedIn.getByText('ada@example.com').waitFor();
  await serverButton.click();

  await openSuite(/Prompt Manager/);
  await alertAbout('Your saved prompts and past runs could not be loaded.').waitFor();
  isDown = false;
  await signedIn.getByRole('button', { name: 'Try again' }).click();
  await signedIn.getByText(/1 saved · 0 runs/).waitFor();
  assert.equal(await alertAbout('saved prompts').count(), 0);
  const runEval = signedIn.getByRole('button', { name: 'Run Live Eval' });
  const matrix = signedIn.getByRole('region', { name: 'Test cases' });
  await matrix.getByRole('button', { name: 'Field evaluation' }).click();
  const fields = signedIn.getByRole('dialog', { name: 'Field evaluation' });
  const baselineFields = fields.getByRole('region', { name: 'v1 gpt-6-luna' });
  await baselineFields.getByText('41.7%').waitFor();
  await baselineFields.locator('summary').click();
  await baselineFields.getByText('category · Invalid JSON').waitFor();
  await fields.getByLabel('Weight 1', { exact: true }).fill('1');
  await baselineFields.getByText('50%', { exact: true }).waitFor();
  await fields.getByLabel('Field rule 2').selectOption('number');
  await fields.getByLabel('Tolerance 2').fill('-1');
  await fields.getByRole('alert').filter({ hasText: /non-negative tolerance/ }).waitFor();
  await fields.getByLabel('Field rule 2').selectOption('ignore');
  await signedIn.setViewportSize({ width: 390, height: 844 });
  assert.ok(await fields.evaluate((el) => el.scrollWidth <= el.clientWidth));
  const [scoreFile] = await Promise.all([signedIn.waitForEvent('download'), fields.getByRole('button', { name: 'Export scores' }).click()]);
  const scores = await readFile(await scoreFile.path(), 'utf8');
  assert.equal(JSON.parse(scores).comparisons.length, 6);
  assert.doesNotMatch(scores, /invoice|billing|triage assistant/);
  await fields.getByRole('button', { name: 'Close field evaluation' }).click();
  await signedIn.setViewportSize({ width: 1520, height: 920 });
  await runEval.click();
  await signedIn.getByText(/Save this exact prompt/).waitFor();
  assert.equal(evaluations.length, 0);
  await matrix.getByRole('button', { name: 'Remove examples' }).click();
  await matrix.getByRole('button', { name: 'Add case' }).click();
  await signedIn.getByRole('button', { name: 'Save Version' }).click();
  await signedIn.getByText(/Saved .* to PostgreSQL/).waitFor();
  await runEval.click();
  await signedIn.getByText(/Live eval not started.*ticket/).waitFor();
  assert.equal(evaluations.length, 0);
  await matrix.getByLabel('Variable ticket').fill('Test invoice duplicate');
  await matrix.getByLabel('Expected answer', { exact: true }).fill('billing');
  await matrix.getByLabel('Recorded answer', { exact: true }).fill('local-pasted-response');
  await matrix.getByRole('button', { name: 'Done' }).click();
  await matrix.getByText('Fail', { exact: true }).waitFor();
  await runEval.click();
  await matrix.getByText(/Live · 42 tokens/).waitFor();
  assert.equal(evaluations[0].promptId, 'selected');
  assert.deepEqual(evaluations[0].cases, [{ id: 'case-1', variables: { ticket: 'Test invoice duplicate' }, expected: 'billing' }]);
  await signedIn.getByRole('combobox', { name: 'Prompt version' }).click();
  await signedIn.getByRole('option', { name: /Baseline/ }).click();
  await matrix.getByRole('button', { name: 'Edit case' }).click();
  await matrix.getByLabel('Recorded answer', { exact: true }).fill('invalid json');
  await matrix.getByText(/Regressed/).waitFor();
  await signedIn.getByRole('button', { name: 'Save Version' }).click();
  await signedIn.getByText(/Saved "v1/).waitFor();
  await signedIn.getByRole('combobox', { name: 'Prompt version' }).click();
  await signedIn.getByRole('option', { name: /Strict JSON Schema/ }).click();
  await signedIn.getByRole('button', { name: 'Test reliability' }).click();
  const trials = signedIn.getByRole('dialog', { name: 'Prompt reliability' });
  await trials.getByLabel('Trials per version').selectOption('2');
  for (const id of ['v2', 'v1']) await trials.getByLabel(id + ' · Trial 2').fill(await trials.getByLabel(id + ' · Trial 1').inputValue());
  await trials.getByRole('button', { name: 'Check answers' }).click();
  await trials.getByText('Pass rate +100 pp · Agreement 0 pp', { exact: false }).waitFor();
  assert.equal(samples.length, 0);
  await trials.getByLabel('Source').selectOption('live');
  const startTrials = trials.getByRole('button', { name: 'Run live trials' });
  await trials.getByLabel('Spending limit').fill('0.0001');
  await trials.getByText(/exceeds the spending limit/).waitFor();
  assert.ok(await startTrials.isDisabled());
  await trials.getByLabel('Spending limit').fill('0.10');
  await startTrials.click();
  await trials.getByText(/Pass rate \+100 pp · Agreement -50 pp/).waitFor();
  assert.deepEqual(samples.map((s) => s.promptId), ['selected', 'older', 'selected', 'older']);
  assert.ok(samples.every((s) => s.budgetMicros > 0 && !('expected' in s)));
  await signedIn.setViewportSize({ width: 390, height: 844 });
  assert.ok(await trials.evaluate((el) => el.scrollWidth <= el.clientWidth));
  const [metrics] = await Promise.all([signedIn.waitForEvent('download'), trials.getByRole('button', { name: 'Export metrics' }).click()]);
  const exported = await readFile(await metrics.path(), 'utf8');
  assert.deepEqual(JSON.parse(exported).stats.map(({ agreement }) => agreement), [50, 100]);
  assert.doesNotMatch(exported, /Fresh response|invalid json|Test invoice duplicate|Classify this ticket/);
  assert.equal(JSON.parse(exported).costMicros, 60);
  await startTrials.click();
  await trials.getByRole('button', { name: 'Stop after this trial' }).click();
  finishTrial();
  await trials.getByText('Partial results').waitFor();
  assert.equal(samples.length, 5);
  await trials.getByRole('button', { name: 'Close reliability' }).click();
  await signedIn.setViewportSize({ width: 1520, height: 920 });
  await matrix.getByText(/Live · 42 tokens/).waitFor();
  await signedIn.getByRole('textbox', { name: 'System Prompt', exact: true }).fill('Different system instruction');
  await runEval.click();
  await signedIn.getByText(/Save this exact prompt/).waitFor();
  assert.equal(evaluations.length, 1);
  assert.doesNotMatch(await signedIn.evaluate(() => JSON.stringify([localStorage, sessionStorage])), /Test invoice duplicate|local-pasted-response/);

  await openSuite(/DB Schema/);
  await signedIn.getByRole('combobox', { name: 'Saved PostgreSQL connection' }).waitFor();
  await signedIn.getByRole('tab', { name: 'Notes' }).click();
  isDown = true;
  await signedIn.getByLabel('Team note for key_name').fill('Upper case only');
  await signedIn.getByRole('tab', { name: 'SQL Editor' }).click();
  await alertAbout('This note is not saved: env_secrets.key_name.').waitFor();
  isDown = false;
  await signedIn.getByRole('button', { name: 'Save again' }).click();
  await alertAbout('not saved').waitFor({ state: 'detached' });

  // A connection and its live tables belong to one project, so a note never goes to the project that was open before.
  const table = (id) => signedIn.locator(`.react-flow__node[data-id="${id}"]`);
  await signedIn.getByRole('button', { name: 'Introspect' }).click();
  await table('public.acme_clients').waitFor();
  await signedIn.getByRole('button', { name: 'Compare schemas' }).click();
  await signedIn.getByRole('button', { name: 'Pin schema' }).click();
  await signedIn.getByRole('button', { name: 'MongoDB', exact: true }).click();
  await signedIn.getByRole('button', { name: 'Import JSON' }).waitFor();
  await table('public.acme_clients').waitFor({ state: 'hidden' });
  await signedIn.getByRole('button', { name: 'PostgreSQL', exact: true }).click();
  await table('public.acme_clients').waitFor();
  await signedIn.getByText('PostgreSQL · Live Database').waitFor();
  await signedIn.getByRole('combobox', { name: 'Saved PostgreSQL connection' }).getByText(/primary/).waitFor();
  await serverButton.click();
  await signedIn.getByRole('combobox', { name: 'Active SaaS project' }).click();
  await signedIn.getByRole('option', { name: /Side shop/ }).click();
  await serverButton.click();
  await signedIn.getByText('Live DB (Side shop):').waitFor();
  await signedIn.getByRole('combobox', { name: 'Saved PostgreSQL connection' }).waitFor();
  await table('public.env_secrets').click();
  assert.equal(await table('public.acme_clients').count(), 0, 'live tables stay in their project');
  await signedIn.getByRole('button', { name: 'Compare schemas' }).click();
  await signedIn.getByRole('button', { name: 'Pin schema' }).waitFor();
  assert.equal(await signedIn.getByRole('button', { name: 'Export differences' }).count(), 0);
  await signedIn.getByRole('button', { name: 'Close comparison' }).click();
  await signedIn.getByRole('tab', { name: 'Notes' }).click();
  await signedIn.getByLabel('Team note for key_name').fill('Only for this shop');
  const saved = signedIn.waitForResponse((response) => response.request().method() === 'PUT');
  await signedIn.getByRole('tab', { name: 'SQL Editor' }).click();
  await saved;
  assert.deepEqual(sentNotes, [['/api/projects/p1/db/connections/c-p1/notes', 'Upper case only'], ['/api/projects/p2/db/connections/c-p2/notes', 'Only for this shop']]);
  await account.close();

  assert.deepEqual(errors, []);
  console.log('Browser workflow passed: all 9 simplified modules, animated dropdowns, search, grouped sidebar, auto-analysis, dark/light themes, keyboard nav, clipboard, downloads, ZIP export, narrow viewport, a dropped folder, and a failing database.');
} finally {
  await browser.close();
}
