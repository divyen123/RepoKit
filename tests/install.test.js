import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { build as buildApp } from 'vite';
import config from '../vite.config.js';

const read = (path, encoding = 'utf8') => readFileSync(new URL(`../${path}`, import.meta.url), encoding);
const PLACEHOLDER = "{ version: 'dev', files: [] }";
const SITE = 'https://repokit.example';

describe('installing RepoKit as an app', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest'));

  it('has what Chrome and Edge need to offer it', () => {
    assert.deepEqual([manifest.name, manifest.start_url, manifest.display], ['RepoKit', '/', 'standalone']);
    assert.deepEqual(manifest.icons.filter((icon) => !icon.purpose).map((icon) => icon.sizes), ['192x192', '512x512']);
    for (const { src, sizes } of [...manifest.icons, { src: '/icons/apple-touch-icon.png', sizes: '180x180' }]) {
      const png = read(`public${src}`, null);
      assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src);
    }
  });

  it('is linked from the page, with the same colour', () => {
    const page = read('index.html');
    assert.match(page, /<link rel="manifest" href="%BASE_URL%manifest\.webmanifest"/);
    assert.match(page, /<link rel="apple-touch-icon" href="%BASE_URL%icons\/apple-touch-icon\.png"/);
    assert.ok(page.includes(`<meta name="theme-color" content="${manifest.theme_color}"`));
  });
});

describe('opening RepoKit without internet', () => {
  /** Runs sw.js with a pretend internet. `stores` holds the saved copies, like the browser's own storage. */
  function startWorker(version, { stores = new Map(), internet = { on: true, missing: '' } } = {}) {
    const listeners = {};
    const timers = [];
    const pathOf = (request) => new URL(request.url ?? request, SITE).pathname;
    const load = async (request) => {
      if (!internet.on) throw new TypeError('Failed to fetch');
      if (internet.slow) await new Promise(() => {});
      return { ok: pathOf(request) !== internet.missing, from: `internet, ${pathOf(request)}` };
    };
    const open = async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return {
        addAll: async (requests) => {
          const answers = await Promise.all(requests.map(async (request) => [pathOf(request), await load(request)]));
          if (answers.some(([, answer]) => !answer.ok)) throw new TypeError('Request failed');
          for (const [path] of answers) stores.get(name).set(path, { from: `${name}, ${path}` });
        },
      };
    };
    vm.runInNewContext(read('public/sw.js').replace(PLACEHOLDER, JSON.stringify({ version, files: ['/assets/app-1.js'] })), {
      URL,
      Request: class { constructor(path) { this.url = new URL(path, SITE).href; } },
      setTimeout: (done, ms, value) => { timers.push({ ms, end: () => done(value) }); },
      fetch: load,
      caches: {
        open,
        keys: async () => [...stores.keys()],
        delete: async (name) => stores.delete(name),
        match: async (request) => [...stores.values()].map((files) => files.get(pathOf(request))).find(Boolean),
      },
      self: {
        location: new URL(SITE),
        clients: { claim: async () => {} },
        addEventListener: (type, listener) => { listeners[type] = listener; },
      },
    });
    const run = async (type) => {
      let work;
      listeners[type]({ waitUntil: (promise) => { work = promise; } });
      await work;
    };
    /** Where the answer comes from, or undefined if the worker leaves the request alone. */
    const ask = async (path, { method = 'GET', mode = 'cors' } = {}) => {
      let answer;
      listeners.fetch({ request: { url: new URL(path, SITE).href, method, mode }, respondWith: (promise) => { answer = promise; } });
      return (await answer)?.from;
    };
    return { stores, internet, timers, run, ask, openPage: () => ask('/', { mode: 'navigate' }) };
  }

  it('saves its files on the first visit', async () => {
    const worker = startWorker('1');
    await worker.run('install');
    assert.deepEqual([...worker.stores.get('repokit-1').keys()], ['/', '/favicon.svg', '/assets/app-1.js']);
    worker.internet.on = false;
    assert.equal(await worker.openPage(), 'repokit-1, /');
    assert.equal(await worker.ask('/assets/app-1.js'), 'repokit-1, /assets/app-1.js');
  });

  it('waits a few seconds at most for a slow connection', async () => {
    const worker = startWorker('1');
    await worker.run('install');
    worker.internet.slow = true;
    const page = worker.openPage();
    await new Promise((done) => { setImmediate(done); });
    assert.deepEqual(worker.timers.map(({ ms }) => ms), [3000]);
    worker.timers[0].end();
    assert.equal(await page, 'repokit-1, /');
  });

  it('lets the browser explain a missing connection when nothing is saved', async () => {
    const worker = startWorker('1', { internet: { on: false } });
    await assert.rejects(worker.openPage(), /Failed to fetch/);
  });

  it('shows a new version at once when there is internet', async () => {
    const worker = startWorker('1');
    await worker.run('install');
    assert.equal(await worker.openPage(), 'internet, /');
    assert.equal(await worker.ask('/assets/app-2.js'), 'internet, /assets/app-2.js');
  });

  it('never touches answers from the server, other websites or anything that is sent', async () => {
    const worker = startWorker('1');
    await worker.run('install');
    assert.equal(await worker.ask('/api/projects'), undefined);
    assert.equal(await worker.ask('/api/health', { mode: 'navigate' }), undefined);
    assert.equal(await worker.ask('https://other.example/assets/app-1.js'), undefined);
    assert.equal(await worker.ask('/', { method: 'POST' }), undefined);
  });

  it('keeps the old files until every window with the old version is closed', async () => {
    const old = startWorker('1');
    await old.run('install');
    const next = startWorker('2', { stores: old.stores });
    await next.run('install');
    assert.deepEqual([...old.stores.keys()], ['repokit-1', 'repokit-2']);
    await next.run('activate');
    assert.deepEqual([...old.stores.keys()], ['repokit-2']);
  });

  it('tries again later if a file could not be saved', async () => {
    const worker = startWorker('1', { internet: { on: true, missing: '/assets/app-1.js' } });
    await assert.rejects(worker.run('install'));
    assert.equal(worker.stores.get('repokit-1').size, 0);
  });
});

