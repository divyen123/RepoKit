import { ArrowRight, Check, ClipboardList, Columns3, LayoutPanelTop, Monitor, Smartphone, Tablet, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOpenSuite } from '../../../context/SuiteLink.js';
import { STATES, title } from '../../../core/assets/components/catalog.js';
import { workbenchSnapshot } from '../../../core/assets/workflow/snapshot.js';
import { issuesFor, previewPosition, screensFor, testReport } from '../../../core/assets/workflow/screens.js';
import { clampWidth, NARROWEST, WIDEST } from '../../../core/page/widths.js';
import { copyToClipboard } from '../../../core/download.js';
import { usePreviewSize } from '../../../hooks/usePreviewSize.js';
import { frameHtml } from '../../../page/frame.js';
import { measureWorkbench } from '../../../page/workbench.js';
import './test.css';

function Screen({ screen, html, result, ready, inspect }) {
  const host = useRef(null), size = usePreviewSize(host);
  const { label, id, width, height } = screen;
  const Icon = { phone: Smartphone, foldable: Columns3, tablet: Tablet, desktop: Monitor, custom: LayoutPanelTop }[id];
  const issues = result && issuesFor(result);
  return (
    <section className="rk-test-screen" aria-label={label + ' check'}>
      <header><Icon aria-hidden="true" /><h3>{label}</h3><span>{width} × {height}</span></header>
      <div ref={host}>
        <iframe title={label + ' component preview'} sandbox="allow-same-origin" tabIndex={-1} srcDoc={html}
          style={{ width, height, ...previewPosition(size, result) }}
          onLoad={(event) => {
            const doc = event.currentTarget.contentDocument;
            if (doc?.querySelector('main > [data-rk]')) ready(measureWorkbench(doc, id !== 'desktop' && width < 1024));
          }} />
      </div>
      {result ? <>
        <footer>
          <span data-issues={!!issues.length}>{issues.length ? issues.length + (issues.length === 1 ? ' issue' : ' issues') : <><Check /> No issues detected</>}</span>
          <span>{result.boxWidth} × {result.boxHeight}px</span>
        </footer>
        {issues.length > 0 && <details>
          <summary>View findings</summary>
          {issues.map(({ text, part, check }, index) => <p key={index}>{text}
            {part && <button type="button" className="rk-dna-button" onClick={() => inspect(width, { part, text })}>Inspect</button>}
            {check && <button type="button" className="rk-dna-button" onClick={() => inspect(width)}>Check contrast</button>}
          </p>)}
        </details>}
      </> : <p role="status">Measuring…</p>}
    </section>
  );
}

function TestScreens({ snapshot, width, review }) {
  const { page } = snapshot, screens = screensFor(width);
  const [results, setResults] = useState({}), [message, setMessage] = useState('');
  const html = useMemo(() => frameHtml(page.html), [page]);
  const done = screens.every(({ id }) => results[id]);
  const count = done && screens.filter(({ id }) => issuesFor(results[id]).length).length;
  async function copy() {
    const response = await copyToClipboard(testReport(page.title, screens, results));
    setMessage(response.ok ? 'Copied' : 'Clipboard unavailable');
  }
  return <>
    <div className="rk-test-summary">
      <span role="status">{!done ? 'Checking screens…' : count ? `Check ${count} of ${screens.length} screens` : `All ${screens.length} screens fit`}</span>
      <button type="button" className="rk-dna-button" disabled={!done} onClick={copy}><ClipboardList />{message || 'Copy report'}</button>
    </div>
    <div className="rk-test-list rk-scroll">
      {screens.map((screen) => <Screen key={screen.id} screen={screen} html={html} result={results[screen.id]}
        ready={(result) => setResults((old) => ({ ...old, [screen.id]: result }))}
        inspect={(at, issue) => review(issue ? 'layout-debugger' : 'ui-check', at, issue)} />)}
    </div>
  </>;
}

export default function TestDialog({ test, active, close }) {
  const open = useOpenSuite(), dialog = useRef(null);
  const [state, setState] = useState(test.state), [custom, setCustom] = useState(''), [width, setWidth] = useState(null);
  const [alt, setAlt] = useState(test.media?.alt || '');
  const snapshot = useMemo(() => workbenchSnapshot({ ...test, state, media: test.media && { ...test.media, alt } }), [test, state, alt]);
  const { page, node } = snapshot;
  useEffect(() => {
    if (!active) return;
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, [active]);
  function review(id, at = width || 390, issue) {
    open(id, { kind: 'workbench', page: { ...page, width: at },
      target: issue && { kind: 'overflow', pageKey: page.key, width: at, ...issue } });
  }
  return (
    <dialog ref={dialog} className="rk-test-dialog" aria-label="Responsive test" onCancel={close}>
      <header>
        <div><h2>Responsive test</h2><p>{page.title}</p></div>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close responsive test" onClick={close}><X /></button>
      </header>
      <div className="rk-test-controls">
        {test.design ? <label>State
          <select className="rk-ws-input" value={state} onChange={(e) => setState(e.target.value)}>
            {STATES.map((id) => <option key={id} value={id}>{title(id)}</option>)}
          </select>
        </label> : <label>Alt text
          <input className="rk-ws-input" value={alt} maxLength={200} onChange={(e) => setAlt(e.target.value)} />
        </label>}
        <form onSubmit={(e) => { e.preventDefault(); setWidth(custom ? clampWidth(Number(custom)) : null); }}>
          <label>Custom width
            <input type="number" min={NARROWEST} max={WIDEST} className="rk-ws-input" placeholder="320" value={custom}
              onChange={(e) => setCustom(e.target.value)} />
          </label>
          <button className="rk-dna-button" type="submit" disabled={!custom}>{width ? 'Update' : 'Add screen'}</button>
          {width && <button type="button" className="rk-ws-icon-btn" aria-label="Remove custom screen" onClick={() => { setCustom(''); setWidth(null); }}><X /></button>}
        </form>
      </div>
      <p>{test.media?.poster ? 'The model uses a static poster with a download link. ' : ''}Previews zoom to fit. Sizes are measured at each screen width.</p>
      {active && <TestScreens key={page.key + '-' + width} snapshot={snapshot} width={width} review={review} />}
      <footer>
        <p>Check this layout in another module. Page Builder inserts an editable copy without scripts.</p>
        <div className="rk-fe-tools">
          <button type="button" className="rk-dna-button" onClick={() => review('ui-check')}>UI Check</button>
          <button type="button" className="rk-dna-button" onClick={() => review('layout-debugger')}>Layout Debugger</button>
          <button type="button" className="rk-dna-button" onClick={() => review('overflow-scanner')}>Overflow Scanner</button>
          <button type="button" className="rk-cta rk-ws-btn" onClick={() => {
            test.retain?.();
            open('page-builder', { kind: 'insert-workbench', node });
          }}>
            Insert in Page Builder <ArrowRight />
          </button>
        </div>
      </footer>
    </dialog>
  );
}
