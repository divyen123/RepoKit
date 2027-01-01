import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { SCENES } from '../src/core/assets/scenes/catalog.js';

export async function checkScenes(page) {
  const panel = page.getByRole('tabpanel', { name: 'Shader', exact: true });
  const click = (name) => panel.getByRole('button', { name, exact: true }).click();
  const field = (name) => panel.getByLabel(name, { exact: true });
  const code = panel.locator('pre code');
  const stage = panel.getByRole('region', { name: 'Scene preview' });
  const art = stage.locator('.rk-scene-art');
  const download = async (name, filename) => {
    const [file] = await Promise.all([page.waitForEvent('download'), click(name)]);
    assert.equal(file.suggestedFilename(), filename);
    return readFile(await file.path());
  };

  await field('Speed').press('ArrowRight');
  const previous = await field('Speed').inputValue();
  await click('Interactive & 3D');
  await stage.getByText(/^(WebGPU|WebGL 2) ·/).waitFor();
  await stage.getByRole('button', { name: 'Play' }).waitFor();
  for (const { id, label, control } of SCENES) {
    await click(label);
    await stage.locator(`[data-kind="${id}"] canvas`).waitFor();
    assert.equal(await field(control[0]).inputValue(), String(control[4]));
    assert.ok((await code.textContent()).includes(`"id": "${id}"`));
    assert.equal(await panel.locator('canvas').count(), 1);
  }
  await field('Shape').selectOption('Rings');
  await field('Zoom').press('End');
  await field('Orbit').press('ArrowLeft');
  await field('Lighting').press('Home');
  await field('Frame limit').selectOption('24');
  await field('Quality').selectOption('0.6');
  await page.waitForFunction(() => {
    const node = document.querySelector('.rk-scene-art');
    return node.querySelector('canvas').width === Math.round(node.clientWidth * 0.6);
  });
  await click('React');
  const react = (await download('Export', 'scene-geometry-react.jsx')).toString();
  assert.equal(react, await code.textContent());
  assert.match(react, /export function InteractiveScene/);
  for (const [name, value] of Object.entries({ shape: 'Rings', zoom: 150, angle: -1, light: 0.2, fps: 24, resolution: 0.6 })) {
    assert.ok(react.includes(`"${name}": ${JSON.stringify(value)}`), name);
  }
  await click('Play');
  await click('Pause');
  await click('Holographic card');
  await field('Card title').fill('An <example>');
  await art.getByText('An <example>').waitFor();
  await art.press('ArrowRight');
  const tilts = (degrees) => page.waitForFunction((n) => document.querySelector('.rk-scene-art').style.transform.includes('rotateY(' + n + 'deg)'), degrees);
  await tilts(3.2);
  await field('Follow pointer').uncheck();
  await art.press('ArrowRight');
  await tilts(0);
  await click('Liquid button');
  await field('Button label').fill('Save project');
  await art.click();
  await stage.getByText('Clicked 1 time').waitFor();
  const archive = await JSZip.loadAsync(await download('Download starter ZIP', 'scene-liquid.zip'));
  assert.equal(await archive.file('scene-liquid-react.jsx').async('string'), await code.textContent());
  assert.match(await archive.file('index.html').async('string'), /scene-liquid-three\.js/);
  await click('Three.js');
  assert.equal(await archive.file('scene-liquid-three.js').async('string'), await code.textContent());
  await click('Copy');
  await panel.getByRole('button', { name: 'Copied' }).waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', ''), (await code.textContent()).replaceAll('\r', ''));

  await click('Shaders');
  assert.equal(await field('Speed').inputValue(), previous);
  await click('Interactive & 3D');
  assert.equal(await field('Button label').inputValue(), 'Save project');
  await click('Rotating shapes');
  assert.equal(await field('Shape').inputValue(), 'Rings');
  await click('Reset');
  assert.equal(await field('Shape').inputValue(), 'Knot');
  await page.setViewportSize({ width: 375, height: 820 });
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await click('Shaders');
  await click('Reset');
  await panel.getByText(/^Drawn with/).waitFor();
}
