import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build, defineConfig } from 'vite';

// The 3D engine and the picture codecs weigh more than the rest of RepoKit together. They are loaded when the Asset
// Workbench needs them, and not saved in advance on every computer.
const HEAVY_CODE = /node_modules[\\/](?:three|@jsquash)[\\/]/, HEAVY_FILE = /^(?:avif_enc|basis_transcoder|draco_)/;

/** Writes the names of the built files into sw.js, which saves them so that RepoKit opens without internet. */
function listFilesForOffline() {
  return {
    name: 'list-files-for-offline',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      const heavy = new Set(Object.values(bundle).filter(({ moduleIds }) => moduleIds?.some((id) => HEAVY_CODE.test(id))).map(({ fileName }) => fileName.replace('assets/', '')));
      const files = readdirSync(join(dir, 'assets')).filter((name) => !heavy.has(name) && !HEAVY_FILE.test(name)).sort().map((name) => `/assets/${name}`);
      const version = createHash('sha256').update(files.join());
      for (const name of ['index.html', 'favicon.svg']) version.update(readFileSync(join(dir, name)));
      const path = join(dir, 'sw.js');
      const worker = readFileSync(path, 'utf8');
      const placeholder = "{ version: 'dev', files: [] }";
      if (!worker.includes(placeholder)) throw new Error('sw.js has no place for the list of files.');
      const build = JSON.stringify({ version: version.digest('hex').slice(0, 12), files });
      writeFileSync(path, worker.replace(placeholder, () => build));
    },
  };
}

// Code that runs in other pages, not in RepoKit itself. It is built on its own and comes along as text.
const FRAME_CODE = {
  // The helper inside of people's running apps.
  'virtual:repokit-helper': { folder: 'src/helper', page: 'page.js', worker: 'worker.js' },
  // What runs a page of a project in a closed frame.
  'virtual:repokit-runner': { folder: 'src/runner', page: 'page.js' },
  'virtual:repokit-react': { folder: 'src/runner', react: 'react.js' },
  'virtual:repokit-tailwind': { folder: 'src/runner', tailwind: 'tailwind.js' },
};

/** Makes `import { page, worker } from 'virtual:repokit-helper'` give code as text. */
export function bundleFrameCode() {
  const bundle = async (entry) => {
    const [{ output }] = await build({
      configFile: false, logLevel: 'error', publicDir: false,
      define: { 'process.env.NODE_ENV': '"production"' },
      build: { write: false, target: 'es2022', lib: { entry, formats: ['iife'], name: 'RepoKitFrame' } },
    });
    return output[0].code;
  };
  return {
    name: 'bundle-frame-code',
    resolveId: (id) => (id in FRAME_CODE ? `\0${id}` : null),
    async load(id) {
      const { folder, ...entries } = FRAME_CODE[id.slice(1)] || {};
      if (!folder) return null;
      const from = join(import.meta.dirname, folder);
      for (const name of readdirSync(from)) this.addWatchFile(join(from, name));
      const parts = await Promise.all(Object.entries(entries).map(async ([name, entry]) => `export const ${name} = ${JSON.stringify(await bundle(join(from, entry)))};`));
      return parts.join('\n');
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), bundleFrameCode(), listFilesForOffline()],
  worker: { format: 'es' },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: false,
      },
    },
  },
});
