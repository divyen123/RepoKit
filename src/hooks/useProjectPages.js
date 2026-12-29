import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { textOf } from '../core/page/files.js';
import { htmlPages } from '../core/page/html.js';
import { createBuilder, pageAssets, takePage } from '../page/stage.js';

/** The files on disk, but with the texts that RepoKit holds. So each line of the page is a line that RepoKit can change. */
const withTexts = (disk, files) => ({ list: disk.list, blob: async (path) => { const text = textOf(files, path); return text === null ? disk.blob(path) : new Blob([text]); } });

/** Imported pages start without scripts. Only a deliberate launch creates a worker with access to installed packages. */
export function useProjectPages({ disk, files, ignorePatterns, onPage }) {
  const [work, setWork] = useState(null), builder = useRef(null), job = useRef(null);
  const source = useMemo(() => (disk ? withTexts(disk, files) : null), [disk, files]);
  const paths = useMemo(() => htmlPages(Object.keys(files || {})), [files]);
  // Before anything on the screen can open a page of the new project, or this would stop that page instead.
  useLayoutEffect(() => () => { job.current?.stop.abort(); job.current = null; builder.current?.stop(); builder.current = null; }, [source]);
  // Asked for in events only, so that the worker starts with the first page and not with RepoKit.
  const getBuilder = useCallback((path, runApp = false) => {
    const builtRoot = path.match(/^((?:.*\/)?(?:dist|build|out))\//)?.[1] || '';
    const last = builder.current?.options;
    if (!last || last.runApp !== runApp || last.builtRoot !== builtRoot || last.patterns !== ignorePatterns) {
      builder.current?.stop();
      builder.current = createBuilder(source, { patterns: ignorePatterns, runApp, builtRoot });
    }
    return builder.current;
  }, [source, ignorePatterns]);

  const openFile = useCallback(async (path, { width = 1280, height = 860 } = {}) => {
    job.current?.stop.abort();
    const own = job.current = { stop: new AbortController(), answer: null }, { signal } = own.stop, isMine = () => job.current === own;
    const show = (next) => { if (isMine()) setWork((old) => ({ ...(old?.path === path ? old : {}), path, ...next })); };
    const ask = (next) => new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      own.answer = (value) => { signal.removeEventListener('abort', abort); own.answer = null; resolve(value); };
      show(next);
    });
    setWork({ path, step: 'read', count: 0 });
    try {
      const preview = getBuilder(path);
      const { title, html, missing, needsRun } = await preview.open(path);
      signal.throwIfAborted();
      const runApp = needsRun && await ask({ step: 'choose' });
      signal.throwIfAborted();
      let page;
      if (runApp) {
        show({ step: 'read', runApp: true });
        page = await takePage({
          builder: getBuilder(path, true), path, width, height, signal, onStep: show,
          askFor: (packages) => ask({ step: 'ask', packages }),
        });
      } else {
        const assets = pageAssets(preview.disk);
        page = { source: 'folder', release: assets.close, withoutScripts: needsRun, title, url: path, html: await assets.fill(html), missing, width, height, failed: [], shadow: 0 };
      }
      if (!isMine()) { page.stand?.close(); page.release?.(); return false; }
      job.current = null;
      setWork(null);
      onPage(page);
      return true;
    } catch (error) {
      if (!isMine() || error.name === 'AbortError') return false;
      // A worker that broke down does not come back, so the next page gets a new one.
      if (!error.reason) { builder.current?.stop(); builder.current = null; }
      show({ step: 'failed', reason: error.reason || { kind: 'other', text: error.message } });
      return false;
    }
  }, [getBuilder, onPage]);
  const answerWork = useCallback((isAllowed) => job.current?.answer?.(isAllowed), []);
  const stopWork = useCallback(() => {
    if (job.current) {
      job.current.stop.abort();
      job.current = null;
      builder.current?.stop();
      builder.current = null;
    }
    setWork(null);
  }, []);
  // Work that belonged to another project is over.
  const [shown, setShown] = useState(source);
  if (shown !== source) { setShown(source); setWork(null); }

  return useMemo(() => ({ canRun: Boolean(source), paths, work, openFile, answerWork, stopWork, getBuilder, source }), [source, paths, work, openFile, answerWork, stopWork, getBuilder]);
}
