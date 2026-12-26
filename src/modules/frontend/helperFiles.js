import { page, worker } from 'virtual:repokit-helper';
import background from '../../helper/extension.js?raw';
import plugin from '../../helper/plugin.js?raw';

// The helper as files for the developer. `home` is the address of this RepoKit: only it may talk to the helper.

const pageFor = (home, workerPath = '') => page.replaceAll('%REPOKIT_HOME%', () => home).replaceAll('%REPOKIT_WORKER%', () => workerPath);
const asText = (code) => JSON.stringify(code).replace(/\u2028|\u2029/g, (mark) => `\\u${mark.charCodeAt(0).toString(16)}`);

/** The helper inside of an HTML page, for the examples. */
export const helperTag = (home) => `<script>${pageFor(home).replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script>`;

export const pluginFile = (home) => plugin.replace("'%PAGE%'", () => asText(pageFor(home, '/__repokit-worker.js'))).replace("'%WORKER%'", () => asText(worker));

const HERE = ['http://localhost/*', 'http://127.0.0.1/*', 'http://*.localhost/*', 'http://*.test/*'];
const manifest = {
  manifest_version: 3, name: 'RepoKit Helper', version: '1.0.0', minimum_chrome_version: '111',
  description: 'Slows down, reorders and breaks requests in the app you develop, and writes bug reports. Nothing leaves the tab.',
  permissions: ['activeTab', 'scripting'],
  background: { service_worker: 'background.js' },
  action: { default_title: 'Start the RepoKit Helper in this tab' },
  content_scripts: [{ matches: HERE, js: ['helper.js'], run_at: 'document_start', world: 'MAIN', all_frames: true }],
};
export async function extensionZip(home) {
  const { default: JSZip } = await import('jszip'), zip = new JSZip(), folder = zip.folder('repokit-helper');
  for (const [name, content] of Object.entries({ 'manifest.json': JSON.stringify(manifest, null, 2), 'helper.js': pageFor(home), 'background.js': background })) folder.file(name, content);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
