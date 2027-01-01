import { Check, ClipboardList, Download, FilePlus2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { useWorkspace } from '../../context/useWorkspace.js';
import { copyToClipboard, downloadBlob, downloadTextFile } from '../../core/download.js';
import { matchFile, readPlace } from '../../core/page/files.js';
import { isBlank, pageExtras } from '../../core/page/tree.js';
import { componentName, placeFor, writePage } from '../../core/page/writePage.js';
import { overruled } from '../../page/strong.js';

/** The name of the new page, its code, and the button that writes the file. `doc` is the new page as it is drawn. */
export default function SavePanel({ tree, states, doc, tailwind }) {
  const [dynamic, setDynamic] = useState(false);
  const { page, files, projectFiles, isExample, onOpenProject } = usePage(), { canUseDirectoryPicker, saveChangedFiles } = useWorkspace();
  const [title, setTitle] = useState('New page'), [ownPath, setOwnPath] = useState(null), [status, setStatus] = useState({ text: '' }), [isCopied, setIsCopied] = useState(false);
  const sources = useMemo(() => { const paths = Object.keys(files || {}); return [...new Set([...page.html.matchAll(/ data-rk-src="([^"]*)"/g)].map((found) => found[1]))].slice(0, 200).map((src) => matchFile(paths, readPlace(src)?.file)).filter(Boolean); }, [page, files]);
  const place = placeFor(files, page, title, sources);
  const path = ownPath ?? (dynamic ? place.path.replace(/[^/]+$/, componentName(title) + 'States.jsx') : place.path), isTaken = files && path in files && status.path !== path;
  const code = useMemo(() => writePage({ tree, states: dynamic ? states : null, title, path, format: dynamic ? 'jsx' : place.format, tailwind, loudIn: (node) => (doc ? overruled(doc, node) : []), files, page }), [tree, doc, title, path, place.format, tailwind, files, page, dynamic, states]);
  const assets = pageExtras(dynamic ? { children: Object.values(states) } : tree).files;
  const empty = !dynamic && isBlank(tree);
  async function bundle() {
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip(), filename = path.split('/').pop();
      if (!filename || assets.has(filename)) { setStatus({ text: 'Choose a different page filename.' }); return; }
      zip.file(filename, code);
      for (const [name, blob] of assets) zip.file(name, blob);
      downloadBlob('page-and-assets.zip', await zip.generateAsync({ type: 'blob' }));
    } catch { setStatus({ text: 'Could not prepare the page ZIP.' }); }
  }
  async function save() {
    setStatus({ text: 'Saving…' });
    const done = await saveChangedFiles([{ path, text: code, expected: status.path === path ? status.saved : null }]);
    setStatus(done.ok ? { text: `Saved as ${path}.`, path, saved: code } : { text: done.cancelled ? '' : done.error });
  }
  async function copy() { await copyToClipboard(code); setIsCopied(true); setTimeout(() => setIsCopied(false), 1600); }
  const canSave = Boolean(projectFiles) && !isExample && canUseDirectoryPicker, isSaved = status.path === path && status.saved === code;
  return (
    <div className="rk-fe-changes">
      <label className="rk-build-state"><input type="checkbox" checked={dynamic} onChange={(e) => { setDynamic(e.target.checked); setOwnPath(null); setStatus({ text: '' }); }} /> Export all states as React</label>
      {dynamic && <p className="rk-fe-hint">Set <code>state</code> to success, loading, empty or error. Pass <code>data</code> for text fields and <code>onRetry</code> for retry buttons. Edit each layout with Page state.</p>}
      {empty ? <p className="rk-fe-hint">The new page is still empty. Drag a part onto it first.</p> : <>
      <label className="rk-fe-words"><span>Name of the page</span><input className="rk-ws-input" value={title} onChange={(event) => { setTitle(event.target.value); setOwnPath(null); }} /></label>
      <label className="rk-fe-words"><span>New file</span><input className="rk-ws-input" spellCheck="false" value={path} onChange={(event) => setOwnPath(event.target.value)} /></label>
      {isTaken && <p className="rk-fe-hint" role="alert">This file exists already. Choose another name, so that nothing is written over.</p>}
      <div className="rk-fe-save">
        {assets.size > 0 && <button type="button" className="rk-cta rk-ws-btn" onClick={bundle}><Download /> Page and assets ZIP</button>}
        {canSave && <button type="button" className="rk-cta rk-ws-btn" disabled={isTaken || isSaved || !path.trim()} onClick={save}>{isSaved ? <Check aria-hidden="true" /> : <FilePlus2 aria-hidden="true" />} {isSaved ? 'Saved' : status.path === path ? 'Save again' : 'Save as a new file'}</button>}
        {!projectFiles && !isExample && <button type="button" className="rk-cta rk-ws-btn" onClick={onOpenProject}>Open the project to save</button>}
        <button type="button" className="rk-dna-button" onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <ClipboardList aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy the code'}</button>
        {!canSave && <button type="button" className="rk-dna-button" onClick={() => downloadTextFile(path.split('/').pop(), code)}><Download aria-hidden="true" /> Download</button>}
      </div>
      <p className="rk-fe-status" role="status">{status.text}</p>
      {assets.size > 0 && <p className="rk-fe-hint">The ZIP includes {assets.size} local {assets.size === 1 ? 'file' : 'files'}. Keep them beside the page. Saving code alone leaves these files out.</p>}
      {!dynamic && <p className="rk-fe-hint">This is the layout. What the buttons and forms do is up to you.</p>}
      <pre tabIndex={0} aria-label="Code of the new page" className="rk-scroll rk-fe-diff rk-build-code">{code}</pre>
      </>}
    </div>
  );
}
