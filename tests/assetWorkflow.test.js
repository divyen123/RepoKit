import { parse } from '@babel/parser';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { build } from 'vite';
import { PRESETS, STATES } from '../src/core/assets/components/catalog.js';
import { designFor, updateDesign } from '../src/core/assets/components/design.js';
import { projectStyles } from '../src/core/assets/workflow/conventions.js';
import { contrastIssue } from '../src/core/assets/workflow/readability.js';
import { issuesFor, previewPosition, screensFor, testReport } from '../src/core/assets/workflow/screens.js';
import { workbenchSnapshot } from '../src/core/assets/workflow/snapshot.js';
import { emptyPage, fresh, mainOf, pageExtras, toHtml } from '../src/core/page/tree.js';
import { writePage } from '../src/core/page/writePage.js';

const designOf = (type) => designFor(PRESETS.find((preset) => preset.type === type));
function pageWith(...parts) {
  const tree = emptyPage();
  mainOf(tree).children[0].children = parts;
  return tree;
}
const exportPage = (tree, format) => writePage({
  tree, title: 'Sample', path: 'src/Sample.' + format, format, page: { url: '' },
});

describe('Asset Workbench handoffs', () => {
  it('builds a scoped, scriptless snapshot of every preset and state', () => {
    for (const preset of PRESETS) {
      const design = designFor(preset);
      for (const state of STATES) {
        const { node, page } = workbenchSnapshot({ design, state });
        assert.equal(node.attrs['data-state'], state);
        assert.equal(node.attrs['aria-disabled'], String(['loading', 'disabled'].includes(state)));
        assert.ok(node.sheet.includes('.' + node.attrs.class));
        assert.ok(page.html.includes(toHtml(node)));
        assert.doesNotMatch(page.html, /<script| on\w+=|\[object Object\]|\bundefined\b/);
        if (state === 'default') parse(exportPage(pageWith(node), 'jsx'), { sourceType: 'module', plugins: ['jsx'] });
      }
    }
  });

  it('keeps edited state captions and treats labels as text in all four page formats', () => {
    const design = updateDesign(designOf('button'), 'success', { label: '{{value}} & <script>hello</script>' });
    const { node, page } = workbenchSnapshot({ design, state: 'success' });
    assert.match(page.html, /success-label[^>]*>{{value}} &amp; &lt;script/);
    const tree = pageWith(node);
    for (const format of ['html', 'vue', 'svelte', 'jsx']) {
      const code = exportPage(tree, format);
      assert.match(code, /data-state="success"/);
      assert.match(code, /<style>/);
      assert.doesNotMatch(code, /data-rk/);
      if (format === 'jsx') parse(code, { sourceType: 'module', plugins: ['jsx'] });
      else assert.doesNotMatch(code, /<script/);
      if (format === 'vue' || format === 'svelte') assert.match(code, /&#123;&#123;value&#125;&#125;/);
    }
  });

  it('keeps local IDs paired when duplicating a part and includes styles only while in use', () => {
    for (const type of ['tabs', 'tooltip']) {
      const { node } = workbenchSnapshot({ design: designOf(type), state: 'hover' });
      const copy = fresh(node), tree = pageWith(node, copy);
      assert.notEqual(copy.workbenchId, node.workbenchId);
      const content = toHtml(copy);
      assert.ok(!content.includes(node.workbenchId + '-'));
      const ids = [...content.matchAll(/aria-(?:controls|labelledby|describedby)="([^"]+)"/g)];
      assert.ok(ids.length);
      for (const [, id] of ids) assert.ok(content.includes(` id="${id}"`));
      assert.equal(pageExtras(tree).css, node.sheet);
      assert.equal(pageExtras(pageWith()).css, '');
      assert.equal(exportPage(tree, 'html').split(node.sheet).length, 2);
    }
  });

  it('keeps picture URLs local and exports clean filenames for optimised pictures, SVGs and models', () => {
    const blob = new Blob(['file']), src = 'blob:preview', alt = 'Rock & roll "{hello}"';
    for (const ext of ['svg', 'webp', 'glb']) {
      const name = '../my picture.' + ext, poster = ext === 'glb' ? new Blob(['image']) : null;
      const { page, node } = workbenchSnapshot({ name, media: { src, name, blob, poster, alt } });
      assert.ok(page.html.includes(src));
      const tree = pageWith(node, fresh(node)), { files } = pageExtras(tree);
      assert.equal(files.size, poster ? 2 : 1);
      assert.ok([...files.values()].includes(blob));
      if (poster) assert.ok([...files.values()].includes(poster));
      for (const format of ['html', 'vue', 'svelte', 'jsx']) {
        const code = exportPage(tree, format);
        assert.doesNotMatch(code, /blob:preview/);
        for (const file of files.keys()) {
          assert.match(file, /^[\w-]+\.(svg|webp|glb|png)$/);
          assert.ok(code.includes(file));
        }
        if (format === 'jsx') parse(code, { sourceType: 'module', plugins: ['jsx'] });
        if (format === 'svelte') assert.doesNotMatch(code, /\{hello\}/);
        if (poster && format !== 'html') assert.match(code, /new URL\("\.\/[^"]+\.glb", import\.meta\.url\)\.href/);
        if (poster && format === 'vue') assert.match(code, /:href="[\w]+"/);
      }
    }
  });

  it('builds an exported React page with a binary GLB download and poster in Vite', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'repokit-workbench-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const name = 'model.glb', poster = new Blob([Uint8Array.of(137, 80, 78, 71)]);
    const bytes = Uint8Array.of(103, 108, 84, 70, 2, 0, 0, 0, 12, 0, 0, 0);
    const { node } = workbenchSnapshot({ name, media: { name, alt: 'Model', src: 'blob:preview', blob: new Blob([bytes]), poster } });
    const tree = pageWith(node), entry = join(root, 'Sample.jsx');
    await writeFile(entry, exportPage(tree, 'jsx'));
    for (const [filename, blob] of pageExtras(tree).files) await writeFile(join(root, filename), new Uint8Array(await blob.arrayBuffer()));
    const [bundle] = await build({
      root, configFile: false, logLevel: 'silent',
      build: { lib: { entry, formats: ['es'], fileName: 'sample' }, write: false, rollupOptions: { external: ['react', 'react/jsx-runtime'] } },
    });
    assert.ok(bundle.output[0].code.includes(Buffer.from(bytes).toString('base64')));
  });
});

describe('Responsive testing and project suggestions', () => {
  it('checks normal and large text separately and offers a local colour edit for low contrast', () => {
    const sample = { id: 'b7', text: 'Continue', size: 16, weight: 400, ink: [140, 140, 140], paper: [255, 255, 255] };
    const finding = contrastIssue(sample);
    assert.match(finding.detail, /4\.5:1/);
    assert.equal(finding.fixes[0].edits[0].target, sample.id);
    assert.equal(contrastIssue({ ...sample, size: 24 }), null);
    assert.equal(contrastIssue({ ...sample, size: 19, weight: 700 }), null);
    assert.equal(contrastIssue({ ...sample, paper: null }), null);
    assert.equal(contrastIssue({ ...sample, ink: [0, 0, 0] }), null);
    assert.match(issuesFor({ found: [], contrast: [finding] })[0].text, /Low text contrast/);
  });

  it('uses the scanner widths, associates the right element and copies measurements at actual scale', () => {
    assert.deepEqual(screensFor().map(({ width }) => width), [390, 673, 820, 1440]);
    const screen = screensFor(320).at(-1);
    const scan = { width: 320, pageWidth: 330, boxWidth: 16, boxHeight: 18, left: 0, top: 0,
      found: [{ kind: 'tap', id: 'b3', box: { width: 16, height: 18 } }], missingName: true };
    assert.equal(issuesFor(scan)[0].part, 'b3');
    assert.equal(issuesFor(scan).length, 3);
    assert.match(testReport('Buy', [screen], { custom: scan }), /Custom \(320px\).*16 × 18px\n- Too small for a finger/);
    assert.match(previewPosition({ width: 32, height: 66 }, scan).transform, /scale\(0\.5\)/);
    assert.deepEqual(issuesFor({ ...scan, pageWidth: 320, found: [], missingName: false }), []);
  });

  it('prefers named project variables, reads only supported literals and respects token limits', () => {
    const styles = projectStyles({
      'src/base.css': { content: '.a{background:#abc;border-radius:9px}.b{background:#abc;border-radius:9px}' },
      'src/tokens.scss': '/* --brand:#fff; */ :root{--primary:#F72; --space:.25rem; --duration:.2s; --text-base:1rem}',
      'code.jsx': 'body{--brand:#aaa}', 'vendor/dist.css': ':root{--radius:12px}',
    });
    assert.deepEqual(Object.fromEntries(styles.map(({ key, value }) => [key, value])),
      { brand: '#ff7722', radius: 9, space: 4, size: 16, duration: 200 });
    assert.equal(styles[0].path, 'src/tokens.scss');
    assert.deepEqual(projectStyles({ 'a.css': '.a{background:#fff; --brand:var(--red); --radius:25px; font-size:12px; --spacing:10px; --duration:300px}' }), []);
    assert.deepEqual(projectStyles(null), []);
  });
});
