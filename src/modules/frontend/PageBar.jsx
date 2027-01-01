import { ChevronDown, Maximize2, Minimize2, MousePointerClick, Redo2, Undo2 } from 'lucide-react';
import { usePage } from '../../context/PageContext.js';
import { DEVICES } from '../../core/page/widths.js';

/**
 * The bar above every page: which page it is, on which screen, and the way back. `history` replaces the changes of the page, and
 * `onBig(isBig)` hears that the page should have all the room.
 */
export default function PageBar({ width, onWidth, history, isBig, onBig, children }) {
  const { page, isExample, name, changes, canRedo, undo, redo, pickPage, canRun, showLive } = usePage(), steps = history || { canUndo: changes.length > 0, canRedo, undo, redo };
  const label = isExample ? `${name}, the example` : page.source === 'folder' ? page.url : page.title;
  return (
    <header className="rk-module-header rk-fe-bar">
      {page.source === 'workbench' ? <button type="button" className="rk-dna-button" onClick={pickPage}>Back to Asset Workbench</button> :
        page.source === 'builder' ? <button type="button" className="rk-dna-button" onClick={pickPage}>Back to Page Builder</button> :
        <button type="button" className="rk-dna-button rk-fe-page" onClick={pickPage} title={page.url}><span>{label}</span> <ChevronDown aria-hidden="true" /></button>}
      <div className="rk-fe-tools">
        {onWidth && <div className="rk-dna-segment" role="group" aria-label="Screen">{DEVICES.map((device) => <button key={device.id} type="button" aria-pressed={width === device.width} title={`${device.width}px wide`} onClick={() => onWidth(device.width)}>{device.label}</button>)}</div>}
        {children}
        {page.source === 'folder' && page.ranApp && canRun && !history && <button type="button" className="rk-dna-button" title="Click around in the running page, then check what it shows" onClick={() => showLive({ path: page.url, address: page.address })}><MousePointerClick aria-hidden="true" /> Use the page</button>}
        <span className="rk-fe-steps">
          {onBig && <button type="button" className="rk-ws-icon-btn" aria-pressed={isBig} aria-label="Only the page" title={isBig ? 'Show the panels again' : 'Only the page, as big as it can be'} onClick={() => onBig(!isBig)}>{isBig ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}</button>}
          <button type="button" className="rk-ws-icon-btn" aria-label="Undo" title="Undo" disabled={!steps.canUndo} onClick={steps.undo}><Undo2 aria-hidden="true" /></button>
          <button type="button" className="rk-ws-icon-btn" aria-label="Redo" title="Redo" disabled={!steps.canRedo} onClick={steps.redo}><Redo2 aria-hidden="true" /></button>
        </span>
      </div>
    </header>
  );
}
