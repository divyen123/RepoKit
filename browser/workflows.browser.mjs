import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
const url = process.env.REPOKIT_URL || 'http://localhost:5173';
page.setDefaultTimeout(15000);
const errors = [], outside = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('request', (request) => {
  if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(url).origin) outside.push(request.url());
});
const role = (type, name) => page.getByRole(type, { name, exact: typeof name === 'string' });
const click = (name) => role('button', name).click();
const go = (id) => page.evaluate((suite) => { location.hash = `#/${suite}`; }, id);

try {
  await page.goto(`${url}/#/outage`);
  await click('List');
  await click(/^Reviews/);
  await click('Test in Network Chaos');
  const only = page.getByPlaceholder('/api/rooms');
  assert.equal(await only.inputValue(), '');
  await click('Apply 500 once');
  assert.equal(await only.inputValue(), '/api/reviews/');
  assert.ok(await role('radio', '500 once').isChecked());
  assert.doesNotMatch(page.url(), /reviews/);

  await go('schema');
  await click('MongoDB');
  await go('growth');
  await click(/^GET \/api\/orders /);
  await role('button', 'Inspect orders in DB Schema').first().click();
  const snapshot = role('region', 'Growth Lab schema');
  await snapshot.getByRole('heading', { name: 'orders', exact: true }).waitFor();
  assert.match(await snapshot.innerText(), /customer_id → customers/);
  await click('Back to Growth Lab');
  await role('heading', 'GET /api/orders').waitFor();
  await role('button', 'Inspect orders in DB Schema').first().click();
  await click('My DB Schema');
  assert.equal(await role('button', 'MongoDB').getAttribute('aria-pressed'), 'true');
  await click('PostgreSQL');

  // A rename is separate from the regular rehearsal and the PostgreSQL editor.
  await go('rehearsal');
  await role('region', 'Film controls').getByRole('button', { name: 'Try a change' }).click();
  const sql = page.locator('.rk-script-draft .cm-content:visible');
  await sql.fill('CREATE TABLE keep_me(id int);');
  await go('schema');
  await role('tab', 'Notes').click();
  await page.locator('aside').getByRole('button', { name: 'Rehearse renaming env_secrets.updated_at' }).click();
  await role('button', 'Back to DB Schema').waitFor();
  assert.match(await sql.innerText(), /ALTER TABLE env_secrets RENAME COLUMN updated_at TO updated_at_new/);
  await click('Test rollback');
  await click('Simulate rollback');
  await page.getByText('Schema matches', { exact: true }).waitFor();
  await click('Close rollback simulation');
  await click('My migrations');
  assert.match(await sql.innerText(), /keep_me/);

  await go('overflow-scanner');
  // Repeat with newly mounted preview frames and their rendering observers.
  for (let visit = 0; visit < 2; visit++) {
    await page.locator('.rk-check-group li > button:visible').first().click();
    await click('Explain in Layout Debugger');
    await page.locator('.rk-why-name:visible').waitFor();
    assert.equal(await role('button', 'Phone').getAttribute('aria-pressed'), 'true');
    assert.match(await role('complementary', 'Reasons').innerText(), /Overflow Scanner found this at 390px/);
    await click('Check all four screens');
    await page.locator('.rk-check-group li > button:visible').first().waitFor();
    assert.equal(await page.locator('.rk-scan-screen:visible').count(), 4);
  }

  await go('page-builder');
  await click('Start page');
  await click('Review in UI Check');
  await role('button', 'Back to Page Builder').waitFor();
  await page.locator('.rk-check .rk-desk-sheet > iframe:visible').contentFrame().locator('main h2').first().waitFor();
  await click('Back to Page Builder');
  await role('button', 'Review in UI Check').waitFor();

  await go('hub');
  await click('Try Demo Project');
  await role('tab', 'Change Impact').click();
  await click(/src\/utils\/storage\.js/);
  await click('Plan Handoff');
  await page.locator('summary').filter({ hasText: 'Change and verification' }).click();
  await page.getByText(/Complete the .*storage\.js/).first().waitFor();
  await Promise.all([page.waitForEvent('download'), click('Save Starting Point')]);
  const doc = page.getByRole('tabpanel').getByLabel('Rendered Markdown preview');
  await doc.getByText('Report the checks you ran and any remaining risks.').waitFor();
  assert.match(await doc.innerText(), /storage\.js/);

  await go('bug-reporter');
  const price = page.locator('.rk-app iframe:visible').contentFrame().locator('.price');
  await price.waitFor();
  await click('Point at a bug');
  await role('button', 'Click it in the app').waitFor();
  // The helper overlay receives the drag while the picker is active.
  const box = await price.boundingBox();
  await page.mouse.move(box.x - 12, box.y - 12);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 14, box.y + box.height + 12, { steps: 4 });
  await page.mouse.up();
  await click('Find files in Smart Context');
  const task = page.getByLabel('Development task');
  await task.waitFor();
  await page.waitForFunction((field) => field.value.includes('UI bug'), await task.elementHandle());
  assert.match(await task.inputValue(), /PriceSum|price/i);
  assert.doesNotMatch(await task.inputValue(), /<div|https?:|token=|data:image/);
  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);
  console.log('Workflows passed: eight contextual links, preserved drafts, local previews and handoff instructions.');
} finally {
  await browser.close();
}
