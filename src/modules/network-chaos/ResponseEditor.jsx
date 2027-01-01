import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { downloadTextFile } from '../../core/download.js';
import { changeField, fixtureError, playwrightFixture, readFixture } from '../../core/helper/fixture.js';
import { isData } from '../../core/helper/chaos.js';
import { METHODS } from '../../core/helper/scenario.js';

function Tree({ value, path = [], select, selected }) {
  const [size, setSize] = useState(30);
  const nested = value !== null && typeof value === 'object';
  const entries = nested ? Object.entries(value) : [];
  const name = path.at(-1) ?? 'Response';
  const button = <button type="button" className="rk-dna-button my-0.5 max-w-full truncate" aria-pressed={selected === JSON.stringify(path)}
    onClick={() => select(path, value)}>{name} · {nested ? (Array.isArray(value) ? 'Array' : 'Object') + ' (' + entries.length + ')' : JSON.stringify(value).slice(0, 72)}</button>;
  return nested ? <details open={!path.length}>
    <summary className="cursor-pointer">{button}</summary>
    <div className="ml-3 grid grid-cols-1 justify-items-start border-l border-[var(--border-subtle)] pl-2">
      {entries.slice(0, size).map(([key, child]) => <Tree key={key} value={child} path={[...path, key]} select={select} selected={selected} />)}
      {entries.length > size && <button type="button" className="rk-dna-button" onClick={() => setSize(size + 30)}>Show more fields</button>}
    </div>
  </details> : button;
}

export default function ResponseEditor({ home, requests, apply, supported }) {
  const dialog = useRef(null);
  const [fixture, setFixture] = useState({ method: 'GET', url: home + '/api/weather', body: '["Today: cloudy", "Tomorrow: rain"]' });
  const [saved, setSaved] = useState([]), [name, setName] = useState('');
  const [path, setPath] = useState([]), [draft, setDraft] = useState(''), [error, setError] = useState('');
  const problem = fixtureError(fixture) || (!isData(fixture.url) && 'Choose an API URL.');
  const parsed = useMemo(() => {
    try { return { value: readFixture(fixture.body) }; } catch (err) { return { error: err.message }; }
  }, [fixture.body]);
  function load(next) {
    setFixture(next); setPath([]); setDraft(''); setError('');
  }
  function edit(action, value) {
    try { load({ ...fixture, body: changeField(fixture.body, path, action, value) }); }
    catch (err) { setError(err.message); }
  }
  const captured = requests.filter((req) => METHODS.includes(req.method) && req.answer && isData(req.url)).toReversed();
  return <>
    <button className="rk-dna-button" type="button" onClick={() => dialog.current.showModal()}>Response editor</button>
    <dialog className="rk-source-dialog" ref={dialog} aria-label="Response editor">
      <div className="grid grid-cols-1 gap-3 text-xs wrap-anywhere">
        <header className="flex items-center justify-between"><h2 className="text-base font-semibold">Response editor</h2>
          <button className="rk-ws-icon-btn" type="button" aria-label="Close editor" onClick={() => dialog.current.close()}><X size={16} /></button>
        </header>
        <p>Paste JSON or load a captured answer. A mock returns 200 for the exact method, origin and path, ignoring query strings. Matching requests skip the server until stopped. Other requests, including writes, proceed normally.</p>
        <select aria-label="Captured answer" className="rk-ws-input min-w-0" value="" onChange={(e) => {
          const req = captured.find((row) => String(row.id) === e.target.value);
          if (req) { const url = new URL(req.url); load({ method: req.method, url: url.origin + url.pathname, body: req.answer }); }
        }}>
          <option value="">{captured.length ? 'Load a captured answer' : 'No answers captured yet'}</option>
          {captured.map((row) => <option key={row.id} value={row.id}>#{row.id} · {row.method} {new URL(row.url).pathname} · {row.status}</option>)}
        </select>
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
          <select aria-label="Mock method" className="rk-ws-input" value={fixture.method} onChange={(e) => setFixture({ ...fixture, method: e.target.value })}>
            {METHODS.map((method) => <option key={method}>{method}</option>)}
          </select>
          <input aria-label="Mock URL" className="rk-ws-input min-w-0 flex-1" value={fixture.url} onChange={(e) => setFixture({ ...fixture, url: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <textarea aria-label="Response JSON" className="rk-ws-input w-full font-mono" style={{ height: '14rem' }} value={fixture.body}
            onChange={(e) => load({ ...fixture, body: e.target.value })} autoComplete="off" spellCheck={false} />
          <div className="h-56 overflow-auto rounded-md border border-[var(--border-subtle)] p-2">
            {!parsed.error && <Tree value={parsed.value} selected={JSON.stringify(path)} select={(keys, value) => {
              setPath(keys); setDraft(JSON.stringify(value)); setError('');
            }} />}
          </div>
        </div>
        {!parsed.error && <>
          <b>Selected · {path.length ? JSON.stringify(path) : 'Entire response'}</b>
          <div className="flex flex-wrap gap-1.5">
            <input className="rk-ws-input min-w-0 grow basis-40" aria-label="Replacement JSON" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder='JSON value, e.g. "test" or 42' />
            <button type="button" className="rk-dna-button" onClick={() => edit('set', draft)}>Replace</button>
            <button type="button" className="rk-dna-button" disabled={!path.length} onClick={() => edit('remove')}>Remove field</button>
            {['null', '""', '[]', '{}', 'false', '0'].map((value) => <button type="button" className="rk-dna-button" key={value} onClick={() => edit('set', value)}>{value}</button>)}
            <button type="button" className="rk-dna-button" onClick={() => edit('repeat')}>Repeat array ×10</button>
          </div>
        </>}
        {(error || problem) && <p role="alert" className="text-[var(--err-text)]">{error || problem}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <input className="rk-ws-input basis-44" placeholder="Fixture name" aria-label="Fixture name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <button type="button" className="rk-dna-button" disabled={!!problem || !name.trim() || saved.length >= 20}
            onClick={() => { setSaved([...saved, { name: name.trim(), fixture }]); setName(''); }}>Save fixture</button>
          {saved.map((item, i) => <span className="flex" key={i}>
            <button type="button" className="rk-dna-button" onClick={() => load(item.fixture)}>{item.name}</button>
            <button type="button" className="rk-ws-icon-btn" aria-label={'Delete ' + item.name} onClick={() => setSaved(saved.filter((other) => item !== other))}><X size={12} /></button>
          </span>)}
        </div>
        <p>Fixtures stay in this tab. The Playwright file includes the URL and response. Remove sensitive values first. Starting a mock replaces other levers and scenarios.</p>
        {!supported && <p>Connect an app with the current helper to use a mock.</p>}
        <footer className="flex flex-wrap justify-end gap-2">
          <button type="button" className="rk-dna-button" disabled={!!problem} onClick={() => downloadTextFile('response-mock.js', playwrightFixture(fixture))}>Export Playwright mock</button>
          <button type="button" className="rk-cta rk-ws-btn" disabled={!!problem || !supported} onClick={() => { apply(fixture); dialog.current.close(); }}>Start mock</button>
        </footer>
      </div>
    </dialog>
  </>;
}
