import { Archive, Check, Copy, Download, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { copyToClipboard, downloadBlob, downloadTextFile } from '../../../core/download.js';
import { componentExport, FORMATS } from '../../../core/assets/components/export.js';
import { tokenExports, tokenFiles } from '../../../core/assets/tokens/export.js';

export default function ExportDialog({ design, tokens, onClose }) {
  const dialog = useRef(null);
  const [format, setFormat] = useState(tokens ? 'CSS' : 'React'), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const options = useMemo(() => tokens && tokenExports(tokens), [tokens]);
  const { file, text, usage, files } = useMemo(() => options
    ? options.find((item) => item.format === format) : componentExport(design, format), [options, design, format]);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  async function zip() {
    setBusy(true);
    try {
      const { default: JSZip } = await import('jszip');
      const archive = new JSZip();
      for (const [path, source] of Object.entries(files || tokenFiles(tokens))) archive.file(path, source);
      downloadBlob(tokens ? tokens.prefix + '-tokens.zip' : `${design.id}.zip`, await archive.generateAsync({ type: 'blob' }));
    } catch {
      setNotice('Could not build the ZIP. Try downloading the selected file.');
    } finally { setBusy(false); }
  }
  async function copy() {
    const result = await copyToClipboard(text);
    setNotice(result.ok ? 'Copied' : 'Copy failed. Select the code or download the file.');
  }
  return (
    <dialog ref={dialog} aria-label={tokens ? 'Token export' : 'Component export'} className="rk-cb-dialog" onCancel={onClose}>
      <header>
        <h2>Code &amp; export</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close export" onClick={onClose}><X /></button>
      </header>
      <div className="rk-dna-segment" role="group" aria-label="Export format">
        {(options ? options.map((item) => item.format) : FORMATS).map((id) => <button key={id} type="button" aria-pressed={format === id} onClick={() => { setFormat(id); setNotice(''); }}>{id}</button>)}
      </div>
      <p>{usage}</p>
      <div className="rk-cb-file">
        <code>{file}</code>
        <button type="button" className="rk-dna-button" onClick={copy}>{notice === 'Copied' ? <Check /> : <Copy />} {notice === 'Copied' ? 'Copied' : 'Copy code'}</button>
      </div>
      <pre key={file} className="rk-scroll" tabIndex={0}><code>{text}</code></pre>
      {notice && notice !== 'Copied' && <p role="alert">{notice}</p>}
      <footer>
        <span>{tokens ? 'Both themes included' : 'All eight states included'}</span>
        <button type="button" className="rk-dna-button" onClick={() => downloadTextFile(file, text)}><Download /> Download file</button>
        <button type="button" className="rk-cta rk-ws-btn" disabled={busy} onClick={zip}><Archive /> Download ZIP</button>
      </footer>
    </dialog>
  );
}
