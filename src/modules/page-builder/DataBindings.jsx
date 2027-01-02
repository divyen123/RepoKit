import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import TextSource from '../../components/TextSource.jsx';
import { usePage } from '../../context/PageContext.js';
import { copyToClipboard, downloadBlob, downloadTextFile } from '../../core/download.js';
import { bindingStarter, bindingTargets, demoData, parseSample, pathsOf, shapeAt } from '../../core/page/bindingData.js';
import { previewBindings, writeBoundPage } from '../../core/page/boundPage.js';
import { edit, isBlank, mainOf, pageExtras, partName } from '../../core/page/tree.js';
import { componentName } from '../../core/page/writePage.js';
import { listenPreview, previewHtml } from '../../page/bindingPreview.js';
import { overruled } from '../../page/strong.js';

function RuleEditor({ selected, shape, update }) {
  const { node, repeat } = selected;
  const rule = node.binding || {}, list = rule.repeat || repeat;
  const fields = pathsOf(list ? shapeAt(shape, list)?.item : shape);
  function set(key, value) { update({ ...rule, [key]: value }, key); }
  function select(key, label, options) {
    return <label>{label}<select className="rk-ws-input" value={rule[key] || ''} onChange={(e) => set(key, e.target.value)}>
      <option value="">None</option>
      {rule[key] && !options.includes(rule[key]) && <option value={rule[key]}>Missing · {rule[key]}</option>}
      {options.map((path) => <option key={path}>{path}</option>)}
    </select></label>;
  }
  return <>
    {(!repeat || rule.repeat) && select('repeat', 'Repeat for each', pathsOf(shape, true))}
    {list && <p>Fields on this part and its children use each item in {list}.</p>}
    {node.tag === 'img' ? select('src', 'Image source', fields) :
      (rule.text || (node.children.every((c) => typeof c === 'string') && !/^(input|br|hr|textarea|select)$/.test(node.tag))) && select('text', 'Text field', fields)}
    {select('show', 'Visibility field', fields)}
    {rule.show && <label><input type="checkbox" checked={!!rule.invert} onChange={(e) => set('invert', e.target.checked)} /> Show when false or empty</label>}
    {node.tag === 'button' && <label>Button callback<input className="rk-ws-input" maxLength={64} placeholder="onAddToCart" value={rule.callback || ''} onChange={(e) => set('callback', e.target.value)} /></label>}
    {['input', 'select', 'textarea'].includes(node.tag) && <>
      <label><input type="checkbox" checked={!!rule.required} onChange={(e) => set('required', e.target.checked)} /> Required field</label>
      {node.tag === 'input' && select('format', 'Input type', ['text', 'email', 'url', 'tel', 'password'])}
      {node.tag !== 'select' && <label>Minimum length<input className="rk-ws-input" type="number" min={0} max={10000} value={rule.minLength || ''} onChange={(e) => set('minLength', e.target.value)} /></label>}
    </>}
    {node.binding && <button type="button" className="rk-dna-button" onClick={() => update(undefined)}>Clear part bindings</button>}
  </>;
}

