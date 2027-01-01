import { Bug, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { debugDraft, inspectFrame, traceFrames } from '../core/smartContext/trace.js';

function Frame({ frame, analysis, files, choose, first }) {
  const info = useMemo(() => inspectFrame(frame, analysis, files), [frame, analysis, files]);
  return (
    <details open={first || undefined} className="rk-ws-panel space-y-2">
      <summary className="cursor-pointer font-mono-code [overflow-wrap:anywhere]">
        {frame.path || frame.leaf}:{frame.line}{frame.column ? ':' + frame.column : ''}
        {!info && (frame.options.length ? ' · Choose a match' : ' · No matching source')}
      </summary>
      {!frame.exact && frame.options.length > 0 && <select className="rk-ws-input w-full" value={frame.path || ''}
        aria-label={'Source for ' + frame.leaf} onChange={(event) => choose(event.target.value)}>
        <option value="">Skip this frame</option>
        {frame.options.map((path) => <option key={path}>{path}</option>)}
      </select>}
      {info && <>
        {info.symbol && <p>Nearest declaration · <b>{info.symbol.name}</b> on line {info.symbol.line}</p>}
        {info.excerpt.length ? <pre className="rk-scroll overflow-auto rounded-md bg-[var(--bg-panel)] p-2">
          {info.excerpt.map(({ line, text }) => <span className={line === frame.line ? 'block bg-[var(--accent-soft)] font-bold' : 'block'} key={line}>
            {line === frame.line ? '→ ' : '  '}{line}  {text}
          </span>)}
        </pre> : <p>Line outside this file. Check the source version or use a trace with original locations.</p>}
        {[['Imported by', info.callers], ['Imports', info.imports], ['Related tests', info.tests]].map(([title, paths]) =>
          <p key={title} className="[overflow-wrap:anywhere]"><b>{title}</b> · {paths.slice(0, 6).join(', ') || 'None detected'}{paths.length > 6 && ` (+${paths.length - 6})`}</p>)}
      </>}
    </details>
  );
}

export default function DebugError({ analysis, files, apply }) {
  const dialog = useRef(null);
  const [text, setText] = useState(''), [frames, setFrames] = useState([]);
  const [checked, setChecked] = useState(false);
  const matched = frames.filter((item) => item.path);
  function reset() { setFrames([]); setChecked(false); }
  function find() {
    setFrames(traceFrames(text, analysis, files).map((frame) => ({ ...frame, exact: !!frame.path })));
    setChecked(true);
  }
  return <>
    <button type="button" className="rk-dna-button" onClick={() => dialog.current.showModal()}><Bug aria-hidden="true" /> Debug from Error</button>
    <dialog ref={dialog} className="rk-source-dialog space-y-3 text-xs" aria-label="Debug from Error" onClose={() => { reset(); setText(''); }}>
      <header className="flex items-center justify-between"><h2 className="text-sm font-semibold">Debug from Error</h2>
        <button className="rk-ws-icon-btn" aria-label="Close debugger" type="button" onClick={() => dialog.current.close()}><X /></button>
      </header>
      <label className="rk-handoff-adv-field"><span>Paste a stack trace</span>
        <textarea rows={5} maxLength={32000} placeholder="at loadTasks (src/utils/storage.js:6:12)"
          value={text} onChange={(e) => { setText(e.target.value); reset(); }} />
      </label>
      <p className="rk-dna-hint">The trace stays here. Only the error type, matched project locations and related test names go into your task.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="rk-dna-button" disabled={!text.trim()} onClick={find}>Find source</button>
        {checked && <span role="status">{frames.length ? `${matched.length} of ${frames.length} frames matched` : 'No project locations detected. Include file names and line numbers.'}</span>}
        <button type="button" className="rk-cta rk-ws-btn ml-auto" disabled={!matched.length}
          onClick={() => { apply(debugDraft(text, frames, analysis, files)); dialog.current.close(); }}>Use as development task</button>
      </div>
      {frames.map((frame) => <Frame key={frame.key} frame={frame} analysis={analysis} files={files} first={frame === matched[0]}
        choose={(path) => setFrames(frames.map((f) => f === frame ? { ...f, path } : f))} />)}
    </dialog>
  </>;
}
