import { Check, Copy, FileCode, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { copyToClipboard } from '../../core/download.js';
import { htmlPages, readHtmlPage } from '../../core/page/html.js';
import { pageFromFile } from '../../hooks/usePageState.js';
import { bookmarkAddress, collectorCode } from '../../page/collector.js';

/** Where a page can come from: the running app, a file of the project, or the example. */
export default function PagePicker({ onClose }) {
  const { page, projectFiles, isExample, changes, unsaved, openPage, openExample, onOpenProject } = usePage();
  const dialog = useRef(null), link = useRef(null), [isCopied, setIsCopied] = useState(false), [next, setNext] = useState(null);
  const paths = useMemo(() => htmlPages(projectFiles), [projectFiles]);
  // React refuses addresses that start with javascript:, but a bookmark needs one.
  useEffect(() => { dialog.current.showModal(); link.current.setAttribute('href', bookmarkAddress(window.location.origin)); }, []);
  async function copy() { if ((await copyToClipboard(collectorCode(window.location.origin))) === false) return; setIsCopied(true); setTimeout(() => setIsCopied(false), 1600); }
  const open = (go) => { if (changes.length && unsaved.length && !next) { setNext(() => go); return; } go(); onClose(); };

  return (
    <dialog ref={dialog} className="rk-fe-dialog" aria-labelledby="rk-fe-open-title" onClose={onClose} onClick={(event) => { if (event.target === dialog.current) onClose(); }}>
      <div className="rk-scroll">
        <header><h2 id="rk-fe-open-title">Open a page</h2><button type="button" className="rk-ws-icon-btn" aria-label="Close" onClick={onClose}><X aria-hidden="true" /></button></header>
        {next && <div className="rk-fe-ask" role="alert"><p>{changes.length === 1 ? 'Your change is' : 'Your changes are'} not saved yet and will be lost.</p><button type="button" className="rk-dna-button" onClick={() => setNext(null)}>Keep this page</button><button type="button" className="rk-dna-button" onClick={() => { next(); onClose(); }}>Open the other page</button></div>}
        <section>
          <h3>From your running app</h3>
          <p>Works with React, Vue, Svelte or any other site you can open in this browser. RepoKit gets a copy of the page. Nothing is uploaded.</p>
          <ol>
            <li>Drag this button to your bookmarks bar: <a ref={link} className="rk-cta rk-ws-btn rk-fe-bookmark" onClick={(event) => event.preventDefault()}>Send to RepoKit</a></li>
            <li>Open your app and click the bookmark there.</li>
            <li>{projectFiles ? 'The page opens here, and changes can be saved to your project.' : <>To save changes to your code, <button type="button" className="rk-fe-link" onClick={() => { onClose(); onOpenProject(); }}>open the project</button> here too.</>}</li>
          </ol>
          <p>No bookmarks bar? <button type="button" className="rk-fe-link" onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy the code'}</button> and paste it into your app’s console.</p>
        </section>
        <section>
          <h3>From your project</h3>
          {!projectFiles ? <p>Plain HTML pages can be opened from the project’s folder. <button type="button" className="rk-fe-link" onClick={() => { onClose(); onOpenProject(); }}>Open a project</button></p>
            : !paths.length ? <p>This project has no HTML page. Run the app and use the bookmark.</p>
              : (
                <ul className="rk-fe-files">
                  {paths.slice(0, 60).map((path) => {
                    const isDrawn = readHtmlPage(projectFiles, path).isScripted;
                    return <li key={path}><button type="button" disabled={isDrawn} aria-current={page.source === 'folder' && page.url === path ? 'page' : undefined} onClick={() => open(() => openPage(pageFromFile(projectFiles, path)))}><FileCode aria-hidden="true" /> <span>{path}</span>{isDrawn && <small>Drawn by a script. Use the bookmark.</small>}</button></li>;
                  })}
                </ul>
              )}
        </section>
        {!isExample && <section><h3>Example</h3><p>A small guest house with the mistakes that slip into real pages. <button type="button" className="rk-fe-link" onClick={() => open(openExample)}>Open the example</button></p></section>}
      </div>
    </dialog>
  );
}
