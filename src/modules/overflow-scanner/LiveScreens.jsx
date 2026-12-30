import { ClipboardList, FileText, Maximize2, Minimize2, ScanSearch } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copyToClipboard } from '../../core/download.js';
import { joinScans, KINDS, packScreens, reportText } from '../../core/page/devices.js';
import { DEVICES } from '../../core/page/widths.js';
import { usePreviewSize } from '../../hooks/usePreviewSize.js';
import { useLiveApp } from '../../hooks/useLiveApp.js';
import AppBar from '../frontend/AppBar.jsx';
import AppSilent from '../frontend/AppSilent.jsx';
import HelperDialog from '../frontend/HelperDialog.jsx';
import CommandLine from './CommandLine.jsx';
import ScanComparison from './ScanComparison.jsx';

/** A running app on four screens. What you scroll, click or type on one happens on all of them. */
export default function LiveScreens({ active, onClose }) {
  const [address, setAddress] = useState(null), [isAsking, setIsAsking] = useState(false), [scans, setScans] = useState({}), [opened, setOpened] = useState(null), [big, setBig] = useState(null), [isCopied, setIsCopied] = useState(false), room = useRef(null), relay = useRef(() => {}), timer = useRef(0);
  const onMessage = useCallback((message, index) => relay.current(message, index), []), { frameRef, greet, post, step } = useLiveApp({ address, onMessage });
  const scan = useCallback((after = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setScans({});
      DEVICES.forEach(({ id }, index) => post({ type: 'scan', options: { isTouch: id !== 'desktop' } }, index));
    }, after);
  }, [post]);
  useEffect(() => () => clearTimeout(timer.current), [address]);
  useEffect(() => {
    relay.current = (message, index) => {
      const others = (what) => DEVICES.forEach((_, other) => { if (other !== index) post(what, other); });
      if (message.type === 'here') scan(700);
      if (message.type === 'scan' && Array.isArray(message.scan?.found)) setScans((old) => ({ ...old, [DEVICES[index].id]: message.scan }));
      if (message.type === 'scroll') others({ type: 'scroll', place: message.place });
      if (message.type === 'hand') { others({ type: 'hand', what: message.what, path: message.path, value: message.value, isChecked: message.isChecked }); scan(900); }
    };
  }, [post, scan]);
  const size = usePreviewSize(room);

  const items = useMemo(() => joinScans(DEVICES.filter(({ id }) => scans[id]).map((screen) => ({ ...screen, found: scans[screen.id].found }))), [scans]);
  useEffect(() => { DEVICES.forEach(({ id }, index) => post({ type: 'marks', marks: items.flatMap((item, i) => (item.screens.find((screen) => screen.id === id)?.boxes || []).map(({ box }) => ({ box, text: String(i + 1), tone: opened && opened !== item.key ? 'faint' : 'wrong' }))) }, index)); }, [items, opened, post]);
  const pack = size && packScreens(DEVICES, size), scaleOf = (screen) => (big ? Math.min(1, size.width / screen.width, Math.max(0.5, (size.height - 34) / screen.height)) : pack.scale);
  const show = (item) => { setOpened(item.key === opened ? null : item.key); if (item.key !== opened) post({ type: 'show', path: item.part }); };

  return (
    <div className="rk-fe-module rk-scan">
      <AppBar address={address} onAddress={(next) => { setAddress(next); setScans({}); setOpened(null); }} onHelper={() => setIsAsking(true)}>
        <button type="button" className="rk-dna-button" onClick={onClose}><FileText aria-hidden="true" /> Use a page</button>
        <button type="button" className="rk-dna-button" disabled={step !== 'here'} onClick={() => scan()}><ScanSearch aria-hidden="true" /> Check again</button>
        <button type="button" className="rk-dna-button" disabled={!items.length} onClick={async () => { setIsCopied((await copyToClipboard(reportText(items, address))).ok); setTimeout(() => setIsCopied(false), 1500); }}><ClipboardList aria-hidden="true" /> {isCopied ? 'Copied' : 'Copy selectors'}</button>
      </AppBar>
      <div className="rk-fe-body">
        <div ref={room} className="rk-scan-wall rk-scroll" data-big={big || undefined}>
          {!address && <p className="rk-fe-hint">Open the address of your app. Then scroll, click or type on one screen, and the others do the same.</p>}
          {/* All frames stay in place, so an app keeps its state when one screen gets bigger or the window changes its size. */}
          {address && active !== null && pack && DEVICES.map((screen, index) => {
            const scale = scaleOf(screen), isAway = Boolean(big) && big !== screen.id;
            return (
              <Fragment key={screen.id}>
                {!big && pack.rows.length > 1 && screen === pack.rows[1][0] && <i className="rk-scan-break" />}
                <figure className="rk-scan-screen" data-away={isAway || undefined} inert={isAway} style={{ width: isAway ? 0 : screen.width * scale }}>
                  <figcaption><b>{screen.label}</b> <span>{screen.width}</span><button type="button" className="rk-ws-icon-btn" aria-label={big ? 'Show all screens' : `Make ${screen.label} bigger`} title={big ? 'Show all screens' : 'Make bigger'} onClick={() => setBig(big ? null : screen.id)}>{big ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}</button></figcaption>
                  <div className="rk-scan-glass" data-live style={{ height: screen.height * scale }}><iframe key={address} ref={frameRef(index)} title={`${address} on ${screen.label}`} src={address} onLoad={() => greet(index)} style={{ width: screen.width, height: screen.height, transform: `scale(${scale})` }} /></div>
                </figure>
              </Fragment>
            );
          })}
        </div>
        <aside aria-label="What does not fit">
          <div className="rk-scroll">
            {address && <AppSilent className="rk-scan-silent" step={step} address={address} onHelper={() => setIsAsking(true)} />}
            {address && <ScanComparison key={address} items={items} ready={step === 'here' && DEVICES.every(({ id }) => scans[id])} onShow={show} />}
            {step === 'here' && !items.length && <p className="rk-fe-hint">{DEVICES.every(({ id }) => scans[id]) ? 'Everything fits on all four screens.' : 'Looking at all four screens…'}</p>}
            {KINDS.map(([kind, title]) => { const list = items.filter((item) => item.kind === kind); return list.length > 0 && <section key={kind} className="rk-check-group"><h3>{title} <span>{list.length}</span></h3><ul>{list.map((item) => <li key={item.key} data-open={item.key === opened || undefined}><button type="button" aria-expanded={item.key === opened} onClick={() => show(item)}><b><i className="rk-scan-number">{items.indexOf(item) + 1}</i> {item.name}{item.places.length > 1 && <span> in {item.places.length} places</span>}</b><span>{item.screens[0].text}</span><span className="rk-scan-screens">{item.screens.map(({ id, label }) => <em key={id}>{label}</em>)}</span></button>{item.key === opened && <div className="rk-scan-more">{item.places.slice(0, 6).map(({ selector }) => <code key={selector}>{selector}</code>)}<p className="rk-fe-hint">RepoKit does not have the code of a running app. For a fix, send this page to RepoKit with the bookmark.</p></div>}</li>)}</ul></section>; })}
            <CommandLine address={address || undefined} />
          </div>
        </aside>
      </div>
      {isAsking && <HelperDialog onClose={() => setIsAsking(false)} />}
    </div>
  );
}
