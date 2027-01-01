import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { MOTION_PRESETS } from '../src/core/assets/motion/timeline.js';

export async function checkMotion(page) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const click = (name) => button(name).click();
  const panel = page.getByRole('tabpanel', { name: 'Motion', exact: true });
  const slider = (name) => panel.getByRole('slider', { name, exact: true });
  const sample = panel.locator('.rk-motion-subject'), code = panel.locator('pre code');
  const field = (name) => panel.getByLabel(name, { exact: true });
  const drag = async (name, distance) => {
    const box = await slider(name).boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + distance, y, { steps: 5 });
    await page.mouse.up();
  };
  await page.getByRole('tab', { name: 'Motion', exact: true }).click();
  await sample.waitFor();
  await click('Reset');
  for (const item of MOTION_PRESETS) {
    await click(item.label);
    assert.equal(await field('Trigger').inputValue(), item.trigger);
    assert.match(await code.textContent(), new RegExp('sequence-' + item.kind));
  }
  await drag('Stagger row 2', 45);
  assert.ok(Number(await field('Stagger').inputValue()) > 160);
  await click('Scroll reveal');
  await slider('Playhead').press('End');
  await page.waitForFunction(() => document.querySelector('.rk-motion-viewport').scrollTop > 0);
  assert.equal(await slider('Playhead').getAttribute('aria-valuenow'), '850');
  await click('Entrance');
  await drag('Clip delay', 70);
  const delay = Number(await field('Delay').inputValue());
  assert.ok(delay > 0);
  await drag('Clip duration', 60);
  const duration = Number(await field('Duration').inputValue());
  assert.ok(duration > 700);
  await drag('Trim start', 20);
  const trimmed = Number(await field('Duration').inputValue());
  assert.ok(trimmed < duration);
  assert.equal(trimmed + Number(await field('Delay').inputValue()), delay + duration);

  await click('Add keyframe');
  const before = Number(await field('Position').inputValue());
  await drag('Keyframe 2', 25);
  assert.ok(Number(await field('Position').inputValue()) > before);
  await field('Move X').press('End');
  assert.match(await code.textContent(), /translate: 180px/);
  await field('Repeat').press('ArrowRight');
  await click('Open Curve Tuner');
  const x1 = page.getByLabel('X1', { exact: true });
  await x1.fill('0.31');
  await x1.press('Enter');
  await click('Use easing in Motion');
  assert.match(await code.textContent(), /cubic-bezier\(0\.31/);
  assert.equal(await field('Repeat').inputValue(), '1');
  assert.equal(await field('Duration').inputValue(), String(trimmed));
  await slider('Keyframe 2').press('Enter');
  await click('Remove keyframe');
  assert.doesNotMatch(await code.textContent(), /translate: 180px/);

  await click('Float');
  assert.ok(await field('Loop continuously').isChecked());
  await click('Play');
  await page.waitForFunction(() => Number(document.querySelector('.rk-motion-cursor').getAttribute('aria-valuenow')) > 20);
  await click('Pause');
  const stopped = await slider('Playhead').getAttribute('aria-valuenow');
  await page.waitForTimeout(60);
  assert.equal(await slider('Playhead').getAttribute('aria-valuenow'), stopped);
  await slider('Playhead').press('Home');
  assert.equal(await slider('Playhead').getAttribute('aria-valuenow'), '0');

  await click('Flip card');
  await field('Back text').fill('Your project is ready');
  await slider('Keyframe 2').press('Enter');
  const back = await sample.evaluate((el) => {
    const css = getComputedStyle(el, '::before');
    return [css.content, css.opacity];
  });
  assert.deepEqual(back, ['"Your project is ready"', '1']);
  await click('HTML');
  const [file] = await Promise.all([page.waitForEvent('download'), click('Export')]);
  assert.equal(file.suggestedFilename(), 'motion-flip.html');
  const html = await readFile(await file.path(), 'utf8');
  assert.equal(html, await code.textContent());
  assert.match(html, /data-back="Your project is ready"/);
  await click('Apply to component');
  const dialog = page.getByRole('dialog', { name: 'Apply Motion' });
  await dialog.getByLabel('Component', { exact: true }).selectOption('card-cover');
  await dialog.getByLabel('Apply to state').selectOption('default');
  await click('Apply & open');
  const card = page.locator('.rk-cb-surface article');
  const animations = () => card.evaluate((el) => el.getAnimations().filter((a) => a.animationName?.includes('sequence')).length);
  await card.click();
  assert.equal(await animations(), 0, 'honours reduced motion');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await card.click();
  assert.equal(await animations(), 1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await click('Code & export');
  await click('TypeScript');
  const ts = await page.getByRole('dialog').locator('pre code').textContent();
  assert.match(ts, /Your project is ready/);
  assert.match(ts, /function bindMotion/);
  await click('Close export');
  await click('Open Motion Designer');
  assert.equal(await field('Back text').inputValue(), 'Your project is ready');

  await page.setViewportSize({ width: 375, height: 820 });
  await click('Stagger');
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await click('Components');
  await click('Remove motion');
  assert.equal(await card.getAttribute('data-back-default'), null);
}
