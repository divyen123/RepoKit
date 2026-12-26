import { Check, Copy, Download, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { copyToClipboard, downloadBlob, downloadTextFile } from '../../core/download.js';

const LINES = "import repokitHelper from './repokit-helper.mjs';\n\n// and in the list of plugins:\nplugins: [repokitHelper()],";

/** How to put the helper into an app: a file for Vite, or an extension for everything else. */
export default function HelperDialog({ onClose }) {
  const dialog = useRef(null), [isCopied, setIsCopied] = useState(false);
  useEffect(() => { dialog.current.showModal(); }, []);
  const files = () => import('./helperFiles.js'), home = window.location.origin;
  return (
    <dialog ref={dialog} className="rk-fe-dialog" aria-labelledby="rk-helper-title" onClose={onClose} onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div>
        <header><h2 id="rk-helper-title">The helper for your app</h2><button type="button" className="rk-ws-icon-btn" aria-label="Close" onClick={() => dialog.current.close()}><X aria-hidden="true" /></button></header>
        <section>
          <p>RepoKit can’t reach into another app. The helper is a small script that runs in your app while you develop it. It sends nothing to the internet, and it also works without RepoKit: look for the small RepoKit button in the corner of your app.</p>
        </section>
        <section>
          <h3>Your app uses Vite</h3>
          <ol>
            <li><button type="button" className="rk-dna-button" onClick={async () => downloadTextFile('repokit-helper.mjs', (await files()).pluginFile(home), 'text/javascript')}><Download aria-hidden="true" /> Download repokit-helper.mjs</button> and put it next to your <code>vite.config.js</code>.</li>
            <li>Add these lines to <code>vite.config.js</code>: <pre className="rk-app-lines"><code>{LINES}</code></pre><button type="button" className="rk-fe-link" onClick={async () => setIsCopied((await copyToClipboard(LINES)).ok)}>{isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy the lines'}</button></li>
            <li>Start your app again. <code>vite build</code> leaves the helper out, so your users never get it.</li>
          </ol>
        </section>
        <section>
          <h3>Any other app, in Chrome or Edge</h3>
          <ol>
            <li><button type="button" className="rk-dna-button" onClick={async () => downloadBlob('repokit-helper-extension.zip', await (await files()).extensionZip(home))}><Download aria-hidden="true" /> Download the extension</button> and unpack it.</li>
            <li>Open <code>chrome://extensions</code>, switch on developer mode, choose “Load unpacked” and pick the folder.</li>
            <li>Apps on your own computer get the helper by themselves. On other sites, click the icon of the extension.</li>
          </ol>
        </section>
      </div>
    </dialog>
  );
}
