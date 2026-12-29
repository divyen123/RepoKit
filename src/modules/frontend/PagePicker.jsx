import { AppWindow, Check, Copy, FileCode, FolderOpen, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { copyToClipboard } from '../../core/download.js';
import { bookmarkAddress, collectorCode } from '../../page/collector.js';
import { builtPages } from '../../page/stage.js';
import PageWork from './PageWork.jsx';

/** Finished sites of the project's folder, next to the pages they were made from. */
function useBuilt(source, files) {
  const [found, setFound] = useState({ source: null, paths: [] });
  useEffect(() => { let isOver = false; if (source) builtPages(source, files).then((paths) => { if (!isOver) setFound({ source, paths }); }); return () => { isOver = true; }; }, [source, files]);
  return found.source === source ? found.paths : [];
}

/** Where a page can come from: the project's folder, the running app, or the example. `isNew` says that the folder was opened just now. */
export default function PagePicker({ isNew, onClose }) {
  const { page, projectFiles, isExample, changes, unsaved, hasDesign, openExample, onOpenFolder, onOpenFiles, loading, onCancelLoading, source, paths, work, openFile, stopWork } = usePage();
  const dialog = useRef(null), link = useRef(null), chosen = useRef(null), [isCopied, setIsCopied] = useState(false), [next, setNext] = useState(null);
  const built = useBuilt(source, projectFiles), all = [...paths, ...built.filter((path) => !paths.includes(path))];
  // React refuses addresses that start with javascript:, but a bookmark needs one.
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => { link.current?.setAttribute('href', bookmarkAddress(window.location.origin)); }, [work]);
  async function copy() { if ((await copyToClipboard(collectorCode(window.location.origin))) === false) return; setIsCopied(true); setTimeout(() => setIsCopied(false), 1600); }
  const close = () => { stopWork(); if (loading) onCancelLoading(); onClose(); }, isAtRisk = hasDesign || (changes.length > 0 && unsaved.length > 0);
  const ask = (go) => { if (isAtRisk && !next) setNext(() => go); else { setNext(null); go(); } };
  const show = (path) => ask(async () => { if (await openFile(path)) onClose(); });

  // With only one page there is nothing to choose, and the list is never seen.
  const only = isNew && paths.length === 1 && !isAtRisk ? paths[0] : null, started = useRef(false);
  useLayoutEffect(() => { if (!only || started.current) return; started.current = true; openFile(only).then((isOpen) => { if (isOpen) onClose(); }); }, [only, openFile, onClose]);

  return (
    <dialog ref={dialog} className="rk-fe-dialog" aria-labelledby="rk-fe-open-title" onClose={close} onClick={(event) => { if (event.target === dialog.current) close(); }}>
      <div className="rk-scroll">
        <header><h2 id="rk-fe-open-title">Open a page</h2><button type="button" className="rk-ws-icon-btn" aria-label="Close" onClick={close}><X aria-hidden="true" /></button></header>
        {next && <div className="rk-fe-ask" role="alert"><p>{hasDesign ? 'The page you are building will be lost.' : `${changes.length === 1 ? 'Your change is' : 'Your changes are'} not saved yet and will be lost.`}</p><button type="button" className="rk-dna-button" onClick={() => setNext(null)}>Keep this page</button><button type="button" className="rk-dna-button" onClick={() => { setNext(null); next(); }}>Open the other page</button></div>}
        {loading ? (
          <section className="rk-fe-work">
            <h3>Opening your folder</h3>
            <p role="status">{loading.detail}</p>
            <div className="rk-fe-going" data-known={loading.progress !== null || undefined} aria-hidden="true"><i style={loading.progress === null ? undefined : { width: `${loading.progress * 100}%` }} /></div>
            <div className="rk-fe-save"><button type="button" className="rk-dna-button" onClick={onCancelLoading}>Cancel</button></div>
          </section>
        ) : work ? <PageWork work={work} built={built} onOpen={show} /> : (
          <>
            <section>
              <h3>From your project</h3>
              {!projectFiles ? <p>Choose a folder with your site or app, or drop it here. It can be plain HTML or a React app. Files stay in your browser. You choose whether to run the app.</p>
                : !all.length ? <p>No readable HTML page was found. Check your ignore list and the 500 KB file limit, or use the bookmark below.</p>
                  : <ul className="rk-fe-files">{all.slice(0, 80).map((path) => <li key={path}><button type="button" aria-current={page.source === 'folder' && page.url === path ? 'page' : undefined} onClick={() => show(path)}><FileCode aria-hidden="true" /> <span>{path}</span>{built.includes(path) && <small>finished site</small>}</button></li>)}</ul>}
              <div className="rk-fe-save">
                <button type="button" className={projectFiles ? 'rk-dna-button' : 'rk-cta rk-ws-btn'} onClick={onOpenFolder}><FolderOpen aria-hidden="true" /> {projectFiles ? 'Open another folder' : 'Open a folder'}</button>
                <button type="button" className="rk-ws-ghost-btn" onClick={() => chosen.current.click()}>Choose files or a .zip</button>
                <input ref={chosen} type="file" multiple hidden aria-label="Files or a .zip" onChange={(event) => { onOpenFiles(event.target.files); event.target.value = ''; }} />
              </div>
            </section>
            <section>
              <h3>From your running app</h3>
              <p>Works with React, Vue, Svelte or any other site you can open in this browser, also behind a login. RepoKit gets a copy of the page. Nothing is uploaded.</p>
              <ol>
                <li>Drag this button to your bookmarks bar: <a ref={link} className="rk-cta rk-ws-btn rk-fe-bookmark" onClick={(event) => event.preventDefault()}><AppWindow aria-hidden="true" /> Send to RepoKit</a></li>
                <li>Open your app and click the bookmark there.</li>
                <li>{projectFiles ? 'The page opens here, and changes can be saved to your project.' : 'To save changes to your code, open its folder here too.'}</li>
              </ol>
              <p>No bookmarks bar? <button type="button" className="rk-fe-link" onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy the code'}</button> and paste it into your app’s console.</p>
            </section>
            {!isExample && <section><h3>Example</h3><p>A small guest house with the mistakes that slip into real pages. <button type="button" className="rk-fe-link" onClick={() => ask(() => { openExample(); onClose(); })}>Open the example</button></p></section>}
          </>
        )}
      </div>
    </dialog>
  );
}
