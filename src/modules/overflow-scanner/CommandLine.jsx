import { Terminal } from 'lucide-react';
import { useState } from 'react';
import { downloadTextFile } from '../../core/download.js';

/** The same checks without RepoKit, for the terminal or before every release. */
export default function CommandLine({ address = 'http://localhost:3000' }) {
  const [isSaved, setIsSaved] = useState(false);
  async function save() { const { scannerFile } = await import('./scannerFile.js'); downloadTextFile('repokit-scan.mjs', scannerFile(), 'text/javascript'); setIsSaved(true); }
  return (
    <section className="rk-scan-command">
      <h3><Terminal aria-hidden="true" /> From the command line</h3>
      <p>Checks any address, such as a dev server or a preview, and saves the picture and the list. It ends with an error when something does not fit, so it can stop a release.</p>
      <code>node repokit-scan.mjs {address} --json baseline.json</code>
      <p>On later runs, fail only when a new problem appears.</p>
      <code>node repokit-scan.mjs {address} --baseline baseline.json</code>
      <button type="button" className="rk-dna-button" onClick={save}>Download repokit-scan.mjs</button>
      <p role="status">{isSaved && 'Saved. It needs Node 22 or newer, and Chrome or Edge.'}</p>
    </section>
  );
}
