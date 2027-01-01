import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SURFACE_PRESETS, SURFACES } from '../src/core/assets/surfaces.js';

export async function checkSurfaces(page) {
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const tab = (name) => page.getByRole('tab', { name, exact: true }).click();
  const panel = page.locator('.rk-tuner [role="tabpanel"]:visible');
  const sample = panel.locator('.rk-fx-example'), code = panel.locator('pre code');
  const field = (label) => panel.getByLabel(label, { exact: true });
  const picker = page.getByRole('dialog');
  const state = (name) => page.getByRole('group', { name: 'Component state' }).getByRole('button', { name, exact: true }).click();
  const preview = page.locator('.rk-cb-surface > [data-state]');
  const style = (locator, key, pseudo) => locator.evaluate((el, [key, pseudo]) => getComputedStyle(el, pseudo)[key], [key, pseudo]);
  async function download(name) {
    const [file] = await Promise.all([page.waitForEvent('download'), click('Export')]);
    assert.equal(file.suggestedFilename(), name);
    assert.equal(await readFile(await file.path(), 'utf8'), await code.textContent());
  }

  await click('Tuner');
  await tab('Shadow');
  await click('Add layer');
  await field('Horizontal offset').press('Home');
  await field('Shadow colour hex').fill('#864209');
  await field('Inset').check();
  await click('Bring layer forward');
  assert.match(await code.textContent(), /inset -100px 8px 18px -4px #864209/);
  await click('Remove layer');
  assert.doesNotMatch(await code.textContent(), /#864209/);
  await field('Blur').press('End');
  await download('shadow.css');
  await tab('Glass');
  await field('Tint hex').fill('#ffaabb');
  await field('Noise').press('Home');
  assert.doesNotMatch(await code.textContent(), /feTurbulence/);
  assert.match(await style(sample, 'backdropFilter'), /blur\(18px\)/);
  await click('React');
  await download('glass-react.jsx');
  await tab('Border');
  await click('Animated');
  await field('Time per turn').press('Home');
  assert.equal(await style(sample, 'animationName', '::after'), 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await style(sample, 'animationDuration', '::after'), '0.5s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await click('Tailwind');
  await download('border-tailwind.jsx');

  await tab('Background');
  await click('Waves');
  await field('Wavelength').press('End');
  assert.match(await style(sample, 'backgroundImage'), /data:image\/svg/);
  await download('background.css');
  await tab('Shadow');
  assert.match(await code.textContent(), /150px/);
  await tab('Glass');
  assert.equal(await field('Tint hex').inputValue(), '#ffaabb');
  await click('Apply to component');
  await picker.waitFor();
  assert.equal(await picker.getByLabel('Component', { exact: true }).locator('option').count(), 60);
  await picker.getByLabel('Component', { exact: true }).selectOption('button-outline');
  await click('Apply & open');
  assert.equal(await style(preview, 'backdropFilter'), 'blur(18px) saturate(1.45)');
  await state('Hover');
  await click('Remove Glass');
  assert.equal(await style(preview, 'backdropFilter'), 'none');
  await click('Inherit Glass');
  assert.match(await style(preview, 'backdropFilter'), /blur/);
  await click('Tune Border');
  await click('Apply to component');
  assert.equal(await picker.getByLabel('Apply to state').inputValue(), 'hover');
  await click('Apply & open');
  assert.match(await style(preview, 'backgroundImage', '::after'), /conic-gradient/);
  await state('Default');
  assert.equal(await style(preview, 'backgroundImage', '::after'), 'none');
  await click('Tune Background');
  assert.equal(await field('Wavelength').inputValue(), '180');
  await click('Apply to component');
  await click('Cancel');
  await click('Components');
  assert.equal(await page.getByRole('button', { name: 'Remove Background' }).count(), 0);
  await click('Code & export');
  await click('HTML');
  const exported = await picker.locator('pre code').textContent();
  assert.match(exported, /conic-gradient/);
  assert.match(exported, /#ffaabb/);
  await click('Close export');

  await click('Tune Glass');
  await click('Reset');
  await click('Components');
  assert.match(await style(preview, 'backgroundColor'), /255, 170, 187/);
  await click('Reset preset');
  assert.equal(await style(preview, 'backdropFilter'), 'none');
  await click('Tuner');
  await page.setViewportSize({ width: 375, height: 820 });
  for (const [kind, name] of Object.entries(SURFACES)) {
    await tab(name);
    await sample.waitFor();
    for (const [label] of SURFACE_PRESETS[kind]) await click(label);
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth &&
      [...el.querySelectorAll('button')].every((btn) => btn.scrollWidth <= btn.clientWidth + 1)), name);
  }
  await click('Apply to component');
  assert.ok(await picker.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press('Escape');
  await picker.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 1440, height: 900 });
}
