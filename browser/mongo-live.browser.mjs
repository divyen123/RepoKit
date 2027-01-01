import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const url = process.env.REPOKIT_URL || 'http://localhost:5173';
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [], reads = [], sent = [];
page.on('pageerror', (error) => errors.push(error.message));
const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const click = (name) => button(name).click();
const field = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
const edit = async (name, value) => {
  const editor = field(name);
  await editor.click();
  await editor.press('ControlOrMeta+a');
  await page.keyboard.insertText(value);
};
const project = async (name) => {
  const status = button(/^Server connection status/);
  await status.click();
  await page.getByRole('combobox', { name: 'Active SaaS project' }).click();
  await page.getByRole('option', { name }).click();
  await status.click();
};

const connection = { id: 'one', name: 'Analytics' };
const uri = 'mongodb://reader:fake-password@mongo.example.test/shop';
const catalog = { collections: ['clients', 'sales'], truncated: false };
let saved = [], fail = false;
await context.route(({ pathname }) => pathname.startsWith('/api/'), (route) => {
  const req = route.request(), { pathname } = new URL(req.url());
  sent.push([pathname, req.postData()]);
  const send = (json, status = 200) => route.fulfill({ json, status });
  if (pathname.endsWith('/db/connections')) return send({ connections: [{ id: 'pg', name: 'Warehouse' }, { id: 'pg2', name: 'Testing' }] });
  if (pathname.endsWith('/db/connections/pg/query')) {
    const rows = req.postDataJSON().sql.includes('after_query') ? [{ id: 7, total: 42 }, { id: 8, total: 1 }] : [{ id: 7, total: 21 }];
    return send({ rows, columns: ['id', 'total'], rowCount: rows.length, durationMs: 1 });
  }
  if (!pathname.includes('/mongo/')) return send({
    ok: true, user: { id: 'u1', name: 'Sam', email: 'sam@example.test' },
    projects: [{ id: 'shop', name: 'Shop', role: 'owner' }, { id: 'other', name: 'Other', role: 'viewer' }],
    connections: [], notes: [],
  });
  if (req.method() === 'GET') return send({ connections: saved });
  if (req.method() === 'DELETE') {
    saved = [];
    return send({ ok: true });
  }
  if (pathname.endsWith('/connections')) {
    saved = [connection];
    return send({ connection, ...catalog }, 201);
  }
  if (pathname.endsWith('/collections')) return send(catalog);
  reads.push([pathname, req.postDataJSON()]);
  if (fail) return send({ error: 'MongoDB refused access.' }, 403);
  if (pathname.endsWith('/sample')) return send({ rows: [{ _id: 1, name: 'remote-sample' }], truncated: true });
  if (pathname.endsWith('/query')) return send({ rows: [{ _id: 2, name: 'live-result' }], truncated: true });
  return send({ error: 'Unexpected request.' }, 400);
});

