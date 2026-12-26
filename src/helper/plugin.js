// RepoKit Helper for Vite. It works only while you develop: "vite build" leaves it out.
// Put this file next to vite.config.js, and add it there:
//
//   import repokitHelper from './repokit-helper.mjs';
//   export default defineConfig({ plugins: [repokitHelper()] });

const PAGE = '%PAGE%';
const WORKER = '%WORKER%';
const PAGE_PATH = '/__repokit/helper.js', WORKER_PATH = '/__repokit-worker.js';

export default function repokitHelper() {
  return {
    name: 'repokit-helper',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url || '').split('?')[0], code = path === PAGE_PATH ? PAGE : path === WORKER_PATH ? WORKER : null;
        if (!code) { next(); return; }
        response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/' });
        response.end(code);
      });
    },
    transformIndexHtml: () => [{ tag: 'script', attrs: { src: PAGE_PATH }, injectTo: 'head-prepend' }],
  };
}
