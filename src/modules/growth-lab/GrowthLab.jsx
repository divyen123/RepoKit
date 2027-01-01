import { Check, ClipboardList, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copyToClipboard } from '../../core/download.js';
import { rowsAt } from '../../core/growth/curve.js';
import { createEstimator } from '../../core/growth/estimate.js';
import { START } from '../../core/growth/overview.js';
import { fixReport, fullNumber, plural, verdict } from '../../core/growth/words.js';
import { useGrowthCurves } from '../../hooks/useGrowthCurves.js';
import { useGrowthSlider } from '../../hooks/useGrowthSlider.js';
import TrafficSimulator from './TrafficSimulator.jsx';
import Distribution from './Distribution.jsx';
import { useMedia } from '../../hooks/useMedia.js';
import Fixes from './Fixes.jsx';
import HowItCounts from './HowItCounts.jsx';
import Lanes from './Lanes.jsx';
import RouteDetails from './RouteDetails.jsx';
import Rule from './Rule.jsx';

const SETTLE = 420, SPEAK = 700, COPIED = 1600; // milliseconds: for curves that change shape, before a screen reader hears the news, and for “Copied”

/** All routes of a project on one slider. `model` comes from the worker, together with its `overview`. `counted` replaces that overview once other settings are chosen. */
export default function GrowthLab({ active, model, counted, onRecount, name, notice, onOpenFile }) {
  const isWide = useMedia('(min-width: 1024px)'), isStill = useMedia('(prefers-reduced-motion: reduce)');
  const { place, isPlaying, move, toggle } = useGrowthSlider(active, isStill);
  const options = counted?.options || START, [asked, setAsked] = useState(options), isCounting = JSON.stringify(asked) !== JSON.stringify(options); // new settings take a moment to show
  const [switched, setSwitched] = useState([]), [search, setSearch] = useState('');
  const [opened, setOpened] = useState('routes'); // 'routes', 'fixes', 'counts', or the id of a route
  const [isCopied, setIsCopied] = useState(false), [spoken, setSpoken] = useState(''), [isSettling, setIsSettling] = useState(false);
  const root = useRef(null), last = useRef('routes');

  const routes = useMemo(() => new Map(model.routes.map((route) => [route.id, route])), [model]), quiet = useMemo(() => model.routes.filter((route) => !route.steps.length), [model]);
  const { lanes: ranked, top, unseen, fixes } = counted || model.overview, before = useMemo(() => createEstimator(model, options), [model, options]);
  const tried = useMemo(() => fixes.filter((fix) => switched.includes(fix.id)), [fixes, switched]);
  const estimate = useMemo(() => (tried.length ? createEstimator(model, { ...options, fixes: tried, base: before }) : before), [model, options, tried, before]);
  const touched = useMemo(() => new Set(tried.flatMap((fix) => fix.touched)), [tried]), { curves, isReady } = useGrowthCurves(ranked, estimate, touched);

  const rows = rowsAt(place);
  const lanes = useMemo(() => ranked.map((lane) => {
    const { id } = lane.route, total = estimate.sums(lane.route, rows), was = touched.has(id) ? before.sums(lane.route, rows).read : total.read;
    // With fixes on, the curve from before stays as a thin line behind the new one.
    return { ...lane, curve: curves.get(id) || lane.curve, old: curves.has(id) ? lane.curve : null, total, baseRead: was, was: Math.round(was) !== Math.round(total.read) ? was : null };
  }), [ranked, curves, touched, estimate, before, rows]);
  const details = useMemo(() => routes.has(opened) && estimate(routes.get(opened), rows), [routes, opened, estimate, rows]);
  const levels = [0, 1, 2].map((level) => lanes.filter(({ total }) => total.level === level).length), text = verdict(rows, levels, tried.length);
  const page = ['fixes', 'counts'].includes(opened) || routes.has(opened) ? opened : 'routes', picked = lanes.find(({ route }) => route.id === page);

  const toggleFix = useCallback((fix) => {
    setIsSettling(true);
    // An index for a sorted list only helps once that list has a limit, so the two go together.
    setSwitched((old) => (old.includes(fix.id) ? old.filter((id) => id !== fix.id && fixes.find((other) => other.id === id)?.needs !== fix.id) : [...new Set([...old, fix.id, ...(fix.needs ? [fix.needs] : [])])]));
  }, [fixes]);
  function change(next) { setAsked(next); onRecount(next); }
  function toggleAll() {
    setIsSettling(true);
    setSwitched(tried.length === fixes.length ? [] : fixes.map((fix) => fix.id));
  }
  useEffect(() => {
    if (!isSettling || !isReady) return undefined;
    const timer = setTimeout(() => setIsSettling(false), SETTLE);
    return () => clearTimeout(timer);
  }, [isSettling, isReady, switched]);
  useEffect(() => { const timer = setTimeout(() => setSpoken(text), SPEAK); return () => clearTimeout(timer); }, [text]);
  // Opening or closing a page can remove the button that was used. The keyboard then goes on from the closest one.
  useEffect(() => {
    if (page !== last.current) {
      if (document.activeElement === document.body) root.current.querySelector(page === 'routes' ? `[data-route="${last.current}"]` : '.rk-growth-back')?.focus();
      if (!isWide && page !== 'routes') {
        const main = root.current.querySelector('.rk-growth-main');
        main.scrollTop = 0;
        root.current.scrollTop = Math.min(root.current.scrollTop, main.offsetTop); // on a phone everything scrolls, up to the scale
      }
    }
    last.current = page;
  }, [page, isWide]);

  // The corner of the scale names the numbers below it. Without lanes there, it sums up what the slider and the switches do.
  const corner = isWide || page === 'routes' ? ['Rows read', 'by one request'] : picked ? [fullNumber(picked.total.read), 'rows read'] : [`${levels[2]} heavy`, `${levels[1]} getting heavy`];
  async function copy() {
    if (!await copyToClipboard(fixReport(name, model, tried.length ? tried : fixes, before))) return;
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), COPIED);
  }

  const back = { backText: isWide ? 'All fixes' : 'All routes', onBack: () => setOpened('routes') }, shared = { fixes, routes, switched, onToggle: toggleFix, onOpenFile };
  const panel = picked ? <RouteDetails key={picked.route.id} route={picked.route} tables={model.tables} total={details} curve={picked.curve} before={before} estimate={estimate} {...shared} {...back} />
    : page === 'counts' ? <HowItCounts model={model} options={asked} onChange={change} onOpenFile={onOpenFile} {...back} />
      : (
        <>
          <div className="rk-fixes-head">
            <h2>{fixes.length ? <>What helps <span>{fixes.length}</span></> : 'Nothing to fix'}</h2>
            {fixes.length > 1 && <button type="button" className="rk-dna-button" onClick={toggleAll}>{tried.length === fixes.length ? 'Turn all off' : 'Try all'}</button>}
            <p>{fixes.length ? 'Switch a fix on to see the curves drop. The numbers are for a million rows in every table.' : 'No index, limit or combined query would make a route much lighter.'}</p>
          </div>
          {fixes.length > 0 && <Fixes {...shared} />}
          {model.dialect === 'postgres' && fixes.some((fix) => fix.kind === 'index') && <p className="rk-growth-note">PostgreSQL blocks changes to a table while it builds an index. <code>CREATE INDEX CONCURRENTLY</code> keeps a busy table open.</p>}
        </>
      );

  return (
    <div ref={root} className="rk-growth rk-scroll" data-settling={isSettling || undefined} data-counting={isCounting || undefined}>
      <header className="rk-module-header">
        <p className="rk-growth-summary" aria-hidden="true">{text}</p>
        <p className="sr-only" role="status">{spoken}</p>
        <div className="rk-growth-actions">
          <Distribution model={model} lanes={lanes} rows={rows} options={options} fixes={tried} selected={picked?.route.id}
            onPause={() => move(place)} disabled={isCounting} />
          <TrafficSimulator lanes={lanes} rows={rows} options={options} quiet={quiet.length} tried={tried} fixes={fixes}
            onToggle={toggleFix} onPause={() => move(place)} disabled={isCounting} />
          {!isWide && <div className="rk-dna-segment" role="group" aria-label="View">{[['routes', 'Routes'], ['fixes', 'Fixes']].map(([id, label]) => <button key={id} type="button" aria-pressed={page === id || (id === 'routes' && Boolean(picked))} onClick={() => setOpened(id)}>{label}</button>)}</div>}
          <button type="button" className="rk-dna-button" data-route="counts" aria-pressed={page === 'counts'} onClick={() => setOpened(page === 'counts' ? 'routes' : 'counts')}><SlidersHorizontal aria-hidden="true" /> How it counts</button>
          {fixes.length > 0 && <button type="button" className="rk-cta rk-ws-btn" onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <ClipboardList aria-hidden="true" />} {isCopied ? 'Copied' : tried.length ? `Copy ${plural(tried.length, 'fix', 'fixes')}` : 'Copy fix list'}</button>}
        </div>
      </header>
      {notice}
      {unseen > 0 && options.unseen === 'exist' && (
        <div className="rk-growth-notice">
          <p>{plural(unseen, 'route')} {unseen === 1 ? 'uses' : 'use'} a table that this project does not describe. Growth Lab assumes that it has the indexes it needs.</p>
          <button type="button" className="rk-dna-button" onClick={() => change({ ...asked, unseen: 'missing' })}>Assume none</button>
        </div>
      )}
      <div className="rk-growth-body">
        <section className="rk-growth-main rk-scroll" aria-label="Routes" aria-busy={isCounting || undefined} style={{ '--at': place }}>
          <Rule place={place} rows={rows} isPlaying={isPlaying} corner={corner} onMove={move} onPlay={toggle} />
          {isWide || page === 'routes'
            ? <Lanes lanes={lanes} quiet={quiet} levels={levels} place={place} top={top} picked={picked?.route.id} search={search} onSearch={setSearch} onPick={(id) => setOpened(id === page ? 'routes' : id)} onMove={move} onOpenFile={onOpenFile} />
            : <div className="rk-growth-panel">{panel}</div>}
        </section>
        {isWide && <aside key={page} className="rk-scroll" aria-label="Details"><div className="rk-growth-panel">{panel}</div></aside>}
      </div>
    </div>
  );
}
