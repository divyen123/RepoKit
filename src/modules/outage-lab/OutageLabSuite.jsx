import { Check, ClipboardList, Filter, Power } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSharedTrace } from '../../context/FollowContext.js';
import { copyToClipboard } from '../../core/download.js';
import { groupRoutes } from '../../core/outage/layout.js';
import { switchOff } from '../../core/outage/switchOff.js';
import { fixList, preview, summarize } from '../../core/outage/words.js';
import { EXAMPLE_ANALYSIS, EXAMPLE_FILES, EXAMPLE_NAME } from '../../data/outageExample.js';
import { useMedia } from '../../hooks/useMedia.js';
import { useTraceAnalysis } from '../../hooks/useTraceAnalysis.js';
import OutageMap from './OutageMap.jsx';
import OutagePanel from './OutagePanel.jsx';
import Recovery from './Recovery.jsx';
import Configuration from './Configuration.jsx';
import SlowServices from './SlowServices.jsx';
import './outage-lab.css';

const STEP = 420; // milliseconds that a failure takes along one line, as in outage-lab.css

function Lab({ map, analysis, files, name, firstOff = [], notice, onOpenFile }) {
  const [switched, setSwitched] = useState(firstOff);
  const [picked, setPicked] = useState(null);
  const [open, setOpen] = useState([]);
  const [onlyBroken, setOnlyBroken] = useState(false);
  const isWide = useMedia('(min-width: 1024px)'), isNarrow = useMedia('(max-width: 767px)'), isStill = useMedia('(prefers-reduced-motion: reduce)');
  const [view, setView] = useState(isWide ? 'map' : 'list');
  const [isCopied, setIsCopied] = useState(false);
  const asideRef = useRef(null), last = useRef(null);

  const off = useMemo(() => switched.filter((id) => map.parts.some((part) => part.id === id && part.isLinked)), [switched, map]);
  const state = useMemo(() => switchOff(map, off), [map, off]);
  const groups = useMemo(() => groupRoutes(map), [map]);
  const previews = useMemo(() => new Map(map.parts.map((part) => [part.id, preview(switchOff(map, [part.id]))])), [map]);
  const selected = [...map.parts, ...map.screens, ...groups].some(({ id }) => id === picked) ? picked : null;

  // A failure first reaches the routes and then the screens. Until it arrives, they look as they did before.
  const [travel, setTravel] = useState(() => (firstOff.length ? { part: firstOff[0], step: isNarrow ? 2 : 1, before: switchOff(map, []) } : null));
  useEffect(() => {
    if (!travel) return undefined;
    const timer = setTimeout(() => setTravel(travel.step === 1 ? { ...travel, step: 2 } : null), STEP);
    return () => clearTimeout(timer);
  }, [travel]);

  function change(next) {
    const part = next.find((id) => !off.includes(id));
    setTravel(part ? { part, step: isNarrow ? 2 : 1, before: state } : null);
    setSwitched(next);
    setIsCopied(false);
    if (!next.length) setOnlyBroken(false);
  }
  const toggle = (id) => change(off.includes(id) ? off.filter((other) => other !== id) : [...off, id]);
  function select(id) {
    setPicked(id);
    // A small window shows either the map or the list, so the details open in the list.
    if (id && !isWide) setView('list');
  }
  // Opening or closing the details can remove the button that was used. The keyboard then goes on from the closest one.
  useEffect(() => {
    if (selected !== last.current && document.activeElement === document.body) {
      const rows = [...asideRef.current.querySelectorAll('[data-id]')];
      (selected ? asideRef.current.querySelector('.rk-outage-back') : rows.find((row) => row.dataset.id === last.current))?.focus();
    }
    last.current = selected;
  }, [selected]);

  async function copy() {
    if (await copyToClipboard(fixList(map, off, state, name))) setIsCopied(true);
  }

  return (
    <div className="rk-outage">
      <header className="rk-module-header">
        <p className="rk-outage-summary" role="status">
          {off.length ? summarize(map, off, state) : 'Everything is on. Switch off a part to see which screens tell the user and which ones hide it.'}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Configuration map={map} analysis={analysis} onApply={(ids) => change([...new Set([...off, ...ids])])} />
          <SlowServices map={map} />
          {off.length > 0 && <button type="button" className="rk-dna-button" onClick={() => change([])}><Power aria-hidden="true" /> Turn everything on</button>}
          {off.length > 0 && view === 'map' && <button type="button" className="rk-dna-button" aria-pressed={onlyBroken} onClick={() => setOnlyBroken((is) => !is)}><Filter aria-hidden="true" /> Only what breaks</button>}
          {state.counts.hides > 0 && <button type="button" className="rk-cta rk-ws-btn" onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <ClipboardList aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy fix list'}</button>}
          <div className="rk-dna-segment" role="group" aria-label="View">
            {['map', 'list'].map((id) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{id === 'map' ? 'Map' : 'List'}</button>)}
          </div>
        </div>
      </header>
      {notice}
      {off.length > 1 && <Recovery map={map} off={off} state={state} onRestore={toggle} />}
      <div className="rk-outage-body" data-view={view}>
        {view === 'map' && <OutageMap map={map} groups={groups} isNarrow={isNarrow} state={state} off={off} travel={isStill ? null : travel} open={open} onlyBroken={onlyBroken} selected={selected} previews={previews}
          onToggle={toggle} onSelect={select} onOpen={(id) => setOpen((old) => (old.includes(id) ? old.filter((other) => other !== id) : [...old, id]))} />}
        <aside ref={asideRef} aria-label="Details">
          <OutagePanel map={map} groups={groups} state={state} off={off} selected={selected} previews={previews} files={files} isList={view === 'list'}
            onToggle={toggle} onSelect={select} onOpenFile={onOpenFile} />
        </aside>
      </div>
    </div>
  );
}

function Message({ title, children, actions }) {
  return <div className="rk-empty-state h-full"><p className="text-sm font-semibold">{title}</p><p className="mt-1 max-w-md text-xs text-[var(--text-muted)]" role="status">{children}</p>{actions && <div className="mt-3 flex flex-wrap justify-center gap-2">{actions}</div>}</div>;
}

/** Shows which screens hide a failure when a part of the open project goes down. Everything is read in the browser. */
export default function OutageLabSuite({ active, repoFiles, repoName, onOpenProject, onOpenFile }) {
  const [wantsExample, setWantsExample] = useState(false);
  const isExample = !repoFiles || wantsExample;
  const project = useSharedTrace(), example = useTraceAnalysis(isExample ? EXAMPLE_ANALYSIS : null, EXAMPLE_FILES);
  const analysis = isExample ? example : project;
  const { outage, scan, readOutage } = analysis;
  useEffect(() => { if (active) readOutage(); }, [active, readOutage]);

  const { map } = outage || {}, error = outage?.error || (!map && scan?.error);
  const openExample = <button type="button" className="rk-dna-button" onClick={() => setWantsExample(true)}>Show the example app</button>;
  if (error) return <Message title="No map for this project" actions={!isExample && openExample}>{error}</Message>;
  if (!map) {
    const { done, total } = outage || scan || {};
    return <Message title="Reading how failures travel">{total ? `${outage ? 'Following calls in' : 'Reading'} file ${done} of ${total}…` : 'Starting…'}</Message>;
  }
  if (!map.parts.some((part) => part.isLinked)) {
    return (
      <Message title="Nothing to switch off in this project" actions={<><Configuration map={map} analysis={analysis} />{openExample}</>}>
        No database, outside service or API route was found that a screen depends on. Outage Lab reads JavaScript and TypeScript, with routes from Express, Fastify, Hono, Koa, Next.js and SvelteKit.
      </Message>
    );
  }
  const database = map.parts.find((part) => part.kind === 'database' && part.name === 'PostgreSQL');
  return (
    <Lab key={isExample ? 'example' : repoName} map={map} files={isExample ? EXAMPLE_FILES : repoFiles} name={isExample ? EXAMPLE_NAME : repoName}
      analysis={analysis} firstOff={isExample && database ? [database.id] : []} onOpenFile={isExample ? null : onOpenFile}
      notice={isExample && (
        <div className="rk-outage-notice">
          <p>This is an example shop. {repoFiles ? 'Your own project is still open.' : 'Open a project to map your own app. Nothing leaves your browser.'}</p>
          <button type="button" className="rk-dna-button" onClick={repoFiles ? () => setWantsExample(false) : onOpenProject}>{repoFiles ? 'Back to my project' : 'Open a project'}</button>
        </div>
      )} />
  );
}
