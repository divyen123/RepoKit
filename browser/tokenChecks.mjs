import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

export async function checkTokens(page) {
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const label = (root, name) => root.getByLabel(name, { exact: true });
  const editor = page.getByRole('complementary', { name: 'Token settings' });
  const field = (name) => label(editor, name);
  const property = (name) => label(page.getByRole('complementary', { name: 'Component properties' }), name);
  const code = page.getByRole('dialog').locator('pre code');
  async function download(action, name) {
    const [item] = await Promise.all([page.waitForEvent('download'), click(action)]);
    assert.equal(item.suggestedFilename(), name);
    return readFile(await item.path());
  }

  await click('Tokens');
  const initial = await field('Brand colour hex').inputValue();
  await click('Grove');
  assert.notEqual(await field('Brand colour hex').inputValue(), initial);
  await click('Undo preset');
  assert.equal(await field('Brand colour hex').inputValue(), initial);
  await field('Token prefix').fill('My App');
  await field('Brand colour hex').fill('#2353ca');
  assert.equal(await field('Token prefix').inputValue(), 'my-app');
  await field('Text hex').fill('#ffffff');
  await page.locator('[data-mode="light"] [data-low="true"]').waitFor();
  await click('Restore Text');
  await click('Dark');
  await field('Primary hex').fill('#ff5511');
  await click('Copy brand 500');
  await page.getByText('Copied var(--my-app-brand-500)', { exact: true }).waitFor();
  await click('Type, spacing & effects');
  await field('Font family').selectOption('Serif');
  await field('Duration').press('End');
  await field('Spacing unit').press('Home');
  await page.getByRole('button', { name: 'Mark reviewed' }).first().click();
  assert.equal(await page.getByText('Ready to ship').count(), 2);
  await click('Copy duration md');
  await page.getByText('Copied var(--my-app-duration-md)', { exact: true }).waitFor();
  await click('Code & export');
  await page.getByRole('dialog', { name: 'Token export' }).waitFor();
  const css = await code.textContent();
  assert.match(css, /--my-app-duration-md: 600ms/);
  assert.match(css, /--my-app-space-lg: 10px/);
  await click('Tailwind');
  assert.match(await code.textContent(), /@theme inline/);
  await click('JSON');
  const json = await download('Download file', 'my-app-tokens.json');
  assert.equal(json.toString(), await code.textContent());
  assert.equal(JSON.parse(json).dark.color.primary, '#ff5511');
  const zip = await JSZip.loadAsync(await download('Download ZIP', 'my-app-tokens.zip'));
  assert.equal(await zip.file('my-app-tokens.css').async('string'), css);
  assert.match(await zip.file('my-app-tailwind.css').async('string'), /--color-my-app-primary/);
  await click('Close export');

  await label(page, 'Preview component').selectOption('card-profile');
  await click('Link to Dark');
  await click('Open in Components');
  assert.equal(await property('Component theme').inputValue(), 'dark');
  assert.equal(await property('Accent hex').inputValue(), '#ff5511');
  await property('Label').fill('My profile');
  await property('Radius').press('End');
  await click('Code & export');
  await click('HTML');
  const demo = await page.context().browser().newPage({ reducedMotion: 'reduce' });
  try {
    await demo.setContent(await code.textContent());
    const style = () => demo.locator('article .cta').evaluate((node) => getComputedStyle(node).backgroundColor);
    assert.equal(await style(), 'rgb(255, 85, 17)');
    await demo.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    assert.equal(await style(), 'rgb(35, 83, 202)');
    assert.equal(await demo.locator('article').evaluate((node) => getComputedStyle(node).borderRadius), '50px');
  } finally { await demo.close(); }
  await click('Close export');
  await click('Edit tokens');
  await click('Light');
  await click('Link all 60 to Light');
  await page.getByText('60 of 60 linked').waitFor();
  await field('Brand colour hex').fill('#076541');
  await click('Open in Components');
  assert.equal(await property('Accent hex').inputValue(), '#076541');
  assert.equal(await property('Radius').inputValue(), '50');
  await click('Tokens');
  await click('Unlink all');
  await page.setViewportSize({ width: 375, height: 820 });
  assert.ok(await page.locator('.rk-tk').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await click('Open in Components');
  assert.equal(await property('Component theme').inputValue(), '');
  assert.equal(await property('Label').inputValue(), 'My profile');
  assert.equal(await property('Accent hex').inputValue(), '#08796b');
  await click('Reset preset');
}
