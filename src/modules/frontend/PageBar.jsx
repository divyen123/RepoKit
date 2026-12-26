import { ChevronDown, Redo2, Undo2 } from 'lucide-react';
import { usePage } from '../../context/PageContext.js';
import { DEVICES } from '../../core/page/widths.js';

/** The bar above every page: which page it is, on which screen, and the way back. `history` replaces the changes of the page. */
export default function PageBar({ width, onWidth, history, children }) {
  const { page, isExample, name, changes, canRedo, undo, redo, pickPage } = usePage(), steps = history || { canUndo: changes.length > 0, canRedo, undo, redo };
  const label = isExample ? `${name}, the example` : page.source === 'folder' ? page.url : page.title;
  return (
    <header className="rk-module-header rk-fe-bar">
      <button type="button" className="rk-dna-button rk-fe-page" onClick={pickPage} title={page.url}><span>{label}</span> <ChevronDown aria-hidden="true" /></button>
      <div className="rk-fe-tools">
        {onWidth && <div className="rk-dna-segment" role="group" aria-label="Screen">{DEVICES.map((device) => <button key={device.id} type="button" aria-pressed={width === device.width} title={`${device.width}px wide`} onClick={() => onWidth(device.width)}>{device.label}</button>)}</div>}
        {children}
        <span className="rk-fe-steps">
          <button type="button" className="rk-ws-icon-btn" aria-label="Undo" title="Undo" disabled={!steps.canUndo} onClick={steps.undo}><Undo2 aria-hidden="true" /></button>
          <button type="button" className="rk-ws-icon-btn" aria-label="Redo" title="Redo" disabled={!steps.canRedo} onClick={steps.redo}><Redo2 aria-hidden="true" /></button>
        </span>
      </div>
    </header>
  );
}
