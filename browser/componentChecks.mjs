import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { PRESETS, TYPES } from '../src/core/assets/components/catalog.js';

const button = (within, name) => within.getByRole('button', { name, exact: true });
async function download(page, label, filename) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, label).click()]);
  assert.equal(file.suggestedFilename(), filename);
  return readFile(await file.path());
}

async function checkDemo(browser, html) {
  const demo = await browser.newPage();
  try {
    const errors = [];
    demo.on('pageerror', (error) => errors.push(error.message));
    await demo.setContent(html);
    const control = demo.getByRole('button');
    assert.equal(await control.innerText(), 'Save changes');
    await control.evaluate((el) => el.dataset.state = 'loading');
    await demo.getByText('Please wait').waitFor();
    assert.ok(await control.isDisabled());
    await control.evaluate((el) => el.dataset.state = 'success');
    await demo.getByText('Saved!').waitFor();
    assert.ok(await control.isEnabled());
    assert.deepEqual(errors, []);
  } finally {
    await demo.close();
  }
}

export async function checkComponents(page) {
  const library = page.getByRole('navigation', { name: 'Component library' });
  const presets = page.getByRole('region', { name: 'Presets' });
  const surface = page.locator('.rk-cb-surface');
  const props = page.getByRole('complementary', { name: 'Component properties' });
  const control = (name) => props.getByLabel(name, { exact: true });
  const state = (name) => button(page.getByRole('group', { name: 'Component state' }), name).click();
  const click = (name) => button(page, name).click();
  const category = (name) => button(library, name).click();
  await click('Components');
  await library.waitFor();
  for (const [type, name] of Object.entries(TYPES)) {
    await category(name);
    assert.equal(await presets.locator('.rk-cb-sample > button').count(), 5);
    for (const preset of PRESETS.filter((p) => p.type === type)) {
      await button(presets, preset.name).click();
      const preview = surface.locator(`.kit-preview-${preset.id}`);
      assert.ok(await preview.isVisible(), preset.id);
      assert.equal(await control('Label').inputValue(), preset.base.label);
      assert.equal(await preview.getAttribute('data-state'), 'default');
      assert.ok(await preview.evaluate((el) => el.getBoundingClientRect().width <= el.parentElement.clientWidth), preset.id);
    }
  }

  await category('Inputs');
  await control('Field name').fill('homepage');
  await surface.locator('input[name=homepage]').fill('project.test');
  await state('Error');
  assert.equal(await surface.locator('input').getAttribute('aria-invalid'), 'true');
  await category('Toggles');
  const toggle = surface.getByRole('switch'), checked = await toggle.isChecked();
  await surface.locator('label').click();
  assert.equal(await toggle.isChecked(), !checked);
  await category('Progress bars');
  await control('Progress').press('End');
  assert.equal(await surface.getByRole('progressbar').getAttribute('aria-valuenow'), '100');
  await category('Navigation tabs');
  await control('Tabs').fill('First | A\nSecond | B');
  await surface.getByRole('tab').first().press('ArrowRight');
  assert.equal(await surface.getByRole('tabpanel').innerText(), 'B');
  await category('Accordions');
  const open = await surface.locator('details').evaluate((el) => el.open);
  await surface.locator('summary').click();
  assert.equal(await surface.locator('details').evaluate((el) => el.open), !open);
  await category('Tooltips');
  await surface.getByRole('button').focus();
  await surface.getByRole('tooltip').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await surface.getByRole('tooltip').count(), 0);
  await button(presets, 'Bubble').click();
  await control('Label').fill('A longer tooltip trigger');
  await page.setViewportSize({ width: 360, height: 760 });
  await state('Hover');
  const bubble = await surface.getByRole('tooltip').boundingBox();
  assert.ok(bubble.x >= 0 && bubble.x + bubble.width <= 360);
  await page.setViewportSize({ width: 1440, height: 900 });
  await category('Notifications');
  await button(surface, 'Dismiss').click();
  await click('Replay notification');

  await library.getByRole('searchbox').fill('Gradient');
  await button(library, 'Gradient Buttons').click();
  await control('Label').fill('Save changes');
  await control('Background hex').fill('#324152');
  await button(surface, 'Save changes').click();
  await page.getByText(/Clicked 1 time/).waitFor();
  await state('Hover');
  await control('State label').fill('Try this');
  await click('Reset state');
  assert.equal(await control('State label').inputValue(), 'Save changes');
  await state('Disabled');
  assert.ok(await surface.getByRole('button').isDisabled());
  await state('Loading');
  await control('State label').fill('Please wait');
  assert.ok(await button(surface, 'Please wait').isDisabled());
  await state('Success');
  await control('State label').fill('Saved!');
  await state('Default');
  await click('Tuner');
  await click('Components');
  assert.equal(await control('Label').inputValue(), 'Save changes');
  await click('Mobile');
  await click('Dark preview');
  assert.ok((await surface.boundingBox()).width <= 375);

  await click('Code & export');
  const dialog = page.getByRole('dialog', { name: 'Component export' });
  const code = dialog.locator('pre code');
  for (const format of ['React', 'HTML', 'CSS', 'Tailwind', 'Vue', 'TypeScript']) {
    await button(dialog, format).click();
    assert.match(await code.textContent(), /#324152/);
  }
  await click('Copy code');
  await button(dialog, 'Copied').waitFor();
  const file = 'GradientButtonView.tsx';
  const content = (await download(page, 'Download file', file)).toString('utf8');
  assert.equal(content, await code.textContent());
  const zip = await JSZip.loadAsync(await download(page, 'Download ZIP', 'button-gradient.zip'));
  assert.equal(await zip.file(file).async('string'), content);
  assert.match(await zip.file('README.md').async('string'), /state prop/);
  assert.match(await zip.file('GradientButtonView.css').async('string'), /#324152/);
  await checkDemo(page.context().browser(), await zip.file('index.html').async('string'));
  await page.setViewportSize({ width: 375, height: 820 });
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await click('Close export');
  await click('Reset preset');
  assert.equal(await control('Label').inputValue(), PRESETS[0].base.label);
  assert.ok(await page.locator('.rk-cb').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
}
