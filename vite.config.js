import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** Writes the names of the built files into sw.js, which saves them so that RepoKit opens without internet. */
function listFilesForOffline() {
  return {
    name: 'list-files-for-offline',
    apply: 'build',
    writeBundle({ dir }) {
      const files = readdirSync(join(dir, 'assets')).sort().map((name) => `/assets/${name}`);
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

export default defineConfig({
  plugins: [react(), tailwindcss(), listFilesForOffline()],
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
