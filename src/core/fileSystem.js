import {
  MAX_FILE_BYTES,
  getBasename,
  getExtension,
  isBinaryExtension,
  isSensitiveFilename,
  normalizeRelPath,
  shouldIgnorePath,
} from './ignoreRules.js';
import { diskOfFiles } from './run/disk.js';
import { scanTextForSecrets } from './secretLinter.js';
import { estimateTokens } from './tokenEstimator.js';

export function supportsDirectoryPicker() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

/** What was skipped while reading a project. `unread` keeps [path, size], so a scope check can still notice a change. */
const newLoadStats = (totalSeen = 0) => ({ totalSeen, ignoredCount: 0, skippedTooLarge: 0, skippedBinary: 0, unread: [] });

function readAllDirectoryEntries(dirReader) {
  // Chrome returns at most 100 entries per readEntries() call, so loop until empty.
  return new Promise((resolve, reject) => {
    const entries = [];
    const readBatch = () => {
      dirReader.readEntries(
        (batch) => {
          if (!batch || batch.length === 0) {
            resolve(entries);
          } else {
            entries.push(...batch);
            readBatch();
          }
        },
        (err) => reject(err),
      );
    };
    readBatch();
  });
}

// A folder comes from the writable picker (a handle) or from a drop (an entry). `inside` returns [name, node] pairs.
const HANDLES = {
  isFolder: (handle) => handle.kind === 'directory',
  inside: async (handle) => {
    const pairs = [];
    for await (const pair of handle.entries()) pairs.push(pair);
    return pairs;
  },
  open: (handle) => handle.getFile(),
};
const ENTRIES = {
  isFolder: (entry) => entry.isDirectory,
  inside: async (entry) => (await readAllDirectoryEntries(entry.createReader())).map((child) => [child.name, child]),
  open: (entry) => new Promise((resolve, reject) => { entry.file(resolve, reject); }),
};

/**
 * Lists every file without opening any, looking inside several folders at once.
 * Skips ignored folders BEFORE looking inside.
 */
async function listFiles({ isFolder, inside, open }, roots, ignorePatterns, onProgress) {
  const loadStats = newLoadStats();
  async function walk(pairs, prefix) {
    const found = await Promise.all(pairs.map(async ([name, node]) => {
      const relPath = normalizeRelPath(prefix ? `${prefix}/${name}` : name);
      if (!isFolder(node)) loadStats.totalSeen++;
      if (shouldIgnorePath(relPath, ignorePatterns)) {
        loadStats.ignoredCount++;
        return [];
      }
      if (!isFolder(node)) return [{ relPath, ignorePatterns, open: () => open(node) }];
      let children;
      try {
        children = await inside(node);
      } catch {
        loadStats.unread.push([relPath, -1]);
        return [];
      }
      onProgress?.(loadStats.totalSeen);
      return walk(children, relPath);
    }));
    return found.flat();
  }
  return { candidates: await walk(roots, ''), loadStats };
}

/** Lists the files of a folder opened with the writable folder picker. */
export async function collectFromDirectoryHandle(dirHandle, ignorePatterns, onProgress) {
  const found = await listFiles(HANDLES, await HANDLES.inside(dirHandle), ignorePatterns, onProgress);
  return { repoName: dirHandle.name || 'local-repo', ...found };
}

/** A file out of a .zip is unpacked only when somebody needs its contents. */
const opened = (file) => (file?.unpack ? file.unpack() : file);

function unpack(entry) {
  if (entry._data?.uncompressedSize > MAX_FILE_BYTES) throw new RangeError(entry.name + ' exceeds the 500 KB limit.');
  // Check the actual output too. The length advertised in a ZIP directory can be wrong.
  return new Promise((resolve, reject) => {
    const chunks = [], stream = entry.internalStream('uint8array');
    let size = 0;
    stream.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_FILE_BYTES) {
        stream.pause();
        reject(new RangeError(entry.name + ' exceeds the 500 KB limit.'));
      } else chunks.push(chunk);
    }).on('error', reject).on('end', () => resolve(new Blob(chunks))).resume();
  });
}

