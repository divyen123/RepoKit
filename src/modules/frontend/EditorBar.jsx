import { useEffect, useRef, useState } from 'react';
import { Code2, Copy, Layers, Magnet, Move, MousePointer2, Ruler, Scan, ScanSearch, Space, X } from 'lucide-react';
import { copyToClipboard } from '../../core/download.js';
import { cssPreview } from '../../core/page/editor.js';
import { byId, nameOf, selectorOf, styleOf } from '../../page/frame.js';
import { duplicateEdit, editWords, layersOf, rectOf } from '../../page/editor.js';
import './editor.css';

const modes = [
  ['select', 'Select', MousePointer2, 'Click a part. Shift-click to select several. Double-click simple text to edit it.'],
  ['move', 'Move', Move, 'Drag to move. Alt-drag to duplicate. Arrow keys move by 1px, Shift by 10px.'],
  ['resize', 'Resize', Scan, 'Drag a corner or drag the part to resize from its bottom right.'],
  ['spacing', 'Spacing', Space, 'Drag an inside handle for padding or an outside handle for margin.'],
  ['measure', 'Measure', Ruler, 'Select a part, then hover another to measure their distance.'],
];

export function EditorDialog({ title, close, children }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog ref={dialog} className="rk-source-dialog rk-editor-dialog" aria-label={title} onClose={close}
    onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
    <div><header><h2>{title}</h2><button type="button" className="rk-ws-icon-btn" aria-label="Close" onClick={close}><X /></button></header>
      {children}
    </div>
  </dialog>;
}

function Tools({ editor, extras }) {
  const { doc, ids, panel, setPanel, changes, choose, commit, setMode, readOnly } = editor;
  const el = doc?.defaultView && byId(doc, ids[0]);
  const [filter, setFilter] = useState(''), [text, setText] = useState(el?.textContent || ''), [copied, setCopied] = useState(false);
  const close = () => setPanel(null);
  if (panel === 'Layers') {
    const layers = layersOf(doc).filter((item) => (item.tag + ' ' + item.name).toLowerCase().includes(filter.toLowerCase()));
    return <EditorDialog title={panel} close={close}>
      <input className="rk-ws-input" placeholder="Find a layer" aria-label="Find a layer" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <p>Shift-click to select several parts.</p>
      <div className="rk-edit-tree">{layers.slice(0, 300).map((item) =>
        <button type="button" key={item.id} aria-pressed={ids.includes(item.id)} style={{ paddingLeft: 6 + Math.min(12, item.depth) * 10 }}
          onClick={(event) => { choose(doc, item.id, event.shiftKey, true); if (!event.shiftKey) close(); }}>
          <code>{item.tag}</code> {item.name}{item.hidden && ' · hidden'}</button>)}</div>
      {layers.length > 300 && <p>Showing 300 of {layers.length}. Refine the search to see more.</p>}
    </EditorDialog>;
  }
  if (panel === 'CSS preview') {
    const css = cssPreview(changes);
    return <EditorDialog title={panel} close={close}>
      <p>Rules follow edit order. Review source changes in the Changes tab. Text and duplicated markup need HTML edits.</p>
      <pre>{css || 'Make a change to see its CSS.'}</pre>
      <button type="button" className="rk-dna-button" disabled={!css} onClick={async () => { await copyToClipboard(css); setCopied(true); }}><Copy /> {copied ? 'Copied' : 'Copy CSS'}</button>
    </EditorDialog>;
  }
  if (!el) return <EditorDialog title={panel} close={close}><p>Select an element in the preview or Layers.</p></EditorDialog>;
  if (panel === 'Edit text') {
    const change = editWords(doc, ids[0], text);
    return <EditorDialog title={panel} close={close}>{change ? <>
      <textarea aria-label="Element text" className="rk-ws-input" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="rk-dna-button" disabled={text === el.textContent} onClick={() => { commit([change]); close(); }}>Apply text</button>
    </> : <p>Select a single text element without nested parts.</p>}</EditorDialog>;
  }
  const style = styleOf(el), box = rectOf(el);
  return <EditorDialog title={panel} close={close}>
    <strong>{nameOf(el)} · {Math.round(box.w)} × {Math.round(box.h)}px</strong><code>{selectorOf(el)}</code>
    {!readOnly && <div className="rk-edit-actions">{modes.slice(1, 4).map(([mode, label]) =>
      <button key={mode} type="button" className="rk-dna-button" onClick={() => { setMode(mode); close(); }}>{label}</button>)}
      <button type="button" className="rk-dna-button" disabled={!editWords(doc, ids[0], text)} onClick={() => setPanel('Edit text')}>Edit text</button>
      <button type="button" className="rk-dna-button" disabled={el === doc.body} onClick={() => { commit([duplicateEdit(el, 16, 16)]); close(); }}>Duplicate</button>
      {extras}
    </div>}
    <dl>{['display', 'position', 'translate', 'margin', 'padding', 'border', 'box-sizing', 'color', 'background-color', 'font-size', 'z-index'].map((key) =>
      <div key={key}><dt>{key}</dt><dd>{style.getPropertyValue(key)}</dd></div>)}</dl>
  </EditorDialog>;
}

export default function EditorBar({ editor, children, extras }) {
  const { mode, setMode, doc, ids, readOnly, snap, setSnap, panel, setPanel } = editor;
  return <>
    <div className="rk-editor-bar" role="toolbar" aria-label="Preview editing">
      {modes.map(([key, label, Icon, hint]) => <button key={key} type="button" title={hint} aria-pressed={key === mode}
        disabled={readOnly && !['select', 'measure'].includes(key)} onClick={() => setMode(key)}><Icon />{label}</button>)}
      <button type="button" aria-pressed={snap} title="Snap to nearby edges and centres while moving" onClick={() => setSnap(!snap)}><Magnet />Snap</button>
      <i />
      <button type="button" disabled={!doc} onClick={() => setPanel('Layers')}><Layers />Layers</button>
      <button type="button" disabled={!ids.length} onClick={() => setPanel('Inspect')}><ScanSearch />Inspect</button>
      {children}
      <button type="button" onClick={() => setPanel('CSS preview')}><Code2 />CSS preview</button>
      <span>{ids.length ? ids.length + ' selected' : readOnly ? 'Preview only' : modes.find(([key]) => key === mode)[3]}</span>
    </div>
    {panel && <Tools key={panel} editor={editor} extras={extras} />}
  </>;
}
