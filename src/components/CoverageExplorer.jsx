import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { downloadTextFile } from '../core/download.js';
import { compareCoverage, coverageSummary } from '../core/diffCoverage.js';
import { isBinaryExtension, MAX_FILE_BYTES, shouldIgnorePath } from '../core/ignoreRules.js';

const styles = { missed: 'text-[var(--err-text)]', covered: 'text-[var(--ok-text)]', unknown: 'text-[var(--text-muted)]' };

function Source({ title, accept, placeholder, value, onChange }) {
  const [error, setError] = useState('');
  const version = useRef(0);
  useEffect(() => () => { version.current++; }, []);
  async function load(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const id = ++version.current;
    onChange('');
    const path = file.webkitRelativePath || file.name;
    if (file.size > MAX_FILE_BYTES || shouldIgnorePath(path) || isBinaryExtension(path)) {
      setError('Choose a text file outside ignored folders, up to 500 KB.');
      return;
    }
    try {
      const text = await file.text();
      if (version.current === id) { onChange(text); setError(''); }
    } catch { if (version.current === id) setError('Could not read the selected file.'); }
  }
  return <div className="grid min-w-0 gap-2">
    <b>{title}</b>
    <input type="file" className="w-full min-w-0 text-xs file:cursor-pointer file:rounded-md file:bg-[var(--bg-panel)] file:p-2" aria-label={title + ' file'} accept={accept} onChange={load} />
    <textarea className="rk-ws-input w-full font-mono text-xs" style={{ height: '7rem', resize: 'vertical' }} spellCheck={false} autoComplete="off" aria-label={title}
      placeholder={placeholder} value={value} onChange={(e) => { version.current++; setError(''); onChange(e.target.value); }} />
    {error && <span role="alert" className={styles.missed}>{error}</span>}
  </div>;
}

function Results({ result, files, onTrace }) {
  const { summary } = result;
  const [filter, setFilter] = useState('all'), [limit, setLimit] = useState(80);
  const matches = useMemo(() => result.files.flatMap((file) => file.lines.filter(({ status }) => filter === 'all' || filter === status).map((line) => ({ file, ...line }))), [result, filter]);
  return <section aria-label="Changed line coverage" className="mt-4 grid gap-3">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="mr-auto">{summary.percent === null ? 'No measured additions' : summary.percent + '% of measured additions covered'}</strong>
      <button className="rk-dna-button" type="button" onClick={() => downloadTextFile('changed-lines.json', coverageSummary(result), 'application/json')}>Export line report</button>
    </div>
    <div className="flex flex-wrap gap-1" role="group" aria-label="Filter changed lines">
      {['all', 'missed', 'covered', 'unknown'].map((key) => <button type="button" key={key} className="rk-dna-button" aria-pressed={filter === key}
        onClick={() => { setFilter(key); setLimit(80); }}>{key === 'all' ? 'All lines' : summary[key] + ' ' + key}</button>)}
    </div>
    <p className="text-xs text-[var(--text-secondary)]">Missed lines have zero hits. Unknown lines have no matching measurement and are excluded from the percentage. JSON includes paths and counts only.</p>
    <div className="max-h-80 overflow-auto rounded-md border border-[var(--border-subtle)]">
      {!matches.length && <p className="p-3">No lines match this filter.</p>}
      {matches.slice(0, limit).map(({ file, line, text, status, hits }, i) => <div key={file.path + ':' + line}>
        {matches[i - 1]?.file !== file && <div className="flex flex-wrap items-center gap-2 bg-[var(--bg-panel)] p-2 text-xs wrap-anywhere">
          <strong>{file.path}</strong>{file.note}
          {files.has(file.path) && <button className="rk-dna-button ml-auto" type="button" onClick={() => onTrace(file.path)}>Trace file impact</button>}
        </div>}
        <div className="flex items-start gap-2 px-2 py-1 font-mono text-xs">
          <span className="w-10 shrink-0 text-right">{line}</span>
          <span className={`w-20 shrink-0 ${styles[status]}`}>{status === 'covered' ? hits + (hits === 1 ? ' hit' : ' hits') : status}</span>
          <code className="min-w-0 whitespace-pre-wrap wrap-anywhere">{text}</code>
        </div>
      </div>)}
      {matches.length > limit && <button type="button" className="rk-dna-button" onClick={() => setLimit(limit + 80)}>Show more lines</button>}
    </div>
  </section>;
}

export default function CoverageExplorer({ paths, repository, onTrace }) {
  const dialog = useRef(null);
  const [changed, setChanged] = useState(0);
  const [repo, setRepo] = useState(repository);
  const [diff, setDiff] = useState(''), [report, setReport] = useState(''), [result, setResult] = useState(null), [error, setError] = useState('');
  const files = useMemo(() => new Set(paths?.map((file) => file.path)), [paths]);
  const clear = () => { setError(''); setResult(null); };
  function reset() { clear(); setDiff(''); setReport(''); setChanged((v) => v + 1); }
  if (repo !== repository) { setRepo(repository); reset(); }
  function compare() {
    try { setResult(compareCoverage(diff, report)); setError(''); } catch (e) { setResult(null); setError(e.message); }
  }
  return <>
    <button className="rk-dna-button" type="button" onClick={() => dialog.current.showModal()}>Test coverage</button>
    <dialog className="rk-source-dialog text-sm" aria-label="Test coverage explorer" ref={dialog}>
      <header className="flex items-center justify-between"><h2 className="text-base font-semibold">Test coverage explorer</h2>
        <button className="rk-ws-icon-btn" type="button" aria-label="Close coverage" onClick={() => dialog.current.close()}><X size={16} /></button>
      </header>
      <p className="my-3 text-xs text-[var(--text-secondary)]">Use a unified Git diff and coverage for the same revision. Files stay in this tab, up to 500 KB each. Istanbul coverage uses statement start lines.</p>
      <div key={changed} className="grid gap-3 sm:grid-cols-2">
        <Source title="Git diff" accept=".diff,.patch,.txt" placeholder="Paste output from git diff HEAD" value={diff} onChange={(text) => { clear(); setDiff(text); }} />
        <Source title="Coverage report" accept=".info,.lcov,.json,.txt" placeholder="Paste LCOV or Istanbul coverage-final.json" value={report} onChange={(text) => { clear(); setReport(text); }} />
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button className="rk-cta rk-ws-btn" type="button" disabled={!diff.trim() || !report.trim()} onClick={compare}>Check changed lines</button>
        <button className="rk-dna-button" type="button" onClick={reset}>Clear inputs</button>
      </div>
      {error && <p className={styles.missed} role="alert">{error}</p>}
      {result && <Results result={result} files={files} onTrace={(path) => { dialog.current.close(); onTrace(path); }} />}
    </dialog>
  </>;
}
