import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SHADERS } from '../src/core/assets/tuner.js';

export async function checkTuner(page) {
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const tab = (name) => page.getByRole('tab', { name, exact: true }).click();
  const panel = page.locator('.rk-tuner [role="tabpanel"]:visible');
  const code = panel.locator('pre code');
  async function download(filename) {
    const [file] = await Promise.all([page.waitForEvent('download'), click('Export')]);
    assert.equal(file.suggestedFilename(), filename);
    const text = await readFile(await file.path(), 'utf8');
    assert.equal(text, await code.textContent());
    return text;
  }

  await click('Tuner');
  await click('Spring');
  const x = panel.getByLabel('X1');
  await x.fill('0.22');
  await x.press('Enter');
  await panel.getByLabel('Time', { exact: true }).press('ArrowRight');
  assert.match(await download('curve.css'), /550ms cubic-bezier\(0.22, -0.55, 0.27, 1.55\)/);
  await click('React');
  assert.match(await download('curve-react.jsx'), /duration: 0.55/);

  await tab('Gradient');
  await click('Sunset');
  for (const label of ['Line', 'Circle', 'Cone', 'Ellipse', 'Mirror', 'Stripes', 'Rings', 'Rays']) {
    await click(label);
    const css = (await code.textContent()).match(/background: (.+);/)[1];
    assert.ok(await panel.locator('.rk-gradient').evaluate((el, value) => {
      const check = document.createElement('div');
      check.style.background = value;
      return check.style.background && el.style.background === check.style.background;
    }, css), label);
  }
  await panel.getByLabel('Centre X').press('ArrowRight');
  await panel.getByLabel('Repeats').press('ArrowLeft');
  await click('Add a colour');
  await panel.getByLabel('Remove colour 5').click();
  assert.match(await download('rays.css'), /repeating-conic-gradient\(from 135deg at 51% 50% in oklch, #38155b 0%, .*#ffda86 20%\)/);
  await click('Tailwind');
  assert.match(await download('rays-tailwind.jsx'), /repeating-conic-gradient\(from_135deg_at_51%_50%/);

  await tab('Shader');
  await panel.getByText(/^Drawn with/).waitFor();
  for (const { label, id } of SHADERS) {
    await click(label);
    await panel.locator(`canvas[aria-label="${label}"]`).waitFor();
    assert.ok((await code.textContent()).includes(`export const tunedColor = ${id}(`));
  }
  await click('Marble');
  await panel.getByLabel('Speed', { exact: true }).press('Home');
  await click('Three.js');
  assert.match(await download('marble-three.js'), /material.colorNode = marble\(.+speed: 0,/);
  await click('Copy');
  await panel.getByRole('button', { name: 'Copied' }).waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', ''), (await code.textContent()).replaceAll('\r', ''));
  await click('Aurora');
  await click('Marble');
  await tab('Curve');
  assert.equal(await x.inputValue(), '0.22');
  await tab('Gradient');
  assert.equal(await panel.getByLabel('Repeats').inputValue(), '5');
  await tab('Shader');
  assert.equal(await panel.getByLabel('Speed', { exact: true }).inputValue(), '0');
  await click('Reset');
  assert.equal(await panel.getByLabel('Speed', { exact: true }).inputValue(), '0.25');

  await page.setViewportSize({ width: 375, height: 820 });
  for (const name of ['Curve', 'Gradient', 'Shader']) {
    await tab(name);
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth &&
      [...el.querySelectorAll('button')].every((button) => button.scrollWidth <= button.clientWidth + 1)), name);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}
