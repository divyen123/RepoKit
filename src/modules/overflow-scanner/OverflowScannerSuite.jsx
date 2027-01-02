import { usePageEditor } from '../../hooks/usePageEditor.js';
import EditorBar from '../frontend/EditorBar.jsx';
import { AppWindow, Camera, ClipboardList } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { copyToClipboard, downloadBlob } from '../../core/download.js';
import { joinScans, KINDS, packScreens, reportText } from '../../core/page/devices.js';
import { DEVICES } from '../../core/page/widths.js';
import { usePreviewSize } from '../../hooks/usePreviewSize.js';
import { asideOf } from '../../page/aside.js';
import { byId, nameOf, reveal } from '../../page/frame.js';
import { drawGrid } from '../../page/grid.js';
import { placedByScripts } from '../../page/measure.js';
import { scanPage } from '../../page/overflow.js';
import { goToPlace, placeOf } from '../../page/sync.js';
import { fixFit } from '../../page/why/fits.js';
import ChangeList from '../frontend/ChangeList.jsx';
import Fix from '../frontend/Fix.jsx';
import PageBar from '../frontend/PageBar.jsx';
import PageNotice from '../frontend/PageNotice.jsx';
import CommandLine from './CommandLine.jsx';
import DeviceFrame from './DeviceFrame.jsx';
import LiveScreens from './LiveScreens.jsx';
import { ORIGINAL, sampleName } from '../../core/page/localization.js';
import Localization from './Localization.jsx';
import RenderingStatus from '../frontend/RenderingStatus.jsx';
import { measureRendering } from '../../page/rendering.js';
import BreakpointDiscovery from './BreakpointDiscovery.jsx';
import ScanComparison from './ScanComparison.jsx';
import '../ui-check/ui-check.css';
import './overflow-scanner.css';

const isTouch = (id) => id !== 'desktop';

/** The same part on every screen, with its size there. */
function sizesOf(docs, id) {
  const el = byId(docs.desktop, id), rows = DEVICES.flatMap(({ id: screen, label }) => { const box = byId(docs[screen], id)?.getBoundingClientRect(); return box ? [[label, box.width ? `${Math.round(box.width)} × ${Math.round(box.height)}` : 'not shown']] : []; });
  return el ? { id, name: nameOf(el), rows } : null;
}
function PartSizes({ part: { name, rows } }) {
  return <section className="rk-scan-part"><h3>{name}</h3><dl>{rows.map(([label, size]) => <div key={label}><dt>{label}</dt><dd>{size}</dd></div>)}</dl></section>;
}

/** Shows a page on four screens at once and marks everything that does not fit: a copy of a page, or an app that runs. */
export default function OverflowScannerSuite({ active, focus }) {
  const [isLive, setIsLive] = useState(false);
  const [last, setLast] = useState(null);
  if (focus?.kind === 'check-screens' && last !== focus) {
    setLast(focus);
    setIsLive(false);
  }
  return isLive ? <LiveScreens active={active} onClose={() => setIsLive(false)} /> : <CopiedScreens active={active} focus={last} onLive={() => setIsLive(true)} />;
}

