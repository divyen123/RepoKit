import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width: 1520, height: 920 },
  reducedMotion: 'reduce',
  permissions: ['clipboard-read', 'clipboard-write'],
  acceptDownloads: true,
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const url = process.env.REPOKIT_URL || 'http://localhost:5173';

try {
  await page.goto(url);
  await page.getByRole('button', { name: 'Get Started' }).click();
  await page.getByRole('heading', { name: 'Choose a workspace module' }).waitFor();
  assert.equal(await page.getByRole('list', { name: 'RepoKit core modules' }).getByRole('listitem').count(), 4);
  await page.getByRole('button', { name: /Team \.env/ }).click();

  // Dropdowns open with an animation, and the three-dot menu on the database page is one of them
  await page.evaluate(() => {
    window.popIns = 0;
    document.addEventListener('transitionend', ({ target, propertyName, elapsedTime }) => {
      if (target.matches('.glide-select__menu') && propertyName === 'opacity' && elapsedTime > 0.15) window.popIns += 1;
    });
  });
  const switcher = page.getByRole('combobox', { name: 'Switch RepoKit module' });
  await switcher.click();
  await page.waitForFunction(() => window.popIns === 1);
  await page.getByRole('option', { name: /DB Schema/ }).click();
  await page.getByRole('button', { name: 'More schema options' }).click();
  await page.waitForFunction(() => window.popIns === 2);
  const schemaMenu = page.getByRole('menu', { name: 'More schema options' });
  assert.deepEqual(await schemaMenu.getByRole('menuitem').allInnerTexts(), ['Upload .sql', 'Copy Summary', 'Export Notes']);
  await schemaMenu.getByRole('menuitem', { name: 'Copy Summary' }).click();
  await schemaMenu.getByRole('menuitem', { name: 'Copied MD' }).waitFor();
  await page.keyboard.press('End');
  const [schemaNotes] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  assert.equal(schemaNotes.suggestedFilename(), 'repokit-schema-notes.json');
  await schemaMenu.waitFor({ state: 'detached' });

  await switcher.click();
  await page.getByRole('option', { name: /Repository Hub/ }).click();
  await page.getByRole('button', { name: 'Try Demo Project' }).click();

  // Verify grouped IDE sidebar with 9 modules
  const nav = page.getByRole('navigation', { name: 'Workspace workflow' });
  await nav.waitFor();
  assert.equal(await nav.getByRole('tab').count(), 9);
  assert.ok(await nav.getByText('Project', { exact: true }).isVisible());
  assert.ok(await nav.getByText('Explore', { exact: true }).isVisible());
  assert.ok(await nav.getByText('Context', { exact: true }).isVisible());
  assert.ok(await nav.getByText('Agents', { exact: true }).isVisible());

  // Test sidebar collapse & expand
  await page.getByRole('button', { name: 'Collapse sidebar navigation' }).click();
  await page.getByRole('button', { name: 'Expand sidebar navigation' }).click();

  // Needs Attention (default landing tab), then search with Ctrl+K
  await page.getByRole('heading', { name: 'Needs Attention' }).first().waitFor();
  assert.equal(await nav.getByRole('tab', { name: /Needs Attention/ }).getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search everything' }).fill('context packer');
  await page.keyboard.press('Enter');

  // 1. Context Packer
  await page.getByRole('heading', { name: 'Context Packer' }).waitFor();
  await page.getByRole('button', { name: 'Ignore', exact: true }).click();
  await page.getByRole('textbox', { name: 'Add ignore pattern' }).fill('sample-ignored-file.txt');
  await page.getByRole('textbox', { name: 'Add ignore pattern' }).press('Enter');
  await page.getByText('sample-ignored-file.txt', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('button', { name: 'Ignore', exact: true }).click();
  await page.getByRole('tabpanel').locator('summary', { hasText: 'Advanced Options' }).click();
  await page.getByText(/Exact tokens/).click();
  await page.getByText('cl100k_base', { exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Copy Bundle' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();

  // 2. Repository DNA (auto overview, folder graph, list switch)
  await nav.getByRole('tab', { name: 'Repository DNA' }).click();
  await page.getByRole('heading', { name: 'Repository DNA' }).waitFor();
  await page.getByText('React', { exact: true }).first().waitFor();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.getByLabel('Dependency list').waitFor();
  await page.getByRole('button', { name: 'Graph', exact: true }).click();

  // 3. Change Impact (click single file -> auto runs impact analysis)
  await nav.getByRole('tab', { name: 'Change Impact' }).click();
  await page.getByRole('heading', { name: 'Change Impact' }).waitFor();
  await page.getByRole('button', { name: /src\/utils\/storage\.js/ }).click();
  await page.getByRole('button', { name: 'Generate Fix Context' }).waitFor();
  assert.match(await page.getByRole('tabpanel').innerText(), /potential impact/i);

  // 4. AI Readiness (auto runs audit when opened)
  await nav.getByRole('tab', { name: 'AI Readiness' }).click();
  await page.getByRole('heading', { name: 'AI Readiness' }).waitFor();
  await page.getByText(/Top Improvements/).waitFor();
  await page.getByRole('button', { name: 'View Details' }).click();
  await page.getByText('Category Breakdown').waitFor();
  await page.getByRole('button', { name: 'Hide Details' }).click();

  // 5. Smart Context (single task -> Generate Context)
  await nav.getByRole('tab', { name: 'Smart Context' }).click();
  await page.getByRole('heading', { name: 'Smart Context' }).waitFor();
  await page.getByLabel('Development task').fill('storage tasks');
  await page.getByRole('button', { name: 'Generate Context' }).click();
  await page.getByRole('tabpanel').getByText(/src\/utils\/storage\.js/).first().waitFor();

  // 6. AGENTS.md Studio (auto draft + Rendered/Raw preview)
  await nav.getByRole('tab', { name: 'AGENTS.md Studio' }).click();
  await page.getByRole('heading', { name: 'AGENTS.md Studio' }).waitFor();
  await page.getByLabel('Rendered Markdown preview').waitFor();
  await page.getByRole('button', { name: 'Copy AGENTS.md' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();

  // 7. MCP Studio (template-first + import existing + inline validation)
  await nav.getByRole('tab', { name: 'MCP Studio' }).click();
  await page.getByRole('heading', { name: 'MCP Studio' }).waitFor();
  await page.getByRole('button', { name: 'Import Existing' }).click();
  await page.getByText(/warning\(s\)/).waitFor();
  await page.getByRole('button', { name: /Filesystem/ }).click();
  await page.getByRole('button', { name: /GitHub/ }).click();
  for (const label of ['Environment variable name', 'Environment variable value']) {
    const field = page.getByLabel(label).last();
    assert.match(await field.inputValue(), /GITHUB/);
    assert.ok(await field.evaluate((input) => input.clientWidth > 100 && input.scrollWidth <= input.clientWidth), `${label} is cut off`);
  }
  const serverCard = (name) => page.getByRole('article').filter({ has: page.getByRole('button', { name: `Remove server ${name}`, exact: true }) });
  await serverCard('local-files').getByRole('button', { name: './src' }).waitFor();
  assert.equal(await serverCard('github').getByText('Add folder:').count(), 0, 'GitHub does not take folders');
  await page.getByRole('button', { name: 'Copy JSON' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();

  // 8. Agent Handoff (auto HANDOFF.md, no .env leak, Next Agent Task, ZIP + MD export)
  await nav.getByRole('tab', { name: 'Agent Handoff' }).click();
  await page.getByRole('heading', { name: 'Agent Handoff Studio' }).waitFor();
  await page.getByText(/Draft ready/).waitFor();
  const handoffPreview = page.getByRole('tabpanel').getByLabel('Rendered Markdown preview');
  await handoffPreview.waitFor();
  const initialMd = await handoffPreview.innerText();
  assert.match(initialMd, /Project Handoff/);
  assert.match(initialMd, /task-tracker/);
  assert.doesNotMatch(initialMd, /sk-test-fake/);

  await page.locator('summary', { hasText: 'Next Agent Task' }).click();
  await page.getByRole('combobox', { name: 'Destination agent' }).click();
  await page.getByRole('option', { name: 'Cursor', exact: true }).click();
  await page.getByLabel(/Next task/).fill('Improve mobile layout and add tests for storage');
  await page.getByRole('button', { name: 'Copy HANDOFF.md' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();

  // Advanced Options + report import + ZIP export/re-import
  await page.getByRole('tabpanel').locator('summary', { hasText: 'Advanced Options' }).click();
  await page.locator('summary', { hasText: /Detailed task tracking/ }).click();
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.getByLabel('Task title').fill('Review the next change');
  await page.getByRole('button', { name: 'More Options' }).click();
  await page.getByRole('menuitem', { name: 'Import agent report' }).click();
  await page.getByLabel('Paste report or JSON').fill('# Tests\n- Tests passed\n# Pending tasks\n- Update docs');
  await page.getByRole('button', { name: 'Preview import' }).click();
  await page.getByRole('button', { name: 'Add extracted items' }).click();
  await page.getByRole('button', { name: 'More Options' }).click();
  const zipPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export ZIP package' }).click();
  const zipDownload = await zipPromise;
  const zip = await JSZip.loadAsync(await readFile(await zipDownload.path()));
  const json = await zip.file('repokit-handoff/handoff.json').async('string');
  assert.equal(JSON.parse(json).tasks.length, 2);

  // Direct HANDOFF.md download
  const mdPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download HANDOFF.md' }).click();
  assert.equal((await mdPromise).suggestedFilename(), 'HANDOFF.md');

  // Theme toggle check (dark -> light -> dark)
  const themeBtn = page.getByRole('button', { name: /Switch to (dark|light) theme/ });
  await themeBtn.click();
  await themeBtn.click();

  // Keyboard navigation inside vertical sidebar
  await nav.getByRole('tab', { name: 'Repository DNA' }).focus();
  await page.keyboard.press('End');
  assert.equal(await nav.getByRole('tab', { name: 'Agent Handoff' }).getAttribute('aria-selected'), 'true');

  // Narrow-screen drawer & Editor/Preview switch
  await page.setViewportSize({ width: 760, height: 900 });
  const viewSwitch = page.getByRole('tabpanel').getByRole('group', { name: 'Workspace view' });
  await viewSwitch.getByRole('button', { name: 'Preview' }).click();
  await handoffPreview.waitFor({ state: 'visible' });
  await viewSwitch.getByRole('button', { name: 'Editor' }).click();
  await page.getByRole('button', { name: 'Toggle module navigation' }).click();
  await nav.getByRole('tab', { name: 'Context Packer' }).click();
  await page.getByRole('group', { name: 'Packer pane' }).getByRole('button', { name: 'Preview' }).click();

  // Drop a real folder on the page, as from the file manager. RepoKit asks, then opens it in place of the demo.
  await page.setViewportSize({ width: 1520, height: 920 });
  const temp = await mkdtemp(join(tmpdir(), 'repokit-'));
  try {
    const folder = join(temp, 'dropped-app');
    await mkdir(join(folder, 'node_modules'), { recursive: true });
    await writeFile(join(folder, 'index.js'), 'export default 1;\n');
    await writeFile(join(folder, 'node_modules', 'skipped.js'), 'export default 2;\n');
    const cdp = await context.newCDPSession(page);
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await cdp.send('Input.dispatchDragEvent', { type, x: 700, y: 500, data: { items: [], files: [folder], dragOperationsMask: 1 } });
    }
    const question = page.getByRole('dialog', { name: 'Open “dropped-app”?' });
    await question.getByText(/Nothing is uploaded\./).waitFor();
    await question.getByRole('button', { name: 'Open', exact: true }).click();
    await page.getByRole('contentinfo').getByText('dropped-app').waitFor();
    await page.getByRole('contentinfo').getByText(/^1 eligible file/).waitFor();
  } finally {
    await rm(temp, { recursive: true, force: true });
  }

  assert.deepEqual(errors, []);
  console.log('Browser workflow passed: all 9 simplified modules, animated dropdowns, search, grouped sidebar, auto-analysis, dark/light themes, keyboard nav, clipboard, downloads, ZIP export, narrow viewport, and a dropped folder.');
} finally {
  await browser.close();
}