function Output({ tree, sample, doc, shell }) {
  const { page, files } = usePage();
  const [title, setTitle] = useState('ProductGrid'), [format, setFormat] = useState('tsx'), [note, setNote] = useState('');
  const path = componentName(title) + '.' + format;
  const view = useMemo(() => previewBindings(tree, sample), [tree, sample]);
  const output = useMemo(() => view.error ? view : writeBoundPage({ tree, sample, title, path, files, page, typed: format === 'tsx',
    loudIn: (node) => doc?.defaultView ? overruled(doc, node) : [] }), [tree, sample, title, path, files, page, format, view, doc]);
  const assets = pageExtras(tree).files;
  async function save() {
    if (!assets.size) { downloadTextFile(path, output.code, 'text/plain'); return; }
    try {
      const { default: JSZip } = await import('jszip');
      if (assets.has(path)) { setNote('Choose a different component name.'); return; }
      const zip = new JSZip();
      zip.file(path, output.code);
      for (const [name, blob] of assets) zip.file(name, blob);
      downloadBlob('bound-page.zip', await zip.generateAsync({ type: 'blob' }));
    } catch { setNote('Could not bundle this page.'); }
  }
  if (output.error) return <p role="alert">{output.error}</p>;
  return <div className="rk-bind-fields">
    <div className="rk-bind-bar">
      <label>Component name<input className="rk-ws-input" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Code format<select className="rk-ws-input" value={format} onChange={(e) => setFormat(e.target.value)}>
        <option value="tsx">React TSX</option><option value="jsx">React JSX</option>
      </select></label>
    </div>
    <iframe sandbox="allow-same-origin" title="Bound page preview" srcDoc={previewHtml(shell, view.preview)}
      onLoad={(e) => { setNote(''); listenPreview(e.currentTarget, setNote); }} />
    {view.truncated && <p>Preview shortened. Export uses all records.</p>}
    <p>Remote images stay offline. The preview shows embedded raster images and checks form validity before reporting callbacks.</p>
    <div className="rk-bind-bar">
      <button type="button" className="rk-cta rk-ws-btn" onClick={save}>Download {assets.size ? 'component ZIP' : path}</button>
      <button type="button" className="rk-dna-button" onClick={async () => setNote(await copyToClipboard(output.code) ? 'Code copied.' : 'Could not copy code.')}>Copy component</button>
    </div>
    {note && <p role="status">{note}</p>}
    <details><summary>Generated {format.toUpperCase()}</summary><pre>{output.code}</pre></details>
  </div>;
}
export default function DataBindings({ tree, change, picked, shell, doc }) {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false), [text, setText] = useState(demoData);
  const [choice, setChoice] = useState(null), [array, setArray] = useState('');
  const sample = useMemo(() => parseSample(text), [text]);
  const arrays = pathsOf(sample.shape, true), target = arrays.includes(array) ? array : arrays[0];
  const parts = open ? bindingTargets(tree) : [];
  const selected = parts.find(({ node }) => node.id === choice) || parts[0];
  function insert(kind) {
    const node = bindingStarter(kind, target, sample.shape);
    change(edit(tree, mainOf(tree).id, (main) => ({ ...main, children: [...main.children.filter((n) => !n.isAuto || n.children.length), node] })));
    setChoice(node.children[0].id);
  }
  return <>
    <button type="button" className="rk-dna-button" onClick={() => { setChoice(picked); setOpen(true); dialog.current.showModal(); }}>Data bindings</button>
    <dialog className="rk-source-dialog rk-bind" aria-label="Data bindings" ref={dialog} onClose={() => setOpen(false)}>
      <header><h2>Data bindings</h2><button type="button" className="rk-ws-icon-btn" aria-label="Close data bindings" onClick={() => dialog.current.close()}><X size={16} /></button></header>
      {open && <div className="rk-bind-columns">
        <div className="rk-bind-fields">
          <TextSource title="Sample API JSON" value={text} onChange={setText} accept=".json,application/json" />
          <p>Data stays in this tab. Changes apply to the current page state and can be undone in the builder.</p>
          {sample.error ? <p role="alert">{sample.error}</p> : <>
            {target && <label>Array for new parts<select className="rk-ws-input" value={target} onChange={(e) => setArray(e.target.value)}>
              {arrays.map((path) => <option key={path}>{path}</option>)}
            </select></label>}
            <div className="rk-bind-bar">{['cards','table','form'].map((kind) =>
              <button type="button" className="rk-dna-button" key={kind} disabled={kind !== 'form' && !target} onClick={() => insert(kind)}>Add {kind}</button>)}</div>
            {selected && <>
              <label>Page part<select className="rk-ws-input" value={selected.node.id} onChange={(e) => setChoice(e.target.value)}>
                {parts.map(({ node, depth }, i) => <option key={node.id} value={node.id}>{i + 1}. {'· '.repeat(depth - 2)}{node.tag} · {partName(node)}{node.binding ? ' ✓' : ''}</option>)}
              </select></label>
              <RuleEditor selected={selected} shape={sample.shape} update={(binding, key) => change(edit(tree, selected.node.id, (node) => ({ ...node, binding })),
                ['callback','minLength'].includes(key) ? 'binding-' + selected.node.id + key : '')} />
            </>}
          </>}
        </div>
        {isBlank(tree) ? <p>Add cards, a table or a form here, or choose parts from the builder.</p> :
          !sample.error && <Output tree={tree} sample={sample} doc={doc} shell={shell} />}
      </div>}
    </dialog>
  </>;
}