/** The .zip file in a drop, or null. A project that comes as one is opened like its folder. */
export const zipIn = ({ name, count, entries, files }) => (count === 1 && /\.zip$/i.test(name) && !entries[0]?.isDirectory ? (entries[0] ? ENTRIES.open(entries[0]) : files[0]) : null);

/** Everything in a .zip file, as if it had been chosen file by file. */
export async function filesInZip(file) {
  const { default: JSZip } = await import('jszip');
  let zip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new Error(`“${file.name}” could not be unpacked. The file may be damaged or have a password.`); }
  const all = Object.values(zip.files).filter(({ dir, name, unsafeOriginalName }) =>
    !dir && !/^__MACOSX\//.test(name) && !/(?:^|\/)\.\.(?:\/|$)|^\/|[\\:\0]/.test(unsafeOriginalName || name));
  const top = `${all[0]?.name.split('/')[0]}/`;
  // Most archives hold one folder with everything in it. The others get one with the name of the archive.
  const home = all.every(({ name }) => name.startsWith(top)) ? '' : `${file.name.replace(/\.zip$/i, '')}/`;
  return all.map((entry) => ({
    name: getBasename(entry.name), webkitRelativePath: home + entry.name, size: entry._data?.uncompressedSize,
    unpack: () => isBinaryExtension(entry.name) ? entry.async('blob') : unpack(entry),
  }));
}

/** Lists the files chosen with the normal folder picker. */
export function collectFromFileList(fileList, ignorePatterns) {
  const all = Array.from(fileList || []);
  const loadStats = newLoadStats(all.length);
  const candidates = [];
  let repoName = '';
  for (const file of all) {
    const path = normalizeRelPath(file.webkitRelativePath || file.name);
    const slash = path.indexOf('/');
    if (slash > 0) repoName ||= path.slice(0, slash);
    const relPath = path.slice(slash + 1);
    if (shouldIgnorePath(relPath, ignorePatterns)) loadStats.ignoredCount++;
    else candidates.push({ relPath, ignorePatterns, size: file.size, open: () => opened(file) });
  }
  return { repoName: repoName || 'local-repo', candidates, loadStats };
}

/**
 * Takes what was dropped out of a drop event, or returns null if the browser can't read it.
 * Call it inside the event, before any `await`: the browser empties `dataTransfer` when the event ends.
 */
export function readDrop(dataTransfer) {
  const entries = Array.from(dataTransfer?.items || [])
    .map((item) => (item.kind === 'file' ? item.webkitGetAsEntry?.() : null))
    .filter(Boolean);
  // Browsers without webkitGetAsEntry, and files that are not on disk, such as email attachments.
  const files = entries.length > 0 ? [] : Array.from(dataTransfer?.files || []);
  const [first] = entries.length > 0 ? entries : files;
  const count = entries.length + files.length;
  if (!first) return null;
  return { name: count === 1 ? first.name : '', count, isFolder: count === 1 && Boolean(first.isDirectory), entries, files };
}

/** Lists the files of something taken with readDrop(). A single folder is the project; anything else is put in one. */
export async function collectFromDrop({ name, isFolder, entries, files }, ignorePatterns, onProgress) {
  if (files.length > 0) return { ...collectFromFileList(files, ignorePatterns), repoName: 'dropped-files' };
  const roots = isFolder ? await ENTRIES.inside(entries[0]) : entries.map((entry) => [entry.name, entry]);
  return { repoName: isFolder ? name : 'dropped-files', ...(await listFiles(ENTRIES, roots, ignorePatterns, onProgress)) };
}

