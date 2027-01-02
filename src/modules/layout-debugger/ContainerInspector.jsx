import { useState } from 'react';
import { scanContainer } from '../../page/containers.js';

export default function ContainerInspector({ doc, choices, id, reading, onSelect, onWidth }) {
  const [changes, setChanges] = useState(null);
  if (!reading || !choices.length) return <p className="rk-fe-hint">Select a visible box in the page.</p>;
  const { name, type, overflow, reason, queries, width, viewport, left, right, testing } = reading;
  const edges = [left && `${left}px past the left edge`, right && `${right}px past the right edge`].filter(Boolean).join(' and ');
  return <section aria-label="Container query inspector" className="rk-container-test">
    <h3>Container query inspector</h3>
    <p>Select a part on the page or choose a box. Only the copy changes. Leave this tab to reset its width.</p>
    <label>Container box<select className="rk-ws-input" value={id} onChange={(e) => onSelect(e.target.value)}>
      {choices.map((choice) => <option value={choice.id} key={choice.id}>{choice.selector}</option>)}
    </select></label>
    <p><code>container-type: {type}</code>{name !== 'none' && <span> · {name}</span>}</p>
    <label>Content width · {width}px<input type="range" min={80} max={1600} aria-label="Container width" value={Math.max(80, Math.min(width, 1600))} onChange={(e) => onWidth(Number(e.target.value))} /></label>
    <div>
      <button type="button" className="rk-dna-button" disabled={width <= 80} onClick={() => onWidth(width - 1)}>−1 px</button>
      <button type="button" className="rk-dna-button" disabled={width >= 1600} onClick={() => onWidth(width + 1)}>+1 px</button>
      <button type="button" className="rk-dna-button" onClick={() => onWidth(null)}>Reset width</button>
    </div>
    <p role="status" data-over={edges || overflow || undefined}>
      {testing && 'Temporary width. '}Viewport · {viewport}px. {edges && `This box extends ${edges}. `}
      {overflow ? `${overflow}px horizontal overflow. ${reason}` : edges ? 'The content fits inside the box.' : 'No horizontal overflow in this box.'}
    </p>
    <h4>Width conditions</h4>
    {queries.length ? <ul>{queries.map(({ rule, matches }) => <li key={rule}><b>{matches ? 'Matches' : 'Inactive'}</b> <code>@container {rule}</code></li>)}</ul> :
      <p>{type === 'normal' ? 'This box has no size containment. You can still test how its contents fit.' : 'No readable width conditions for this box.'}</p>}
    <p>Samples every 40px from 120 to 1,200px and refines detected changes to 1px. Narrow gaps may be missed.</p>
    <button type="button" className="rk-dna-button" onClick={() => setChanges(scanContainer(doc, id))}>Find overflow widths</button>
    {changes && (!changes.length ? <p>No change between sampled widths.</p> : <div>{changes.map((item) => <button type="button" className="rk-dna-button" key={item.width} onClick={() => onWidth(item.width)}>
      {item.overflow ? 'Overflows' : 'Fits'} at {item.width}px</button>)}</div>)}
  </section>;
}
