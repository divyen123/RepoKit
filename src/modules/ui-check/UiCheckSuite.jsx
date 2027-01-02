import { usePageEditor } from '../../hooks/usePageEditor.js';
import EditorBar from '../frontend/EditorBar.jsx';
import { useCallback, useMemo, useReducer, useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { judge } from '../../core/page/findings.js';
import { limitsFor } from '../../core/page/links.js';
import { brokenStretches, clampWidth, deviceName } from '../../core/page/widths.js';
import { useLiveDoc } from '../../hooks/useLiveDoc.js';
import { usePageCheck } from '../../hooks/usePageCheck.js';
import { useScreenCopy } from '../../hooks/useScreenCopy.js';
import { byId, reveal } from '../../page/frame.js';
import { stretchTexts } from '../../page/measure.js';
import { workbenchText } from '../../page/workbenchText.js';
import { inspectAccessibility } from '../../page/accessibility.js';
import Accessibility from './Accessibility.jsx';
import VisualRegression from './VisualRegression.jsx';
import ChangeList from '../frontend/ChangeList.jsx';
import DataLink from '../frontend/DataLink.jsx';
import PageBar from '../frontend/PageBar.jsx';
import PageFrame from '../frontend/PageFrame.jsx';
import PageNotice from '../frontend/PageNotice.jsx';
import RenderingStatus from '../frontend/RenderingStatus.jsx';
import { useRendering } from '../../hooks/useRendering.js';
import StylePanel from '../frontend/StylePanel.jsx';
import { Right, Wrong } from './Findings.jsx';
import { marksFor, onOtherScreens } from './marks.js';
import './ui-check.css';

/** Measures a page and lists what is wrong and what is right. */
export default function UiCheckSuite({ active }) {
  const { page, files, fields, links, changes, addChange } = usePage();
  const [place, setPlace] = useState({ page, width: clampWidth(page.width) }), [longer, setLonger] = useState(1), [doc, setDoc] = useLiveDoc(active), [, redraw] = useReducer((n) => n + 1, 0); // the panel shows values of the page, so it is drawn again after each change
  const [tab, setTab] = useState('wrong'), [opened, setOpened] = useState(null), [picked, setPicked] = useState(null), [ignored, setIgnored] = useState([]), [isBig, setIsBig] = useState(false);
  if (place.page !== page) { setPlace({ page, width: clampWidth(page.width) }); setTab('wrong'); setOpened(null); setPicked(null); setIgnored([]); setLonger(1); }
  const { width } = place, setWidth = useCallback((next) => setPlace((old) => ({ ...old, width: next })), []);

  const { view, isTurning } = useScreenCopy(page, width, active);
  const preview = useRendering(isTurning ? null : doc);
  const { now, scan, isBusy } = usePageCheck({ page: view, opened: page, changes, width, isOn: active, rendering: preview.data });
  const limits = useMemo(() => (now ? limitsFor({ files, fields, texts: now.measured.texts, chosen: links }) : {}), [now, files, fields, links]);
  const { wrong, right } = useMemo(() => (now ? judge(now.measured, limits) : { wrong: [], right: [] }), [now, limits]);
  const others = useMemo(() => onOtherScreens(scan, doc, width, wrong), [scan, doc, width, wrong]);
  const [contrast, setContrast] = useState([]);
  const [review, setReview] = useState(null);
  const inspecting = tab === 'access';
  const items = useMemo(() => [...contrast, ...wrong, ...others].filter(({ id }) => !ignored.some((item) => item.id === id)), [contrast, wrong, others, ignored]);
  const stretches = useMemo(() => (scan ? brokenStretches(scan) : []), [scan]);
  const marks = useMemo(() => {
    if (inspecting && review) {
      const stops = review.order.map(({ id }, i) => ({ id, note: String(i + 1), tone: id === opened ? 'pick' : 'hover' }));
      if (opened && !stops.some(({ id }) => id === opened)) stops.push({ id: opened, tone: 'pick' });
      return stops;
    }
    if (tab === 'style' && picked) return [{ id: picked, tone: 'pick' }];
    if (tab !== 'wrong') return [];
    const current = items.find(({ id }) => id === opened);
    return current ? marksFor(current) : items.filter(({ group }) => group !== 'screens').flatMap((item) => (item.places || [item.ids]).flat().map((id) => ({ id, tone: 'quiet' })));
  }, [tab, picked, opened, items, inspecting, review]);
  const after = useCallback((frame) => stretchTexts(frame, longer), [longer]);
  const ready = useCallback((frame) => {
    setDoc(frame);
    if (page.source === 'workbench') setContrast(workbenchText(frame));
    if (inspecting) setReview({ ...inspectAccessibility(frame), width });
    redraw();
  }, [page.source, setDoc, inspecting, width]);

  function pick(id) { setPicked(id); setTab(id ? 'style' : 'wrong'); setOpened(null); }
  function open(item) {
    setOpened(item?.id ?? null);
    if (item?.width) setWidth(item.width);
    if (item && doc) requestAnimationFrame(() => reveal(byId(doc, item.ids[0])));
  }
  const editor = usePageEditor({ doc, picked, onPick: pick });
  const tabs = [['wrong', 'Wrong', items.length], ['right', 'Right', right.length], ['access', 'Accessibility'], ...(picked ? [['style', 'Style']] : []), ['changes', 'Changes', changes.length]];
  const text = now?.measured.texts.find(({ id }) => id === picked);

  return (
    <div className="rk-fe-module rk-check">
      <PageBar width={width} onWidth={setWidth} isBig={isBig} onBig={setIsBig}>
        <VisualRegression doc={isTurning ? null : doc} />
        <label className="rk-check-longer"><span>Longer words</span><input type="range" min="1" max="3" step="0.1" value={longer} aria-valuetext={longer === 1 ? 'as they are' : `${longer} times as long`} onChange={(event) => setLonger(Number(event.target.value))} /><output>{longer === 1 ? 'off' : `×${longer.toFixed(1)}`}</output></label>
      </PageBar>
      <PageNotice />
      {active && <EditorBar editor={editor} />}
      <div className="rk-fe-body" data-big={isBig || undefined}>
        {active && <PageFrame editor={editor} page={view} note={isTurning && `Opening it on a ${deviceName(width).slice(0, -1)}…`} changes={changes} width={width} onWidth={setWidth} marks={marks} stretches={stretches} after={after} onReady={ready} onPick={pick} />}
        <aside aria-label="What was found">
          {active && <RenderingStatus page={view} screens={[{ ...preview, width }]} />}
          <div className="rk-fe-tabs" role="tablist" aria-label="Lists">{tabs.map(([id, label, count]) => <button key={id} type="button" role="tab" id={`rk-check-${id}`} aria-selected={tab === id} aria-controls="rk-check-panel" onClick={() => setTab(id)}>{label}{count !== undefined && <span data-tone={id}>{count}</span>}</button>)}</div>
          <div id="rk-check-panel" role="tabpanel" aria-labelledby={`rk-check-${tab}`} className="rk-scroll" aria-busy={isBusy || isTurning || undefined}>
            {tab === 'wrong' && <Wrong items={items} openId={opened} doc={doc} isBusy={isBusy} onOpen={open} onEdit={pick} onChange={(list) => { list.forEach(addChange); setOpened(null); }} onIgnore={(item) => { setIgnored([...ignored, item]); setOpened(null); }} />}
            {tab === 'right' && <Right items={right} ignored={ignored} onRestore={(item) => setIgnored(ignored.filter(({ id }) => id !== item.id))} />}
            {inspecting && <Accessibility review={review} selected={opened} edit={pick}
              select={(id) => { setOpened(id); if (doc) reveal(byId(doc, id)); }} />}
            {tab === 'style' && picked && doc && <StylePanel key={picked} doc={doc} id={picked} onPick={pick} limit={text?.limit ? `${text.limit} letters fit` : ''} extra={text && <DataLink text={text} limit={limits[picked]} />} />}
            {tab === 'changes' && <ChangeList />}
          </div>
        </aside>
      </div>
    </div>
  );
}
