import { createSite, siteRoot } from './build.js';
import { createDisk } from './disk.js';
import { lockedVersions, withPackages } from './packages.js';
import { looseJson } from './resolve.js';

// Prepares pages away from the screen, so RepoKit stays quick while hundreds of files are read. The files themselves stay with the
// page of RepoKit: this worker asks for each one that it needs.

const questions = new Map(), sites = new Map(), disks = new Map();
let next = 1;
const ask = (message) => new Promise((resolve, reject) => { const id = next++; questions.set(id, { resolve, reject }); postMessage({ ...message, ask: id }); });
let read = 0;
const noteRead = () => { read += 1; if (read % 10 === 0) postMessage({ type: 'read', count: read }); };
let disk, runApp;
const source = { list: (folder) => ask({ type: 'list', folder }), blob: (path) => { noteRead(); return ask({ type: 'blob', path }); } };
// Only the separately approved package lookup can request anything outside the folder.
const get = (url) => fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });

async function siteOf(path) {
  const root = await siteRoot(disk, path);
  if (!disks.has(root)) disks.set(root, withPackages(disk, root, { get, onRead: noteRead }));
  if (!sites.has(root)) sites.set(root, createSite({ disk: disks.get(root), path, runApp }));
  return sites.get(root);
}
/** Lets a site have packages from the internet. It is prepared anew, now that they can be found. */
async function addPackages(path, packages) {
  await siteOf(path);
  const root = await siteRoot(disk, path), lock = `${root ? `${root}/` : ''}package-lock.json`;
  disks.get(root).add(packages, (await disk.isFile(lock)) ? lockedVersions(looseJson(await disk.text(lock))) : {});
  sites.delete(root);
}

self.onmessage = async ({ data }) => {
  if (data.type === 'init') { disk = createDisk(source, data.options); runApp = data.options.runApp; return; }
  if (data.type === 'answer') { const question = questions.get(data.ask); questions.delete(data.ask); if (data.error) question?.reject(data.tooLarge ? new RangeError(data.error) : new Error(data.error)); else question?.resolve(data.value); return; }
  try {
    if (!runApp && data.type !== 'open') throw new Error('Start the app to load packages.');
    if (data.type === 'packages') { await addPackages(data.path, data.packages); postMessage({ type: 'done', id: data.id }); return; }
    const site = await siteOf(data.path), value = data.type === 'open' ? await site.open(data.path, data.run) : await site.more(data.name, data.from, data.run);
    postMessage({ type: 'done', id: data.id, value });
  } catch (error) { postMessage({ type: 'done', id: data.id, error: String(error?.message || error) }); }
};
