import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

const html = `<!doctype html><html><head><title>Incomplete copy</title>
<link rel="stylesheet" href="missing.css">
<style>@font-face{font-family:Missing;src:url(missing.woff2)}body{font-family:Missing}</style></head>
<body><h1>Preview</h1><img src="missing.png" alt="Photo"><div id="root"></div>
<script>document.getElementById("root").innerText="script ran"</script></body></html>`;

async function importCopy(page) {
  await page.locator('.rk-why .rk-desk-sheet > iframe:visible').waitFor();
  await page.getByRole('main').evaluate((main, source) => {
    const files = new DataTransfer();
    files.items.add(new File([source], 'partial.html', { type: 'text/html' }));
    for (const type of ['dragenter', 'dragover', 'drop']) main.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: files }));
  }, html);
  await page.getByRole('dialog', { name: 'Open “partial.html”?' }).getByRole('button', { name: 'Open', exact: true }).click();
  await page.getByRole('button', { name: 'Preview without scripts' }).click();
  const copy = page.frameLocator('.rk-why .rk-desk-sheet > iframe:visible');
  await copy.getByText('Preview', { exact: true }).waitFor();
  assert.equal(await copy.getByText('script ran').count(), 0);
}

// Run the helper as packaged for the extension, on an isolated local test origin.
async function connect(page, dialog, dev) {
  await dialog.getByRole('button', { name: 'Get the helper' }).click();
  const helper = page.getByRole('dialog', { name: 'The helper for your app' });
  const [download] = await Promise.all([page.waitForEvent('download'), helper.getByRole('button', { name: 'Download the extension' }).click()]);
  const zip = await JSZip.loadAsync(await readFile(await download.path()));
  const script = await zip.file('repokit-helper/helper.js').async('text');
  await helper.getByRole('button', { name: 'Close', exact: true }).click();
  await page.route(dev, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <html><head><script>${script.replace(/<\/script/gi, '<\\/script')}</script></head>
    <body><div id="root"><h1>Running app</h1><button onclick="document.querySelector('main').hidden=false">Show panel</button>
    <a href="/next">Next page</a>
    <main hidden style="width:3000px"><button>More details</button></main></div></body></html>` }));
  await dialog.getByLabel('Address of your app').fill(dev);
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
  await dialog.getByText(/Live measurement/).waitFor();
}

export async function checkRendering(context, url) {
  const page = await context.newPage(), dev = 'http://127.0.0.1:19034/verify', errors = [];
  const next = new URL('/next', dev).href;
  await page.route(next, (route) => route.fulfill({ contentType: 'text/html', body: '<p>Page without a helper</p>' }));
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => errors.push(error.stack));
  page.on('request', (request) => {
    if (!/^(?:data|blob|about):/.test(request.url()) && new URL(request.url()).origin !== new URL(url).origin && ![dev, next].includes(request.url())) errors.push(request.url());
  });
  const open = page.getByRole('button', { name: 'Rendering verification', exact: true });
  const panel = page.getByRole('dialog', { name: 'Rendering verification' });
  const row = (name) => panel.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
  const close = () => panel.getByRole('button', { name: 'Close rendering verification' }).click();
  try {
    await page.goto(url + '/#/layout-debugger');
    await importCopy(page);
    await open.filter({ hasText: 'Partial' }).click();
    for (const message of ['Missing stylesheets', 'Missing fonts', 'Missing images', 'An app root is empty', 'Scripts are disabled']) {
      await panel.getByText(message, { exact: false }).first().waitFor();
    }
    await panel.getByRole('button', { name: 'Recheck' }).click();
    await panel.getByText(/Preview rechecked/).waitFor();
    await close();
    for (const id of ['ui-check', 'page-builder', 'overflow-scanner']) {
      await page.evaluate((next) => { location.hash = '#/' + next; }, id);
      await open.filter({ hasText: 'Partial' }).click();
      await row('Viewport').waitFor();
      if (id === 'page-builder') await panel.getByText('Add a part to check your design.').waitFor();
      if (id !== 'overflow-scanner') await close();
    }
    const device = panel.getByLabel('Preview screen');
    await device.selectOption({ label: 'Tablet' });
    await row('Viewport').getByText('820 × 1180').waitFor();
    await connect(page, panel, dev);
    assert.deepEqual(await row('Viewport').getByRole('cell').allTextContents(), ['820 × 1180', '820 × 1180']);
    assert.deepEqual(await row('Visible form controls').getByRole('cell').allTextContents(), ['0', '1']);
    await panel.frameLocator('iframe').getByRole('button', { name: 'Show panel' }).click();
    await row('Visible form controls').getByRole('cell', { name: '2', exact: true }).waitFor();
    assert.deepEqual(await row('Sticks out of the page').getByRole('cell').allTextContents(), ['0', '1']);
    await panel.getByRole('listitem').filter({ hasText: /main 1 .*Only in the running app/ }).waitFor();
    await device.selectOption({ label: 'Phone' });
    await panel.getByText(/Live measurement/).waitFor();
    assert.deepEqual(await row('Viewport').getByRole('cell').allTextContents(), ['390 × 844', '390 × 844']);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'the dialog fits on a phone');
    await panel.frameLocator('iframe').getByRole('link', { name: 'Next page' }).click();
    await panel.frameLocator('iframe').getByText('Page without a helper').waitFor();
    await panel.getByRole('columnheader', { name: 'Running app' }).waitFor({ state: 'detached' });
    await panel.getByText('No helper response.').waitFor();
    await panel.getByRole('button', { name: 'Disconnect' }).click();
    assert.equal(await panel.locator('iframe').count(), 0);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    await open.click();
    await close();
    assert.equal(await page.locator('.rk-crash').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