describe('the list of files to save', () => {
  const { writeBundle } = config.plugins.flat().find((plugin) => plugin.name === 'list-files-for-offline');

  /** Pretends to build the given files and reads the list back from sw.js. */
  function build(t, { page = 'page', worker = read('public/sw.js'), assets = ['b.js', 'a.css'], bundle = {} } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'repokit-build-'));
    t.after(() => rmSync(dir, { recursive: true }));
    mkdirSync(join(dir, 'assets'));
    for (const name of assets) writeFileSync(join(dir, 'assets', name), '');
    for (const [name, text] of [['index.html', page], ['favicon.svg', ''], ['sw.js', worker]]) writeFileSync(join(dir, name), text);
    writeBundle({ dir }, bundle);
    return JSON.parse(readFileSync(join(dir, 'sw.js'), 'utf8').match(/BUILD = (.*);/)[1]);
  }

  it('names every built file, and changes its version with any of them', (t) => {
    const { version, files } = build(t);
    assert.deepEqual(files, ['/assets/a.css', '/assets/b.js']);
    assert.equal(build(t).version, version);
    assert.notEqual(build(t, { page: 'changed' }).version, version);
    assert.notEqual(build(t, { assets: ['b.js', 'a2.css'] }).version, version);
  });

  it('leaves out the 3D engine and the picture codecs', (t) => {
    const bundle = Object.fromEntries([['stage-1.js', 'D:\\repo\\node_modules\\three\\build\\three.webgpu.js'], ['encode-1.js', '/repo/node_modules/@jsquash/avif/encode.js'], ['app.js', '/repo/src/three/app.js']].map(([name, id]) => [`assets/${name}`, { fileName: `assets/${name}`, moduleIds: [id] }]));
    const { files } = build(t, { assets: ['stage-1.js', 'encode-1.js', 'app.js', 'avif_enc-1.wasm', 'basis_transcoder-1.wasm', 'draco_decoder-1.wasm'], bundle });
    assert.deepEqual(files, ['/assets/app.js']);
  });

  it('stops the build if sw.js has no place for it', (t) => {
    assert.throws(() => build(t, { worker: 'const BUILD = {};' }), /no place for the list/);
  });

  it('shares one offline rank table between the app and search worker and keeps 3D on demand', async (t) => {
    const { output } = await buildApp({ ...config, configFile: false, logLevel: 'warn', build: { ...config.build, write: false } });
    const assets = output.filter((file) => file.fileName.startsWith('assets/'));
    const bundle = Object.fromEntries(assets.map((file) => [file.fileName, file]));
    const { files } = build(t, { assets: assets.map((file) => file.fileName.slice('assets/'.length)), bundle });
    const tables = assets.filter((file) => /\/cl100k_base-.*\.json$/.test(file.fileName));
    assert.equal(tables.length, 1);
    const [table] = tables;
    assert.ok(files.includes('/' + table.fileName));
    assert.deepEqual(JSON.parse(table.source), (await import('js-tiktoken/ranks/cl100k_base')).default);

    const loader = assets.find((file) => file.isDynamicEntry && file.code.includes(table.fileName));
    const worker = assets.find((file) => /\/exactTokenizer-.*\.js$/.test(file.fileName));
    assert.ok(worker.source.includes(loader.fileName.slice('assets/'.length)));
    assert.ok(assets.some((file) => file.isEntry && file.dynamicImports.includes(loader.fileName)));
    const mongo = assets.find((file) => file.isDynamicEntry && /\/MongoWorkspace-.*\.js$/.test(file.fileName));
    const query = assets.find((file) => /\/query\.worker-.*\.js$/.test(file.fileName));
    assert.ok(files.includes('/' + mongo.fileName) && files.includes('/' + query.fileName));
    const initial = new Set(assets.filter((file) => file.isEntry));
    for (const file of initial) for (const path of file.imports) initial.add(bundle[path]);
    assert.ok(!initial.has(mongo));
    for (const file of initial) {
      assert.ok(files.includes('/' + file.fileName));
      assert.ok(!file.moduleIds.some((id) => /js-tiktoken|node_modules[\\/]three[\\/]/.test(id)));
    }
    for (const file of assets.filter((item) => item.type === 'chunk')) {
      assert.ok(Buffer.byteLength(file.code) <= 500_000, file.fileName);
      if (file.moduleIds.some((id) => /node_modules[\\/]three[\\/]/.test(id))) assert.ok(!files.includes('/' + file.fileName));
    }
  });
});