function CopiedScreens({ active, focus, onLive }) {
  const openSuite = useOpenSuite();
  const [last, setLast] = useState(focus);
  const { page, changes, addChange } = usePage(), room = useRef(null), docs = useRef({});
  const [sample, setSample] = useState(ORIGINAL);
  const testing = sample.mode !== 'original', label = sampleName(sample);
  const [big, setBig] = useState(null), [scans, setScans] = useState({}), [opened, setOpened] = useState(null), [picked, setPicked] = useState(null), [tab, setTab] = useState('found'), [fixes, setFixes] = useState({}), [status, setStatus] = useState(''), [shown, setShown] = useState(page);
  if (shown !== page || last !== focus) {
    setLast(focus); setBig(null); setShown(page); setOpened(null); setPicked(null); setTab('found'); setStatus('');
    if (shown !== page) { setScans({}); setFixes({}); setSample(ORIGINAL); }
  }
  function testSample(next) {
    setSample(next); setScans({}); setFixes({}); setOpened(null); setPicked(null); setTab('found'); setStatus('');
  }
  const size = usePreviewSize(room);

  const ready = useCallback((id, doc, made) => {
    docs.current = { ...docs.current, [id]: doc };
    const scan = scanPage(doc.defaultView, { isTouch: isTouch(id) }, asideOf(doc.defaultView)), placed = placedByScripts(doc, page.stand ? [] : page.follows);
    const data = measureRendering(doc.defaultView);
    setScans((old) => ({ ...old, [id]: { made, doc, data, ...scan, found: scan.found.filter((item) => !placed.has(item.id)) } }));
    setFixes({});
  }, [page]);
  const isDone = DEVICES.every(({ id }) => scans[id]?.made === changes), items = useMemo(() => joinScans(DEVICES.filter(({ id }) => scans[id]).map((screen) => ({ ...screen, found: scans[screen.id].found }))), [scans]);
  const current = items.find(({ key }) => key === opened);
  const pack = useMemo(() => {
    if (!size) return null;
    if (!big) return packScreens(DEVICES, size);
    const main = DEVICES.find(({ id }) => id === big);
    return { rows: [DEVICES], scale: Math.min(1, size.width / main.width, Math.max(0.5, (size.height - 34) / main.height)) };
  }, [size, big]);
  const marksOn = (id) => [...items.flatMap((item, i) => (item.screens.find((screen) => screen.id === id)?.boxes || []).map(({ part }) => ({ id: part, text: String(i + 1), tone: current ? (current === item ? 'wrong' : 'faint') : 'wrong' }))), ...(picked ? [{ id: picked.id, tone: 'pick' }] : [])];

  // A fix is tried on all screens. That takes a moment, so only for the one that is open.
  useEffect(() => {
    if (testing || !active || !current || fixes[current.key] !== undefined || !isDone) return undefined;
    const timer = setTimeout(() => {
      const screens = DEVICES.map(({ id }) => ({ id, doc: docs.current[id], isTouch: isTouch(id) }));
      // A screen that is still loading calls `ready` when it is done, and that brings us back here.
      if (screens.some(({ doc }) => !doc?.defaultView)) return;
      const fix = fixFit(current, screens);
      setFixes((old) => ({ ...old, [current.key]: fix }));
    }, 30);
    return () => clearTimeout(timer);
  }, [active, current, fixes, isDone, testing]);

  function follow(id, under) { const place = placeOf(docs.current[id], under); for (const [other, doc] of Object.entries(docs.current)) if (other !== id && doc.defaultView) goToPlace(doc, place); }
  function open(item) {
    setOpened(item?.key ?? null); setPicked(null);
    if (item) for (const doc of Object.values(docs.current)) if (doc.defaultView) reveal(byId(doc, item.part));
  }
  async function picture() {
    setStatus('Drawing all screens…');
    try { const blob = await drawGrid(DEVICES.map((screen) => ({ ...screen, doc: docs.current[screen.id] })), items, `${testing ? label + ' · ' : ''}${page.title}, ${items.length} place${items.length === 1 ? '' : 's'} to fix`); downloadBlob('screens.png', blob); setStatus('Saved as screens.png.'); } catch (error) { setStatus(error.message); }
  }

  const [focused, setFocused] = useState('desktop');
  const editor = usePageEditor({
    doc: scans[big || focused]?.doc, picked: picked?.id, readOnly: testing,
    activate: (source) => setFocused(DEVICES.find(({ id }) => docs.current[id] === source)?.id || 'desktop'),
    onPick: (id) => { setPicked(id ? sizesOf(docs.current, id) : null); setOpened(null); },
  });
  const tabs = [['found', 'Doesn’t fit', items.length], ['changes', 'Changes', changes.length]];
  return (
    <div className="rk-fe-module rk-scan">
      <PageBar>
        <Localization sample={sample} onChange={testSample} />
        <BreakpointDiscovery key={page.key} page={page} changes={changes} sample={sample} />
        {page.source !== 'workbench' && <button type="button" className="rk-dna-button" onClick={onLive}><AppWindow aria-hidden="true" /> Use a running app</button>}
        <button type="button" className="rk-dna-button" disabled={!isDone} onClick={picture}><Camera aria-hidden="true" /> Save picture</button>
        <button type="button" className="rk-dna-button" disabled={!isDone} onClick={async () => { await copyToClipboard((testing ? label + '\n' : '') + reportText(items, page.url)); setStatus('Selectors copied.'); }}><ClipboardList aria-hidden="true" /> Copy selectors</button>
      </PageBar>
      <PageNotice />
      {active && <EditorBar editor={editor} />}
      <div className="rk-fe-body">
        <div ref={room} className="rk-scan-wall rk-scroll" data-big={big || undefined}>
          {active && pack && DEVICES.map((screen) => (
            <Fragment key={screen.id}>
              {pack.rows.length > 1 && screen === pack.rows[1][0] && <i className="rk-scan-break" />}
              <DeviceFrame editor={editor} key={page.key + label} screen={screen} page={page} sample={sample} changes={changes} scale={pack.scale} marks={marksOn(screen.id)} isBig={big === screen.id} isAway={Boolean(big) && big !== screen.id} onBig={() => setBig(big ? null : screen.id)} onReady={ready} onScroll={follow} onPick={(id, doc) => editor.choose(doc, id === picked?.id && editor.doc === doc ? null : id)} />
            </Fragment>
          ))}
        </div>
        <aside aria-label="What does not fit">
          {active && <RenderingStatus page={page} note={testing ? 'This preview includes synthetic localization text.' : ''}
            screens={DEVICES.map((device) => {
              const scan = scans[device.id];
              return { ...device, doc: scan?.doc, data: scan?.data, recheck: () => {
                if (scan?.doc.defaultView) ready(device.id, scan.doc, changes);
              } };
            })} />}
          <div className="rk-fe-tabs" role="tablist" aria-label="Lists">{tabs.map(([id, label, count]) => <button key={id} type="button" role="tab" id={`rk-scan-${id}`} aria-selected={tab === id} aria-controls="rk-scan-panel" onClick={() => setTab(id)}>{label}<span data-tone={id === 'found' ? 'wrong' : id}>{count}</span></button>)}</div>
          <div id="rk-scan-panel" role="tabpanel" aria-labelledby={`rk-scan-${tab}`} className="rk-scroll">
            <p className="rk-fe-status" role="status">{status}</p>
            {testing && <p className="rk-fe-hint">{label} · Synthetic text on page copies only. {sample.mode === 'username' && 'Short labels stand in for usernames. '}Switch to original text to review and apply fixes. <button type="button" className="rk-dna-button" onClick={() => testSample(ORIGINAL)}>Restore original</button></p>}
            <ScanComparison key={page.key} items={items} ready={isDone} hidden={tab !== 'found'} onShow={open} />
            {tab === 'changes' ? <ChangeList /> : (
              <>
                {picked && <PartSizes part={picked} />}
                {!items.length && <p className="rk-fe-hint">{isDone ? 'No issues detected in these four previews. Check Rendering for missing content.' : 'Looking at all four screens…'}</p>}
                {KINDS.map(([kind, title]) => {
                  const list = items.filter((item) => item.kind === kind);
                  return list.length > 0 && (
                    <section key={kind} className="rk-check-group"><h3>{title} <span>{list.length}</span></h3><ul>{list.map((item) => (
                      <li key={item.key} data-open={item.key === opened || undefined}>
                        <button type="button" aria-expanded={item.key === opened} onClick={() => open(item.key === opened ? null : item)}><b><i className="rk-scan-number">{items.indexOf(item) + 1}</i> {item.name}{item.places.length > 1 && <span> in {item.places.length} places</span>}</b><span>{item.screens[0].text}</span><span className="rk-scan-screens">{item.screens.map(({ id, label }) => <em key={id}>{label}</em>)}</span></button>
                        {item.key === opened && <div className="rk-scan-more">
                          {item.places.slice(0, 6).map(({ selector }) => <code key={selector}>{selector}</code>)}{item.places.length > 6 && <span>and {item.places.length - 6} more in “Copy selectors”</span>}
                          <table>
                            <thead><tr><th scope="col">Screen</th><th scope="col">Left</th><th scope="col">Top</th><th scope="col">Size</th>{item.kind === 'past' && <th scope="col">Past edge</th>}</tr></thead>
                            <tbody>{item.screens.map(({ id, label, box, by }) => <tr key={id}><th scope="row">{label}</th><td>{Math.round(box.x)}</td><td>{Math.round(box.y)}</td><td>{Math.round(box.width)} × {Math.round(box.height)}</td>{item.kind === 'past' && <td>{Math.round(by)}px</td>}</tr>)}</tbody>
                          </table>
                          {!testing && <><button type="button" className="rk-dna-button" onClick={() => openSuite('layout-debugger', {
                            kind: 'overflow', pageKey: page.key, part: item.part, text: item.screens[0].text,
                            width: DEVICES.find((device) => device.id === item.screens[0].id).width,
                          })}>Explain in Layout Debugger</button>
                            {fixes[item.key] === undefined ? <p className="rk-fe-hint">Trying a fix on all screens…</p> : fixes[item.key]
                              ? <Fix fix={fixes[item.key]} result="it fits on all four screens" onUse={(list2) => { list2.forEach(addChange); setOpened(null); }} />
                              : <p className="rk-fe-hint">No automatic fix available. Inspect the affected part in Layout Debugger.</p>}
                          </>}
                        </div>}
                      </li>
                    ))}</ul></section>
                  );
                })}
                <CommandLine />
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
