import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react';
import { isShell, pathTo, unitOf, wordsOf } from '../../core/page/tree.js';
import { byId, nameOf, styleOf } from '../../page/frame.js';
import StyleFields from '../frontend/StyleFields.jsx';

const ALIGN = { row: ['align-items', [['flex-start', 'Top'], ['center', 'Middle'], ['flex-end', 'Bottom'], ['stretch', 'Same height']]], column: ['align-items', [['flex-start', 'Left'], ['center', 'Centre'], ['flex-end', 'Right'], ['stretch', 'Full width']]] };
const SPREAD = [['flex-start', 'Start'], ['center', 'Centre'], ['flex-end', 'End'], ['space-between', 'Spread']];

const Choice = ({ label, value, options, onChange }) => <div><span>{label}</span><span className="rk-dna-segment" role="group" aria-label={label}>{options.map(([id, name]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}</span></div>;

/** What can be done with the picked part of the new page. */
export default function PartPanel({ doc, tree, id, onPick, onStyle, onWords, onStep, onCopy, onRemove, extra }) {
  const path = pathTo(tree, id)?.filter((item) => !isShell(item) || item.id === id), el = byId(doc, id);
  if (!path || !el) return <p className="rk-fe-hint">Click a part of the new page to change it.</p>;
  const node = path.at(-1), parent = path.at(-2), words = wordsOf(node), isTop = !parent;
  const name = (item, i) => (i === 0 ? 'Page' : nameOf(byId(doc, item.id) || el));
  const inRow = parent && styleOf(byId(doc, unitOf(tree, id)).parentElement).display === 'flex' && styleOf(byId(doc, unitOf(tree, id)).parentElement).flexDirection === 'row';
  return (
    <div className="rk-fe-style">
      <nav aria-label="Around this part">{path.slice(-5).map((item) => <button key={item.id} type="button" aria-current={item === node || undefined} onClick={() => onPick(item.id)}>{name(item, path.indexOf(item)).split(' ')[0]}</button>)}</nav>
      <h3>{name(node, path.length - 1)}</h3>
      {!isTop && (
        <div className="rk-part-tools">
          <button type="button" className="rk-ws-icon-btn" aria-label="Move before" title={inRow ? 'Move left' : 'Move up'} onClick={() => onStep(-1)}><ArrowUp aria-hidden="true" style={inRow ? { rotate: '-90deg' } : undefined} /></button>
          <button type="button" className="rk-ws-icon-btn" aria-label="Move after" title={inRow ? 'Move right' : 'Move down'} onClick={() => onStep(1)}><ArrowDown aria-hidden="true" style={inRow ? { rotate: '-90deg' } : undefined} /></button>
          <button type="button" className="rk-ws-icon-btn" aria-label="Make a copy" title="Make a copy" onClick={onCopy}><Copy aria-hidden="true" /></button>
          <button type="button" className="rk-ws-icon-btn" aria-label="Remove" title="Remove" onClick={onRemove}><Trash2 aria-hidden="true" /></button>
        </div>
      )}
      {words !== null && <label className="rk-fe-words"><span>Words</span><textarea rows={2} value={words} onChange={(event) => onWords(event.target.value)} /></label>}
      {extra}
      {node.box && node.style.display === 'flex' && (
        <fieldset>
          <legend>Layout</legend>
          <Choice label="Direction" value={node.style['flex-direction']} options={[['row', 'Row'], ['column', 'Column']]} onChange={(value) => onStyle({ 'flex-direction': value, 'flex-wrap': value === 'row' ? 'wrap' : null })} />
          <Choice label={node.style['flex-direction'] === 'row' ? 'Height' : 'Side'} value={node.style['align-items'] || 'stretch'} options={ALIGN[node.style['flex-direction']][1]} onChange={(value) => onStyle({ 'align-items': value })} />
          {node.style['flex-direction'] === 'row' && <Choice label="Place" value={node.style['justify-content'] || 'flex-start'} options={SPREAD} onChange={(value) => onStyle({ 'justify-content': value })} />}
        </fieldset>
      )}
      {!isTop && (
        <fieldset>
          <legend>Room it takes</legend>
          <Choice label="Width" value={node.style.flex === '1 1 0' || node.style.width === '100%' ? 'fill' : node.style.width ? 'fixed' : 'own'} options={[['own', 'As needed'], ['fill', 'All that is left']]} onChange={(value) => onStyle(value === 'fill' ? (inRow ? { flex: '1 1 0', width: null } : { width: '100%', flex: null, 'align-self': null }) : { flex: null, width: null })} />
        </fieldset>
      )}
      <StyleFields key={id} el={el} changed={new Set(Object.keys(node.style))} onChange={(prop, value, gesture) => onStyle({ [prop]: value, ...(prop === 'width' ? { flex: inRow ? 'none' : null } : {}) }, gesture && `${gesture} ${id} ${prop}`)} />
    </div>
  );
}