/** Lists the files of a project where it came from: a writable folder, chosen files, or a drop. */
export const collectFrom = ({ handle, picked, drop }, ignorePatterns, onProgress) => (handle ? collectFromDirectoryHandle(handle, ignorePatterns, onProgress) : picked ? collectFromFileList(picked, ignorePatterns) : collectFromDrop(drop, ignorePatterns, onProgress));

/**
 * Every file of an opened project as it is on disk, also pictures, fonts and packages: { list(folder), blob(path) }, see run/disk.js.
 * Nothing is read before somebody asks for it, and nothing is kept.
 */
export function openDisk({ handle, picked, drop }) {
  const loose = picked || (drop?.files.length ? drop.files : null);
  if (loose) {
    let disk = null;
    // A folder with packages has tens of thousands of files, so they are sorted only when a page is opened.
    const sorted = () => (disk ??= diskOfFiles(Object.fromEntries(loose.map((file) => { const path = normalizeRelPath(file.webkitRelativePath || file.name); return [path.slice(path.indexOf('/') + 1), file]; }))));
    return { list: async (folder) => sorted().list(folder), blob: async (path) => opened(await sorted().blob(path)) };
  }
  const kind = handle ? HANDLES : ENTRIES, folders = new Map();
  const top = async () => (handle ? HANDLES.inside(handle) : drop.isFolder ? ENTRIES.inside(drop.entries[0]) : drop.entries.map((entry) => [entry.name, entry]));
  const look = (folder) => {
    if (!folders.has(folder)) folders.set(folder, (async () => { const node = folder ? await nodeAt(folder) : null; return folder && !(node && kind.isFolder(node)) ? null : new Map(folder ? await kind.inside(node) : await top()); })());
    return folders.get(folder);
  };
  const nodeAt = async (path) => { const cut = path.lastIndexOf('/'); return (await look(cut < 0 ? '' : path.slice(0, cut)))?.get(path.slice(cut + 1)); };
  return {
    list: async (folder) => { const found = await look(folder); return found && [...found].map(([name, node]) => [name, kind.isFolder(node)]); },
    blob: async (path) => { const node = await nodeAt(path); return node && !kind.isFolder(node) ? kind.open(node) : null; },
  };
}

/** Says why a folder that could be read still has nothing to show. */
export function nothingToOpen(name, { totalSeen, ignoredCount }) {
  const what = name ? `“${name}”` : 'what you dropped';
  if (/\.(rar|7z|tar|gz|tgz)$/i.test(name)) return `${what} is a compressed file. Unpack it first, then drop the folder.`;
  if (totalSeen + ignoredCount === 0) return `There are no files in ${what}.`;
  return `RepoKit found nothing it can read in ${what}. It skips images, files over 500 KB, and names on your ignore list.`;
}

/** Files read at the same time: enough to be quick, few enough for the browser to keep up. */
const READ_AT_ONCE = 64;

/**
 * Reads the listed files into project records, keeping their order.
 * Checks for binary and >500 KB files BEFORE reading text. `onProgress(done, total)` may throw to stop early.
 */
export async function readFiles(candidates, loadStats, onProgress) {
  const results = Array(candidates.length);
  let next = 0;
  let done = 0;

  async function read({ relPath, ignorePatterns, open, size: listed }) {
    if (shouldIgnorePath(relPath, ignorePatterns)) return { skipped: 'ignoredCount', size: -1 };
    if (Number.isFinite(listed)) {
      if (isBinaryExtension(relPath)) return { skipped: 'skippedBinary', size: listed };
      if (listed > MAX_FILE_BYTES) return { skipped: 'skippedTooLarge', size: listed };
    }
    let size = -1;
    try {
      const file = await open();
      size = file.size;
      if (isBinaryExtension(relPath)) return { skipped: 'skippedBinary', size };
      if (size > MAX_FILE_BYTES) return { skipped: 'skippedTooLarge', size };
      const content = await file.text();
      return {
        path: relPath,
        name: getBasename(relPath),
        size,
        ext: getExtension(relPath),
        content,
        tokenCount: estimateTokens(content),
        secrets: scanTextForSecrets(content, relPath),
        isSecretFile: isSensitiveFilename(relPath),
      };
    } catch {
      return { size: -1 };
    }
  }

  await Promise.all(Array.from({ length: READ_AT_ONCE }, async () => {
    while (next < candidates.length) {
      const index = next++;
      results[index] = await read(candidates[index]);
      onProgress?.(++done, candidates.length);
    }
  }));

  const files = [];
  results.forEach((result, index) => {
    if (result.path) {
      files.push([result.path, result]);
      return;
    }
    if (result.skipped) loadStats[result.skipped]++;
    loadStats.unread.push([candidates[index].relPath, result.size]);
  });
  return Object.fromEntries(files);
}

