import {
  MAX_FILE_BYTES,
  getBasename,
  getExtension,
  isBinaryExtension,
  isSensitiveFilename,
  normalizeRelPath,
  shouldIgnorePath,
} from './ignoreRules.js';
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
      if (!isFolder(node)) return [{ relPath, open: () => open(node) }];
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
    else candidates.push({ relPath, open: () => file });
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

/** Says why a folder that could be read still has nothing to show. */
export function nothingToOpen(name, { totalSeen, ignoredCount }) {
  const what = name ? `“${name}”` : 'what you dropped';
  if (/\.(zip|rar|7z|tar|gz|tgz)$/i.test(name)) return `${what} is a compressed file. Unpack it first, then drop the folder.`;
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

  async function read({ relPath, open }) {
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

  const files = {};
  results.forEach((result, index) => {
    if (result.path) {
      files[result.path] = result;
      return;
    }
    if (result.skipped) loadStats[result.skipped]++;
    loadStats.unread.push([candidates[index].relPath, result.size]);
  });
  return files;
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
export async function readTextFromDir(dirHandle, path) {
  try {
    const { folder, name } = await openParent(dirHandle, path);
    return await (await (await folder.getFileHandle(name)).getFile()).text();
  } catch (err) {
    if (err?.name === 'NotFoundError') return null;
    throw err;
  }
}

/**
 * Writes several files, or none. Each is { path, text, expected }: `expected` is the text it must still have on disk,
 * and null means that the file must not exist yet. So nobody's newer work is written over.
 */
export async function writeCheckedFiles(dirHandle, files) {
  try {
    if (!await verifyWritePermission(dirHandle)) return { ok: false, error: 'Write permission was denied by the browser.' };
    for (const { path, expected } of files) {
      const now = await readTextFromDir(dirHandle, path);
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
