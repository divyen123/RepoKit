import { ScanSearch, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { DEVICES } from '../../core/page/widths.js';
import { usePreviewSize } from '../../hooks/usePreviewSize.js';
import { pageFrom, startPage } from '../../page/stage.js';

/**
 * The page of a project while it runs, for people to use: to wait for a loading screen, open a menu or go to another screen. What it
 * shows then becomes the page that all modules look at. `at` is { path, address }.
 */
export default function LivePage({ at: first, onClose }) {
  const { getBuilder, openPage } = usePage(), [at, setAt] = useState(first), [width, setWidth] = useState(1280);
  const dialog = useRef(null), frame = useRef(null), stage = useRef(null), running = useRef(null), [state, setState] = useState({ step: 'open' });
  useEffect(() => { dialog.current.showModal(); }, []);
  const room = usePreviewSize(stage);
  const scale = room ? Math.min(1, room.width / width) : 1, height = room ? Math.round(room.height / scale) : 800;

  useEffect(() => {
    const stop = new AbortController(), { signal } = stop, builder = getBuilder(at.path, true);
    (async () => {
      try {
        setState({ step: 'open' });
        const page = await builder.open(at.path);
        signal.throwIfAborted();
        // The page opens somewhere else in the project: that file, or the same app at another address.
        const go = async (address) => { const path = await builder.fileFor(page, address); if (signal.aborted) return; if (path) setAt({ path, address }); else setState((old) => ({ ...old, note: `${address} is not a page of this folder.` })); };
        const live = await startPage({ frame: frame.current, builder, page: at.address ? { ...page, address: at.address } : page, isLive: true, signal, onGo: go, onAway: (url) => setState((old) => ({ ...old, note: `The page wants to open ${new URL(url).hostname}. RepoKit stays here.` })) });
        running.current = { live, page, disk: builder.disk };
        const [error] = live.first.errors;
        setState((old) => ({ ...old, step: 'ready', note: old.note || (error && `The page’s own code reported: ${error}`) }));
      } catch (error) { if (error.name !== 'AbortError') setState({ step: 'failed', note: error.message }); }
    })();
    return () => { stop.abort(); running.current = null; };
  }, [at, getBuilder]);

  async function check() {
    const { live, page, disk } = running.current;
    setState((old) => ({ ...old, step: 'copy' }));
    try {
      const copy = await live.copy(), more = {};
      // Which parts would scripts move on another screen? The page is about to close, so it can be tried here.
      if (copy.isWatched) { frame.current.style.width = `${width === 390 ? 1280 : 390}px`; more.follows = (await live.turn(false)).moved; }
      openPage(await pageFrom({ page, copy, disk, width, height, ...more }));
      onClose();
    } catch (error) { if (error.name !== 'AbortError') setState({ step: 'ready', note: error.message }); }
  }
  return (
    <dialog ref={dialog} className="rk-fe-dialog rk-live-page" aria-labelledby="rk-live-title" onClose={onClose}>
      <header>
        <h2 id="rk-live-title">{at.address?.length > 1 ? at.address : at.path}</h2>
        <div className="rk-dna-segment" role="group" aria-label="Screen">{DEVICES.map((device) => <button key={device.id} type="button" aria-pressed={width === device.width} title={`${device.width}px wide`} onClick={() => setWidth(device.width)}>{device.label}</button>)}</div>
        <div className="rk-live-actions"><button type="button" className="rk-cta rk-ws-btn" disabled={state.step !== 'ready'} onClick={check}><ScanSearch aria-hidden="true" /> {state.step === 'copy' ? 'Taking a copy…' : 'Check what it shows'}</button><button type="button" className="rk-ws-icon-btn" aria-label="Close" onClick={onClose}><X aria-hidden="true" /></button></div>
      </header>
      <p className="rk-fe-hint" role="status">{state.note || (state.step === 'open' ? 'The page is starting…' : 'Click around until you see what you want to check. Your server is not running here, so logins and saved data don’t work. For those, use the bookmark in your real app.')}</p>
      <div ref={stage} className="rk-live-room"><div style={{ width: width * scale }}><iframe ref={frame} title={`${at.path}, running`} style={{ width, height, transform: `scale(${scale})` }} /></div></div>
    </dialog>
  );
}
