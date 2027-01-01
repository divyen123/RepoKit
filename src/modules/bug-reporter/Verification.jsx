import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import TextSource from '../../components/TextSource.jsx';
import { downloadTextFile } from '../../core/download.js';
import { readTestResults, verification, verificationReport } from '../../core/helper/verification.js';

function Picture({ label, original }) {
  const [picture, setPicture] = useState(null), [error, setError] = useState('');
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);
  const src = picture || original;
  return <div>
    <label>{label} screenshot<input type="file" accept="image/png,image/jpeg,image/webp" className="rk-ws-input mt-1" onChange={(e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5000000) { setError('Choose a PNG, JPEG or WebP up to 5 MB.'); setPicture(null); return; }
      setError(''); setPicture(URL.createObjectURL(file));
    }} /></label>
    {error && <p role="alert">{error}</p>}
    {src && <img className="mt-2 max-h-64 max-w-full rounded" alt={label + ' evidence'} src={src} onError={() => setError('Could not display this image.')} />}
  </div>;
}

function Run({ label, value, set, original }) {
  const content = value?.text;
  const parsed = useMemo(() => {
    if (!content) return {};
    try { return { rows: readTestResults(content) }; } catch (err) { return { error: err.message }; }
  }, [content]);
  const row = value?.row;
  return <section className="grid min-w-0 grid-cols-1 content-start gap-2" aria-label={label + ' run'}>
    <TextSource title={label + ' results'} accept=".json" placeholder="Paste Playwright JSON" value={value?.text || ''}
      onChange={(text) => set({ text })} />
    {parsed.error && <p role="alert" className="text-[var(--err-text)]">{parsed.error}</p>}
    {parsed.rows && <select className="rk-ws-input" aria-label={label + ' test'} value={value.index ?? ''} onChange={(e) => {
      const index = e.target.value;
      set({ ...value, index, row: parsed.rows[index] });
    }}>
      <option value="">Choose the test</option>
      {parsed.rows.map((test, i) => <option key={i} value={i}>{test.name} · {test.status}</option>)}
    </select>}
    {row && <>
      <b>{row.name} · {row.status}</b>
      {row.attempts.map((attempt, i) => <article key={i} className="rounded-md bg-[var(--bg-panel)] p-2">
        <strong>Attempt {i + 1} · {attempt.status}{attempt.duration !== null && ' · ' + attempt.duration + ' ms'}</strong>
        {attempt.position && <p>Failed step {attempt.position} · {attempt.step}</p>}
        {attempt.expected && <p>Expected · {attempt.expected}</p>}
        {attempt.actual && <p>Actual · {attempt.actual}</p>}
        {attempt.message && <details><summary className="cursor-pointer">Error details</summary><p className="whitespace-pre-wrap">{attempt.message}</p></details>}
      </article>)}
    </>}
    <Picture label={label} original={original} />
  </section>;
}

export default function Verification({ report, onUpdate }) {
  const ref = useRef(null);
  const state = report.verification || {};
  const { before, after, fixed } = state;
  const status = verification(before?.row, after?.row, fixed);
  const evidence = () => verificationReport(before?.row, after?.row, fixed);
  return <>
    <button type="button" className="rk-dna-button" onClick={() => ref.current.showModal()}>Verify fix · {status}</button>
    <dialog className="rk-source-dialog text-xs" ref={ref} aria-label="Verify fix">
      <div className="grid grid-cols-1 gap-3 text-left wrap-anywhere">
        <header className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Verify fix</h2>
          <button type="button" className="rk-ws-icon-btn" aria-label="Close verification" onClick={() => ref.current.close()}><X size={16} /></button>
        </header>
        <p>Run the same regression test before and after your fix in a test environment. Import the JSON reports (500 KB each) and choose the corresponding test in each. Attach images for a visual comparison.</p>
        <code className="rounded bg-[var(--bg-panel)] p-2">npx playwright test regression.spec.js --reporter=json &gt; results.json</code>
        <div className="grid gap-4 sm:grid-cols-2">
          <Run label="Before" value={before} set={(value) => onUpdate({ before: value, fixed: false })} original={report.picture?.startsWith('data:image/png') ? report.picture : null} />
          <Run label="After" value={after} set={(value) => onUpdate({ after: value })} />
        </div>
        <p>Verification needs a failure followed by a clean pass for the same test and project. Review timeouts, skips, retries and mismatched tests separately. Images stay in this view. Exports omit images, errors and assertion values.</p>
        <div className="flex flex-wrap items-center gap-2">
          <b role="status" className="mr-auto">{status}</b>
          {before?.row?.status === 'failed' && !after?.row && <label><input type="checkbox" checked={!!fixed} onChange={(e) => onUpdate({ fixed: e.target.checked })} /> Fix applied</label>}
          <button type="button" className="rk-dna-button" disabled={!before?.row && !after?.row}
            onClick={() => downloadTextFile('verification.json', JSON.stringify(evidence(), null, 2), 'application/json')}>Export verification</button>
        </div>
      </div>
    </dialog>
  </>;
}
