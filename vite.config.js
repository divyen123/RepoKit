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

/** Makes `import { page, worker } from 'virtual:repokit-helper'` give the helper that runs inside of other apps, as text. */
function bundleHelper() {
  const NAME = 'virtual:repokit-helper', folder = join(import.meta.dirname, 'src/helper');
  const bundle = async (entry) => {
    const [{ output }] = await build({
      configFile: false, logLevel: 'error', publicDir: false,
      define: { 'process.env.NODE_ENV': '"production"' },
      build: { write: false, target: 'es2022', lib: { entry: join(folder, entry), formats: ['iife'], name: 'RepoKitHelper' } },
    });
    return output[0].code;
  };
  return {
    name: 'bundle-helper',
    resolveId: (id) => (id === NAME ? `\0${NAME}` : null),
    async load(id) {
      if (id !== `\0${NAME}`) return null;
      for (const name of readdirSync(folder)) this.addWatchFile(join(folder, name));
      const [page, worker] = await Promise.all(['page.js', 'worker.js'].map(bundle));
      return `export const page = ${JSON.stringify(page)};\nexport const worker = ${JSON.stringify(worker)};`;
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), bundleHelper(), listFilesForOffline()],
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
