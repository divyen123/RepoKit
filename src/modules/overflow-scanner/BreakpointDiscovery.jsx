import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { downloadTextFile } from '../../core/download.js';
import { breakpointReport, initialRange, presets, scanRange } from '../../core/page/breakpoints.js';
import { sampleName } from '../../core/page/localization.js';
import { createPacer, useHiddenFrame } from '../../hooks/useHiddenFrame.js';
import { scanBreakpoints } from '../../page/breakpointScan.js';

function Run({ page, changes, sample, range, finish }) {
  const ready = useHiddenFrame(page, true);
  const [done, setDone] = useState(0);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const pace = createPacer(controller.signal, ready.doc);
    scanBreakpoints(ready, changes, sample, range, pace, setDone)
      .then((rows) => { if (!controller.signal.aborted) finish({ rows, range }); })
      .catch(() => { if (!controller.signal.aborted) finish({ error: 'Could not measure this page. Reopen it and try again.' }); });
    return () => controller.abort();
  }, [ready, changes, sample, range, finish]);
  return <div role="status">Scanning {done} of {range.count} widths <progress value={done} max={range.count} /></div>;
}

export default function BreakpointDiscovery({ page, changes, sample }) {
  const dialog = useRef(null);
  const [values, setValues] = useState(() => initialRange('standard'));
  const [job, setJob] = useState(null), [limit, setLimit] = useState(80);
  const range = scanRange(values), busy = !!(job && !job.rows && !job.error);
  const change = (next) => { setValues(next); setJob(null); setLimit(80); };
  const field = (key, title) => <label>{title}<input type="number" className="rk-ws-input" value={values[key]}
    onChange={(e) => change({ ...values, [key]: e.target.value })} /></label>;
  return <>
    <button type="button" className="rk-dna-button" onClick={() => dialog.current.showModal()}>Find breakpoints</button>
    <dialog className="rk-source-dialog rk-breakpoints" aria-label="Breakpoint discovery" ref={dialog} onClose={() => setJob(null)}>
      <header><h2>Breakpoint discovery</h2><button type="button" className="rk-ws-icon-btn" aria-label="Close breakpoint discovery" onClick={() => dialog.current.close()}><X size={16} /></button></header>
      <p>Checks every pixel width on a separate copy with your edits and current localization. Script-driven changes are excluded.</p>
      <fieldset disabled={busy}>
        <label>Viewport preset<select className="rk-ws-input" value={values.profile} onChange={(e) => change(initialRange(e.target.value))}>
          {Object.entries(presets).map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        {field('start', 'First width (px)')}{field('end', 'Last width (px)')}{field('height', 'Screen height (px)')}
        {values.profile === 'keyboard' && field('keyboard', 'Keyboard height (px)')}
        <label><input type="checkbox" checked={values.touch} onChange={(e) => change({ ...values, touch: e.target.checked })} /> Check touch targets</label>
      </fieldset>
      {range.error || job?.error ? <p role="alert">{range.error || job.error}</p> :
        <p>{range.count} widths · {range.visibleHeight}px visible height · {sampleName(sample)}</p>}
      <header>
        {busy ? <button type="button" className="rk-dna-button" onClick={() => setJob(null)}>Cancel scan</button> :
          <button type="button" className="rk-cta rk-ws-btn" disabled={!!range.error} onClick={() => setJob({ range })}>Scan widths</button>}
        {job?.rows && <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('breakpoints.json',
          JSON.stringify(breakpointReport(range, job.rows, sampleName(sample)), null, 2), 'application/json')}>Export breakpoints</button>}
      </header>
      {busy && <Run page={page} changes={changes} sample={sample} range={job.range} finish={setJob} />}
      {job?.rows && <>
        <strong role="status">{job.rows.length} affected ranges · {range.count} widths checked</strong>
        <p>Suggested media queries describe the measured ranges at this height. Failures at either edge may extend beyond the scan.</p>
        {job.rows.slice(0, limit).map((row, i) =>
          <article key={i}><header><b>{row.name}</b><strong>{row.start}–{row.end}px</strong></header>
            <p>{row.problem} · up to {row.maxPixels}px</p>
            <code>{row.selector}</code>
            <div>{row.query || 'Affects the entire scan. Review the base styles.'}</div>
          </article>)}
        {job.rows.length > limit && <button type="button" className="rk-dna-button" onClick={() => setLimit(limit + 80)}>Show more ranges</button>}
      </>}
    </dialog>
  </>;
}