export async function verifyWritePermission(dirHandle) {
  if (!dirHandle) return false;
  const opts = { mode: 'readwrite' };
  if ((await dirHandle.queryPermission(opts)) === 'granted') return true;
  if ((await dirHandle.requestPermission(opts)) === 'granted') return true;
  return false;
}

/** The folder that holds `path` and the file's own name. With `create`, missing folders are made. */
async function openParent(dirHandle, path, create = false) {
  const parts = normalizeRelPath(path).split('/'), name = parts.pop();
  if (!name || parts.some((part) => !part || part === '.' || part === '..') || name === '..') throw new Error(`“${path}” is not a file inside the project.`);
  let folder = dirHandle;
  for (const part of parts) folder = await folder.getDirectoryHandle(part, { create });
  return { folder, name };
}

/** The text of a file on disk right now, or null when there is no such file. */
export async function readTextFromDir(dirHandle, path, ignorePatterns) {
  if (shouldIgnorePath(path, ignorePatterns) || isBinaryExtension(path)) throw new Error(path + ' is ignored or binary.');
  try {
    const { folder, name } = await openParent(dirHandle, path);
    const file = await (await folder.getFileHandle(name)).getFile();
    if (file.size > MAX_FILE_BYTES) throw new Error(path + ' exceeds the 500 KB limit.');
    return await file.text();
  } catch (err) {
    if (err?.name === 'NotFoundError') return null;
    throw err;
  }
}

/**
 * Writes several files, or none. Each is { path, text, expected }: `expected` is the text it must still have on disk,
 * and null means that the file must not exist yet. So nobody's newer work is written over.
 */
export async function writeCheckedFiles(dirHandle, files, ignorePatterns) {
  try {
    if (!await verifyWritePermission(dirHandle)) return { ok: false, error: 'Write permission was denied by the browser.' };
    for (const { path, expected } of files) {
      const now = await readTextFromDir(dirHandle, path, ignorePatterns);
      if (now === expected) continue;
      if (expected === null) return { ok: false, path, error: `${path} already exists. Choose another name.` };
      return { ok: false, path, error: now === null ? `${path} is not in this folder. Choose the folder of the open project.` : `${path} has changed since you opened the project. Open the project again, so nothing gets lost.` };
    }
    for (const { path, text } of files) {
      const { folder, name } = await openParent(dirHandle, path, true), writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
      await writable.write(text);
      await writable.close();
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'The files could not be saved.' };
  }
}

export async function fileExistsInDir(dirHandle, filename) {
  if (!dirHandle) return false;
  try {
    await dirHandle.getFileHandle(filename, { create: false });
    return true;
  } catch (err) {
    if (err?.name === 'NotFoundError') return false;
    return false;
  }
}

export async function writeTextFileToDir(dirHandle, filename, content) {
  if (!dirHandle) {
    return { ok: false, error: 'No writable folder handle is connected.' };
  }
  try {
    const allowed = await verifyWritePermission(dirHandle);
    if (!allowed) {
      return { ok: false, error: 'Write permission was denied by the browser.' };
    }
    const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || `Could not write ${filename}.` };
  }
}
