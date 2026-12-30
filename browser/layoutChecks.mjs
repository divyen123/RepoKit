import assert from 'node:assert/strict';

const html = `<!doctype html><html><head><title>Sizing checks</title><style>
body {font-family:system-ui; margin:12px}
section {margin-bottom:20px; width:260px; gap:12px}
section div {padding:6px; background:#c1dfed; box-sizing:border-box}
.row {display:flex}
.row div {width:160px;flex-shrink:0}
.tracks {display:grid; grid-template-columns:160px 160px}
.stretch {display:flex; height:78px}
.stretch div {background:#dcd6ff}
.fit {display:grid; grid-template-columns:1fr 1fr}
.scroll {display:flex; overflow-x:auto}
.scroll div {min-width:400px}
</style></head><body>
<h1>Layout checks</h1>
<section class="row"><div>Alpha</div><div>Beta</div></section>
<section class="tracks"><div>Today</div><div>Next</div></section>
<section class="stretch"><div>Stretch me</div><div>Small</div></section>
<section class="fit"><div>One</div><div>Two</div></section>
<section class="scroll"><div>Scrollable</div></section>
</body></html>`;

export async function checkLayout(page) {
  const frame = page.locator('.rk-why .rk-desk-sheet > iframe:visible');
  await frame.waitFor();
  await page.getByRole('main').evaluate((main, content) => {
    const data = new DataTransfer();
    data.items.add(new File([content], 'sizes.html', { type: 'text/html' }));
    for (const type of ['dragenter', 'dragover', 'drop']) main.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  }, html);
  await page.getByRole('dialog', { name: 'Open “sizes.html”?' }).getByRole('button', { name: 'Open', exact: true }).click();
  const doc = frame.contentFrame(), panel = page.getByRole('complementary', { name: 'Reasons' });
  const cause = (name) => panel.getByRole('button', { name });
  const apply = () => cause('Use this fix').click();
  await doc.getByText('Alpha').waitFor();
  await cause(/Flexbox · This item won’t shrink/).waitFor();
  assert.equal(await panel.locator('.rk-why-cause').count(), 2, 'ignore fitting and deliberately scrollable containers');

  for (const [name, selector] of [[/Flexbox · This item won’t shrink/, '.row'], [/Grid · Fixed columns/, '.tracks']]) {
    await cause(name).click();
    await panel.getByText('Horizontal overflow · 72px → 0px').waitFor();
    assert.equal(await doc.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth), 72, 'preview leaves visible page unchanged');
    await apply();
    await cause(name).waitFor({ state: 'detached' });
    assert.equal(await doc.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth), 0);
  }
  const item = doc.locator('.stretch div').first(), box = await item.boundingBox();
  await page.mouse.click(box.x + 8, box.y + 8);
  await cause(/stretches vertically/).click();
  await panel.getByText(/Item height · 78px →/).waitFor();
  assert.equal(await item.evaluate((el) => el.offsetHeight), 78);
  await apply();
  await cause(/stretches vertically/).waitFor({ state: 'detached' });
  assert.ok(await item.evaluate((el) => el.offsetHeight < 78));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await cause(/stretches vertically/).waitFor();
  assert.equal(await item.evaluate((el) => el.offsetHeight), 78);
}