try {
  await page.goto(url + '/#/schema');
  await page.getByText(/^Live DB \(Shop\)/).waitFor();
  const pgConnection = page.getByRole('combobox', { name: 'Saved PostgreSQL connection' });
  await pgConnection.waitFor();
  await click('Run Read-Only Query');
  await click('Pin results');
  await edit('Read-only PostgreSQL query editor', 'SELECT id, total FROM after_query');
  await click('Run Read-Only Query');
  await click('1 changed');
  const diff = page.getByRole('region', { name: 'Result comparison' });
  assert.deepEqual(await diff.locator('pre').allTextContents(), ['21', '42']);
  await click('1 added');
  await diff.getByText('Absent').waitFor();
  await pgConnection.click();
  await page.getByRole('option', { name: /Testing/ }).click();
  await diff.waitFor({ state: 'detached' });
  await click('MongoDB');
  await click('Import JSON');
  await field('Paste JSON').fill('[{"note":"private-local"}]');
  await click('Load sample');
  await click('Query');
  const draft = '{"note":"private-local"}';
  await edit('MongoDB filter', draft);

  await click('Live connection');
  await field('Connection name').fill(connection.name);
  await field('MongoDB URI').fill(uri);
  await click('Test and save');
  await page.getByRole('heading', { name: 'Choose a collection' }).waitFor();
  assert.equal(reads.length, 0);
  await click('clients');
  await page.getByText(/^1 sampled document/).waitFor();
  await click('Compare schemas');
  await click('Pin schema');
  await click('Query');
  await edit('MongoDB filter', '{"_id":2}');
  await click('Run live query');
  const results = page.getByRole('region', { name: 'Query results' });
  await results.getByText(/live-result/).waitFor();
  await results.getByText(/Results capped/).waitFor();
  assert.deepEqual(reads, [
    ['/api/projects/shop/mongo/connections/one/sample', { collection: 'clients' }],
    ['/api/projects/shop/mongo/connections/one/query', { collection: 'clients', query: { mode: 'filter', text: '{"_id":2}', sort: '', projection: '', limit: '' } }],
  ]);
  await click('Pin results');
  await click('Sample');
  await click('Run query');
  await results.getByText('0 results').waitFor();
  await button('1 removed').waitFor();
  await diff.getByText(/Partial results/).waitFor();
  await click('Unpin');
  await click('Migration');
  assert.deepEqual(await field('Source field').evaluate((el) => Array.from(el.list.options, (item) => item.value)), ['name']);
  await field('Source field').fill('name');
  await field('Destination field').fill('fullName');
  await click('Preview migration');
  await button('Changed 1').waitFor();
  await click('Query preview');
  await click('Find all');
  await click('Run query');
  await results.getByText(/fullName/).waitFor();
  assert.equal(reads.length, 2, 'sample queries and migration previews stay in this tab');
  await page.setViewportSize({ width: 390, height: 810 });
  assert.ok(await page.locator('.rk-mongo:visible').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });

  fail = true;
  await click('sales');
  await page.getByRole('alert').filter({ hasText: /MongoDB refused access.*Still showing clients/ }).waitFor();
  fail = false;
  await click('PostgreSQL');
  await page.getByRole('tab', { name: 'SQL Editor' }).waitFor();
  await click('MongoDB');
  await click('Disconnect');
  assert.equal(await field('MongoDB filter').innerText(), draft);
  await click('Run query');
  await results.getByText(/private-local/).waitFor();

  await click('Live connection');
  await click('Connect');
  await click('clients');
  await page.getByText(/^1 sampled document/).waitFor();
  await project(/Other/);
  await button('Live connection').waitFor();
  assert.equal(await page.getByText(/remote-sample/).count(), 0);
  await click('Compare schemas');
  await button('Pin schema').waitFor();
  assert.equal(await button('Export differences').count(), 0);
  await click('Close comparison');
  await click('Live connection');
  await button('Connect').waitFor();
  assert.equal(await button('Test and save').count(), 0);
  await click('Connect');
  assert.ok(await button('clients').isDisabled());
  await project(/Shop/);
  await click('Live connection');
  await click('Connect');
  await click('Connections');
  await click('Remove saved connection');
  await click('Remove connection');
  await button('Connect').waitFor({ state: 'detached' });
  await field('Connection name').fill(connection.name);
  await field('MongoDB URI').fill(uri);
  await click('Test and save');
  await click('clients');
  await page.getByText(/^1 sampled document/).waitFor();
  await click(/^Server connection status/);
  await click('Sign out');
  await button('Live connection').waitFor();
  assert.equal(await page.getByText(/remote-sample/).count(), 0);
  assert.equal(await field('MongoDB filter').innerText(), draft);
  assert.ok(sent.every(([path, body]) => !path.includes('fake-password') && !body?.includes('private-local')
    && (!body?.includes('fake-password') || path === '/api/projects/shop/mongo/connections')));
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])), /private-local|fake-password|remote-sample|live-result/);
  assert.deepEqual(errors, []);
  console.log('Live MongoDB passed: explicit reads, isolated local previews, error recovery, roles, project changes and sign-out.');
} finally {
  await browser.close();
}
