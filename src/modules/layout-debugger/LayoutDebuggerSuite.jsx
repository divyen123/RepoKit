import { usePageEditor } from '../../hooks/usePageEditor.js';
import EditorBar from '../frontend/EditorBar.jsx';
import { useCallback, useMemo, useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { clampWidth, deviceName } from '../../core/page/widths.js';
import { useCauses } from '../../hooks/useCauses.js';
import { useLiveDoc } from '../../hooks/useLiveDoc.js';
import { useScreenCopy } from '../../hooks/useScreenCopy.js';
import { byId, nameOf, reveal } from '../../page/frame.js';
import { containersFor, previewContainer } from '../../page/containers.js';
import ContainerInspector from './ContainerInspector.jsx';
import ShiftInspector from './ShiftInspector.jsx';
import ChangeList from '../frontend/ChangeList.jsx';
import PageBar from '../frontend/PageBar.jsx';
import PageFrame from '../frontend/PageFrame.jsx';
import PageNotice from '../frontend/PageNotice.jsx';
import RenderingStatus from '../frontend/RenderingStatus.jsx';
import { useRendering } from '../../hooks/useRendering.js';
import Cause from './Cause.jsx';
import RuleFight from './RuleFight.jsx';
import './layout-debugger.css';

const TONES = { culprit: 'wrong', target: 'pick', rival: 'rival' };

/** Lines from the part to the box that stops it. */
function Wires({ boxes, cause }) {
  const at = (id) => boxes.find((box) => box.id === id), from = cause && at(cause.target);
  const ends = [...new Set([cause?.culprit, cause?.rival])].filter((id) => id && id !== cause.target).map((id) => [id, at(id)]).filter(([, box]) => box);
  if (!from || !ends.length) return null;
  const x = from.left + Math.min(from.width / 2, 60), y = from.top + from.height / 2;
  return <svg className="rk-why-wires" aria-hidden="true">{ends.map(([id, box]) => { const endX = box.left + 14, endY = Math.max(14, box.top + 14); return <g key={id} data-tone={id === cause.culprit ? 'wrong' : 'rival'}><path d={`M${x} ${y}C${x} ${(y + endY) / 2} ${endX} ${(y + endY) / 2} ${endX} ${endY}`} /><circle cx={endX} cy={endY} r="4.5" /></g>; })}<circle cx={x} cy={y} r="4.5" data-tone="pick" /></svg>;
}

/** Finds layout rules that fail without a word, and shows which part around them is the reason. */
export default function LayoutDebuggerSuite({ active, focus }) {
  const openSuite = useOpenSuite();
  const [finding, setFinding] = useState(null);
  const [probe, setProbe] = useState(null), [reading, setReading] = useState(null);
  const { page, changes, addChange } = usePage();
  const [place, setPlace] = useState({ page, width: clampWidth(page.width) }), [doc, setDoc] = useLiveDoc(active), [tab, setTab] = useState('found'), [picked, setPicked] = useState(null), [opened, setOpened] = useState(null), [isBig, setIsBig] = useState(false);
  if (place.page !== page) { setPlace({ page, width: clampWidth(page.width) }); setTab('found'); setPicked(null); setOpened(null); setFinding(null); }
  if (focus?.kind === 'overflow' && focus.pageKey === page.key && finding !== focus) {
    setFinding(focus); setPlace({ page, width: focus.width }); setIsBig(false);
    setPicked(focus.part); setOpened(null); setTab('part');
  }
  const { width } = place, setWidth = useCallback((next) => { setProbe(null); setPlace((old) => ({ ...old, width: next })); }, []);
  const { view, isTurning } = useScreenCopy(page, width, active);
  const preview = useRendering(isTurning ? null : doc);
  const { causes, part, isBusy, fightFor } = useCauses({ page: view, changes, width, picked, isOn: active, rendering: preview.data });
  const list = tab === 'part' ? part?.causes : tab === 'found' ? causes : null, cause = list?.find(({ id }) => id === opened);
  if (probe && tab !== 'container') setProbe(null);
  const choices = useMemo(() => tab === 'container' ? containersFor(doc, picked) : [], [doc, picked, tab]);
  const testId = choices.find((item) => item.id === probe?.id)?.id || choices[0]?.id;
  const testWidth = testId && probe?.id === testId && probe.page === page.key ? probe.width : null;
  const resize = useCallback((frame) => testId && width ? previewContainer(frame, testId, testWidth, setReading) : undefined, [testId, testWidth, width]);
  const marks = useMemo(() => {
    if (testId) return [{ id: testId, tone: 'pick' }];
    if (cause) return [...cause.chain.filter(({ id, role }) => role || id !== cause.target).map(({ id, role, call, note }) => ({ id, tone: TONES[role] || 'around', note: role === 'culprit' || role === 'rival' ? `${call} ${note}` : '' })), ...(cause.places || []).filter((id) => id !== cause.target).map((id) => ({ id, tone: 'pick' }))];
    return tab === 'part' && picked ? [{ id: picked, tone: 'pick' }] : tab === 'found' ? (causes || []).map(({ target }) => ({ id: target, tone: 'quiet' })) : [];
  }, [cause, tab, picked, causes, testId]);

  const pick = (id) => { setPicked(id); setOpened(null); setProbe(null); if (tab !== 'container') setTab(id ? 'part' : 'found'); };
  function open(next) {
    setOpened(next?.id ?? null);
    if (next?.width) setWidth(next.width);
    if (next && doc) requestAnimationFrame(() => reveal(byId(doc, next.target)));
  }
  const editor = usePageEditor({ doc, picked, onPick: pick });
  const use = (fix) => { fix.forEach(addChange); setOpened(null); }, tabs = [['found', 'Doesn’t work', causes?.length], ...(picked ? [['part', 'This part']] : []), ['container', 'Container'], ['changes', 'Changes', changes.length]];
  const el = picked && byId(doc, picked), rows = (items) => <ul className="rk-why-list">{items.map((item) => <Cause key={item.id} cause={item} isOpen={item.id === opened} onOpen={open} onPick={pick} onUse={use} />)}</ul>;
  return (
    <div className="rk-fe-module rk-why">
      <PageBar width={width} onWidth={setWidth} isBig={isBig} onBig={setIsBig}>
        <ShiftInspector />
        {(changes.length > 0 || finding) && <button type="button" className="rk-dna-button" onClick={() => openSuite('overflow-scanner', { kind: 'check-screens' })}>Check all four screens</button>}
      </PageBar>
      <PageNotice />
      {active && <EditorBar editor={editor} />}
      <div className="rk-fe-body" data-big={isBig || undefined}>
        {active && <PageFrame editor={editor} page={view} note={isTurning && `Opening it on a ${deviceName(width).slice(0, -1)}…`} changes={changes} width={width} onWidth={setWidth} marks={marks} onReady={setDoc} onPick={pick} after={tab === 'container' ? resize : undefined}>{({ boxes }) => <Wires boxes={boxes} cause={cause} />}</PageFrame>}
        <aside aria-label="Reasons">
          {active && <RenderingStatus page={view} screens={[{ ...preview, width }]} note={testWidth != null ? 'A temporary container width is active.' : ''} />}
          <div className="rk-fe-tabs" role="tablist" aria-label="Lists">{tabs.map(([id, label, count]) => <button key={id} type="button" role="tab" id={`rk-why-${id}`} aria-selected={tab === id} aria-controls="rk-why-panel" onClick={() => { setTab(id); setOpened(null); }}>{label}{count !== undefined && <span data-tone={id === 'found' ? 'wrong' : id}>{count}</span>}</button>)}</div>
          <div id="rk-why-panel" role="tabpanel" aria-labelledby={`rk-why-${tab}`} className="rk-scroll" aria-busy={isBusy || undefined}>
            {tab === 'found' && (!causes ? <p className="rk-fe-hint" role="status">Trying out the page…</p> : <>
              {causes.length ? rows(causes) : <p className="rk-fe-hint">No layout problems detected in this copy. Check rendering before relying on these results.</p>}
              <p className="rk-fe-hint rk-why-ask">Select a part to inspect its CSS, including why a flex or grid item stretches.</p>
            </>)}
            {tab === 'part' && picked === finding?.part && <p className="rk-fe-hint">Overflow Scanner found this at {finding.width}px. {finding.text}</p>}
            {tab === 'part' && (el && part ? <><h3 className="rk-why-name">{nameOf(el)}</h3>{part.causes.length ? rows(part.causes) : <p className="rk-fe-hint">No additional layout conflicts found. Inspect the CSS rules below.</p>}<RuleFight key={`${picked} ${changes.length}`} properties={part.properties} fightFor={fightFor} onUse={use} /></> : <p className="rk-fe-hint" role="status">Looking…</p>)}
            {tab === 'container' && <ContainerInspector key={testId + '/' + width} doc={doc} choices={choices} id={testId} reading={reading}
              onSelect={(id) => setProbe({ page: page.key, id, width: null })} onWidth={(value) => setProbe({ page: page.key, id: testId, width: value })} />}
            {tab === 'changes' && <ChangeList />}
          </div>
        </aside>
      </div>
    </div>
  );
}
