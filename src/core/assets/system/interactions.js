export function interactionFiles(entries) {
  const data = JSON.stringify(entries);
  return {
    'tests/index.html': '<!doctype html><html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="./fixture.jsx"></script></body></html>',
    'tests/fixture.jsx': `import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as components from '../index';

function Example({ name }) {
  const Component = components[name];
  const [events, setEvents] = useState(0);
  const [disabled, setDisabled] = useState(true);
  const notify = () => setEvents(n => n + 1);
  return <section data-case={name} style={{display:'grid', justifyItems:'start', gap:16, padding:'96px 32px'}}>
    <button className="enable" onClick={() => setDisabled(false)}>Enable</button>
    <output>{events}</output>
    <Component size="compact" appearance="outline" state={disabled ? 'disabled' : 'default'} onAction={notify} onChange={notify} />
  </section>;
}

const names = ${JSON.stringify(entries.map(([name]) => name))};
createRoot(document.getElementById('root')).render(names.map(name => <Example key={name} name={name} />));
`,
    'tests/interactions.mjs': `import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, esbuild: { jsx: 'automatic' }, server: { host: '127.0.0.1', port: 0, open: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', err => { console.error(err.message); errors.push(err.message); });
  await page.goto(server.resolvedUrls.local[0] + 'tests/');
  for (const [name, type] of ${data}) {
    const card = page.locator('[data-case="' + name + '"]');
    await card.locator('[data-state="disabled"][aria-disabled="true"]').waitFor({ state: 'attached' });
    assert.equal(await card.locator('[data-size]').getAttribute('data-size'), 'compact', name);
    await card.locator('.enable').press('Enter');
    const active = card.locator('[data-state="default"]');
    await active.waitFor({ state: 'attached' });
    if (['button', 'card', 'pricing'].includes(type)) {
      await card.locator('button:not(.enable)').first().click();
      assert.equal(await card.locator('output').textContent(), '1', name);
    } else if (type === 'toggle' || type === 'input') {
      if (type === 'toggle') await active.click();
      else await card.locator('input').fill('42');
      assert.ok(Number(await card.locator('output').textContent()) >= 1, name);
    } else if (type === 'tabs') {
      const tabs = card.locator('[role="tab"]');
      await tabs.last().click();
      assert.equal(await tabs.last().getAttribute('aria-selected'), 'true', name);
    } else if (type === 'accordion') {
      const open = await active.evaluate(el => el.open);
      await active.locator('summary').click();
      assert.equal(await active.evaluate(el => el.open), !open, name);
    } else if (type === 'toast') {
      await active.locator('.dismiss').click();
      await active.waitFor({ state: 'detached' });
    } else if (type === 'tooltip') {
      await active.locator('button').press('Escape');
      assert.equal(await active.getAttribute('data-silent'), '', name);
    } else {
      assert.equal(await active.getAttribute('aria-busy'), 'false', name);
    }
    console.log('Passed', name);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
`,
  };
}
