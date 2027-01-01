import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const url = process.env.REPOKIT_URL || 'http://localhost:5173';
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
page.setDefaultTimeout(15000);
const errors = [], requests = [];
page.on('pageerror', (err) => errors.push(err.message));
page.on('request', (request) => { if (request.postData()?.includes('sample-private')) requests.push(request.url()); });

const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const click = (name) => button(name).click();
const label = (name) => page.getByLabel(name, { exact: true });
const tab = (name) => page.getByRole('tab', { name, exact: true }).click();
const status = (text) => page.locator('.mg-view [role="status"]').filter({ hasText: text }).waitFor();
const edit = async (name, value) => {
  const editor = label(name);
  await editor.click();
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText(value);
};
async function download(name) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(name)]);
  return readFile(await file.path(), 'utf8');
}

try {
  await page.goto(url + '/#/schema');
  const sql = 'SELECT 42 AS retained;';
  await edit('Read-only PostgreSQL query editor', sql);
  await tab('Schema DDL');
  await edit('PostgreSQL DDL source', 'CREATE TABLE addresses (street text);');
  const addresses = page.locator('.react-flow__node[data-id="public.addresses"]');
  await addresses.waitFor();
  await click('Compare schemas');
  const comparison = page.getByRole('dialog', { name: 'Compare schemas' });
  await comparison.getByLabel('Snapshot name').fill('Staging');
  await click('Pin schema');
  await edit('PostgreSQL DDL source', 'CREATE TABLE addresses (street text, city text); CREATE INDEX by_city ON addresses(city);');
  await click('Compare schemas');
  await comparison.getByText('public.addresses.city', { exact: true }).waitFor();
  const diff = JSON.parse(await download('Export differences'));
  assert.equal(diff.baseline, 'Staging');
  assert.deepEqual(diff.differences.map((row) => row.kind), ['Column', 'Index']);
  await comparison.getByText(/Migration SQL/).click();
  await click('Open in Migration Rehearsal');
  await page.locator('.rk-script-draft .cm-content:visible').filter({ hasText: /ADD COLUMN city text/ }).waitFor();
  await click('Back to DB Schema');
  await addresses.waitFor();

  await click('MongoDB');
  await page.getByRole('heading', { name: 'customers' }).waitFor();
  await addresses.waitFor({ state: 'hidden' });
  await click('Toggle profile');
  assert.equal(await button('Inspect profile.city').count(), 0);
  await click('Toggle profile');
  await click('Inspect profile.city');
  await click('Query field');
  await click('Run query');
  await status('1 result');
  assert.match(await page.getByRole('region', { name: 'Query results' }).innerText(), /Seattle/);
  await click('Pin results');

  await edit('MongoDB filter', '{"active": true}');
  await label('Sort').fill('{"_id": -1}');
  await label('Projection').fill('{"_id":0,"name":1}');
  await label('Limit').fill('2');
  await label('MongoDB filter').press('ControlOrMeta+Enter');
  await status('2 results');
  await button('2 added').waitFor();
  await button('1 removed').waitFor();
  await click('Unpin');
  assert.deepEqual(JSON.parse(await download('Download results')), [{ name: 'Elena Ruiz' }, { name: 'Ben Okoro' }]);
  await click('Aggregate');
  await edit('Aggregation pipeline', '[{"$group":{"_id":"$plan","n":{"$sum":1}}}]');
  await click('Run query');
  await status('3 results');
  await edit('Aggregation pipeline', '[{"$out":"banned"}]');
  await click('Run query');
  await page.getByRole('alert').filter({ hasText: '$out' }).waitFor();
  await click('Find');
  await click('Find all');
  await edit('MongoDB filter', '{"name":{"$exists":true}}');

  await click('Migration');
  await click('Preview migration');
  await click('Conflicts 1');
  await page.getByText('The destination already exists.').waitFor();
  const data = JSON.parse(await download('Download JSON'));
  assert.equal(data[0].profile.fullName, 'Maya Chen');
  assert.equal(data[0].name, undefined);
  assert.equal(data[2].name, 'Olivia Martin');
  assert.match(await download('Export mongosh script'), /applyChanges = false/);
  await click('Query preview');
  await click('Run query');
  await status('1 result');
  await click('Pin results');
  await click('Original');
  await click('Run query');
  await status('5 results');
  await button('4 added').waitFor();
  await page.getByText('Pinned · Preview', { exact: true }).waitFor();
  await click('Unpin');

  await click('Migration');
  await page.getByRole('combobox', { name: 'Migration operation' }).click();
  await page.getByRole('option', { name: 'Convert type' }).click();
  await label('Source field').fill('orders');
  await click('Preview migration');
  await button('Changed 2').waitFor();
  await click('Conflicts 1');
  await page.getByText('Cannot convert this value to number.').waitFor();
  await click('PostgreSQL');
  await addresses.waitFor();
  await tab('SQL Editor');
  assert.equal(await label('Read-only PostgreSQL query editor').innerText(), sql);
  await click('MongoDB');
  await page.getByText('Cannot convert this value to number.').waitFor();

  await click(/^orders 4/);
  await button(/customerId.*customers/).waitFor();
  await click('Import JSON');
  const fileInput = label('JSON sample file');
  await fileInput.setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer: Buffer.alloc(512001) });
  await page.getByRole('alert').filter({ hasText: '500 KB' }).waitFor();
  await label('Paste JSON').fill('[null]');
  await click('Load sample');
  await page.getByRole('alert').filter({ hasText: 'JSON object' }).waitFor();
  await fileInput.setInputFiles({ name: 'people.jsonl', mimeType: 'text/plain', buffer: Buffer.from('{"_id":1,"email":"sample-private"}\n{"_id":2}') });
  await click('Load sample');
  await page.getByRole('heading', { name: 'people' }).waitFor();
  await click('Needs review 1');
  await button('Inspect email').waitFor();
  assert.equal(await button('Inspect _id').count(), 0);
  await click('Compare schemas');
  await click('Pin schema');
  await click('Import JSON');
  await click('Multiple collections');
  await label('Paste JSON').fill('{"users":[{"_id":1}],"posts":[{"userId":2}]}');
  await click('Load sample');
  await click(/^posts 1/);
  await button(/userId.*users.*1 unmatched/).waitFor();
  await click('Compare schemas');
  await comparison.getByText(/1\/2/).first().waitFor();
  const report = await download('Export differences');
  assert.doesNotMatch(report, /sample-private/);
  assert.ok(JSON.parse(report).differences.some((item) => item.path === 'email' && item.status === 'Missing'));
  await click('Clear pinned schema');
  await click('Close comparison');
  await page.setViewportSize({ width: 390, height: 810 });
  for (const view of ['Schema', 'Query', 'Migration']) {
    await click(view);
    assert.ok(await page.locator('.rk-mongo').evaluate((el) => el.scrollWidth <= el.clientWidth), view + ' fits on a phone');
  }
  await click('Use example');
  await page.getByRole('heading', { name: 'customers' }).waitFor();
  assert.deepEqual(requests, []);
  assert.equal(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes('sample-private')), false);
  assert.deepEqual(errors, []);
  console.log('DB Schema passed: PostgreSQL drafts, MongoDB schema, queries, previews, exports, local imports and narrow layout.');
} finally {
  await browser.close();
}
