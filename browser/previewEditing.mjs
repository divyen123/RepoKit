import assert from 'node:assert/strict';

const example = `<!doctype html><html><head><title>Editing</title><style>
body{margin:36px;font:16px/1.4 Arial} *{box-sizing:border-box}
.row{display:flex;gap:28px;align-items:start}.row button{color:#123456;background:#def;border:1px solid #123;padding:8px;width:120px;height:60px;border-radius:8px}
#two{height:70px;background:#fac;border-radius:14px}
#three{width:112px;margin-left:15px;font-size:18px}
.grid{display:grid;grid-template-columns:120px 140px;gap:8px;width:268px;margin-top:48px}
.grid article{padding:6px;background:#fcb;height:80px}
</style></head><body><h1>Editing example</h1>
<div class="row"><button id="one">One</button><button id="two">Two</button><button id="three">Three</button></div>
<div class="grid"><article>A</article><article>B</article><article>C</article><article>D</article></div>
</body></html>`;

export async function checkPreviewEditing(context, url) {
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => errors.push(error.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const tool = (name) => page.getByRole('toolbar', { name: 'Preview editing' }).getByRole('button', { name, exact: true });
  const frame = () => page.locator('.rk-desk-sheet > iframe:visible, .rk-scan-screen:visible iframe').first();
  const part = (selector) => frame().contentFrame().locator(selector);
  const point = async (target) => {
    const box = await target.boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  async function drag(locator, x, y) {
    const [left, top] = await point(locator);
    await page.mouse.move(left, top);
    await page.mouse.down();
    await page.mouse.move(left + x, top + y, { steps: 6 });
    await page.mouse.up();
  }
  const go = async (id) => {
    await page.evaluate((suite) => { location.hash = '#/' + suite; }, id);
    await part('#one').waitFor();
  };
  const waitStyle = (selector, prop, expected) => frame().evaluate(async (f, args) => {
    const [name, key, want] = args;
    for (let i = 0; i < 100; i++) {
      const value = f.contentDocument.querySelector(name)?.style.getPropertyValue(key);
      if (want === null ? !!value : value === want) return;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    throw new Error(name + ' unexpected ' + key + ' ' + f.contentDocument.querySelector(name)?.style.getPropertyValue(key));
  }, [selector, prop, expected]);

  try {
    await page.goto(url + '/#/ui-check');
    await frame().waitFor();
    await page.getByRole('main').evaluate((main, html) => {
      const collection = new DataTransfer();
      collection.items.add(new File([html], 'editor.html', { type: 'text/html' }));
      for (const type of ['dragenter', 'dragover', 'drop']) main.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: collection }));
    }, example);
    await page.getByRole('dialog', { name: 'Open “editor.html”?' }).getByRole('button', { name: 'Open', exact: true }).click();
    await part('#one').waitFor();
    await tool('Move').click();
    await drag(part('#one'), 21, 28);
    await waitStyle('#one', 'translate', null);
    await tool('CSS preview').click();
    await page.getByRole('dialog').getByText(/#one .*translate/).waitFor();
    await page.keyboard.press('Escape');
    await button('Undo').click();
    await waitStyle('#one', 'translate', '');
    await button('Redo').click();
    await waitStyle('#one', 'translate', null);
    await button('Undo').click();
    await waitStyle('#one', 'translate', '');
    await page.keyboard.down('Shift');
    await page.mouse.click(...await point(part('#two')));
    await page.keyboard.up('Shift');
    await page.getByText('2 selected', { exact: true }).waitFor();
    await page.keyboard.press('Shift+ArrowRight');
    for (const id of ['#one', '#two']) await waitStyle(id, 'translate', '10px');
    await button('Undo').click();
    for (const id of ['#one', '#two']) await waitStyle(id, 'translate', '');
    await tool('Select').click();
    await page.mouse.dblclick(...await point(part('#one')));
    await page.getByLabel('Element text').fill('Changed');
    await button('Apply text').click();
    await frame().contentFrame().getByText('Changed').waitFor();
    await button('Undo').click();
    await tool('Resize').click();
    await drag(button('Resize se'), 16, 12);
    await waitStyle('#one', 'width', null);
    await button('Undo').click();
    await waitStyle('#one', 'width', '');
    await waitStyle('#one', 'height', '');
    await tool('Spacing').click();
    await drag(button('Adjust padding-left'), 9, 0);
    await waitStyle('#one', 'padding-left', null);
    await button('Undo').click();
    await tool('Select').click();
    await page.keyboard.down('Alt');
    await drag(part('#one'), 15, 38);
    await page.keyboard.up('Alt');
    await part('[data-copy]').waitFor();
    await button('Undo').click();
    await part('[data-copy]').waitFor({ state: 'detached' });
    await tool('Measure').click();
    await page.mouse.move(...await point(part('#two')));
    await page.locator('.rk-edit-box').getByText(/X 28px/).waitFor();
    await page.mouse.click(...await point(part('#one')), { button: 'right' });
    await page.getByRole('dialog', { name: 'Element actions' }).waitFor();
    await page.keyboard.press('Escape');
    await tool('Layers').click();
    await page.getByLabel('Find a layer').fill('Three');
    await page.getByRole('dialog').getByRole('button', { name: /^button .*Three/ }).click();
    await tool('Inspect').click();
    await page.getByRole('dialog').getByText('#three').waitFor();
    await page.keyboard.press('Escape');

    for (const id of ['layout-debugger', 'overflow-scanner']) {
      await go(id);
      await tool('Move').click();
      await drag(part('#one'), 12, 14);
      await waitStyle('#one', 'translate', null);
      await button('Undo').click();
      await waitStyle('#one', 'translate', '');
    }
    assert.deepEqual(errors, []);
    assert.equal(await page.locator('.rk-crash').count(), 0);
  } finally {
    await page.close();
  }
}
