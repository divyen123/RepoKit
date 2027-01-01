import { coreOf, findIn, isControl, isShell, linesOf, partName, pathTo, unitOf, wordsOf } from '../../core/page/tree.js';
import { byId } from '../../page/frame.js';
import { dataField } from '../../core/page/states.js';
import StyleFields from '../frontend/StyleFields.jsx';

const ALIGN = { row: [['flex-start', 'Top'], ['center', 'Middle'], ['flex-end', 'Bottom'], ['stretch', 'Same height']], column: [['flex-start', 'Left'], ['center', 'Centre'], ['flex-end', 'Right'], ['stretch', 'Full width']], grid: [['start', 'Top'], ['center', 'Middle'], ['end', 'Bottom'], ['stretch', 'Same height']] };
const SPREAD = [['flex-start', 'Start'], ['center', 'Centre'], ['flex-end', 'End'], ['space-between', 'Spread']], KINDS = [['row', 'Row'], ['column', 'Column'], ['grid', 'Grid']];
const COLUMNS = [['', 'As fits'], ['2', '2'], ['3', '3'], ['4', '4']], AS_FITS = 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', WIDTHS = [['', 'Full'], ['1200px', '1200'], ['960px', '960'], ['640px', '640']];
const PAGE_LOOK = ['background-color', 'color', 'font-size', 'line-height'];
const INPUTS = ['text', 'email', 'password', 'number', 'date', 'tel', 'url', 'search', 'checkbox', 'radio'].map((type) => [type, { text: 'Text', email: 'Email', password: 'Password', number: 'Number', date: 'Date', tel: 'Phone', url: 'Web address', search: 'Search', checkbox: 'Checkbox', radio: 'One of several' }[type]]);
/** What can be said about some elements besides their look: [attribute, label, choices or kind]. */
const ABOUT = {
  a: [['href', 'Leads to']], img: [['src', 'Address'], ['alt', 'In words']], button: [['type', 'When pressed', [['button', 'Up to you'], ['submit', 'Sends the form']]]], details: [['open', 'Open at first', 'flag']],
  input: [['type', 'Kind', INPUTS], ['placeholder', 'Hint in it'], ['maxlength', 'Most letters', 'number'], ['required', 'Must be filled in', 'flag']], textarea: [['placeholder', 'Hint in it'], ['rows', 'Lines high', 'number'], ['maxlength', 'Most letters', 'number'], ['required', 'Must be filled in', 'flag']], select: [['required', 'Must be filled in', 'flag']],
};

const Choice = ({ label, value, options, onChange }) => <div><span>{label}</span><span className="rk-dna-segment" role="group" aria-label={label}>{options.map(([id, name]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}</span></div>;

/** One fact about an element. A picture of the project has no address that people could read, so its place in the project is shown. */
function Fact({ node, name, label, kind, onChange }) {
  const own = node.attrs[name] ?? '', value = name === 'src' ? node.attrs['data-rk-file'] || (/^(?:data|blob):/.test(own) ? '' : own) : own, set = (next) => onChange(node.id, name === 'src' ? { src: next, 'data-rk-file': null } : { [name]: next === '' && name !== 'alt' ? null : next });
  if (kind === 'flag') return <label className="rk-part-fact"><span>{label}</span><input type="checkbox" checked={name in node.attrs} onChange={(event) => onChange(node.id, { [name]: event.target.checked ? '' : null })} /></label>;
  return (
    <label className="rk-part-fact"><span>{label}</span>
      {Array.isArray(kind) ? <select value={value || kind[0][0]} onChange={(event) => set(event.target.value)}>{kind.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
        : <input className="rk-ws-input" type={kind || 'text'} min={kind ? 1 : undefined} spellCheck={name === 'alt' || name === 'placeholder'} value={value} placeholder={name === 'src' ? 'https://…' : undefined} onChange={(event) => set(event.target.value)} />}
    </label>
  );
}

/** Everything that can be done with the picked part of the new page. `pictures` are those of the open page. */
export default function PartPanel({ doc, tree, id, pictures, onPick, onStyle, onWords, onLines, onAttrs, onTag, onBox, onWrap, onUnwrap, extra }) {
  const path = pathTo(tree, id)?.filter((item) => !isShell(item)), el = byId(doc, id);
  if (!path || !el) return <p className="rk-fe-hint">Click a part of the new page to change it.</p>;
  const node = path.at(-1), isPage = path.length === 1 || node.tag === 'main', around = path.slice(1).filter(({ tag }) => tag !== 'main'), unit = pathTo(tree, unitOf(tree, id)).at(-2), words = wordsOf(node), lines = linesOf(node), { style } = node;
  const control = node.tag === 'label' ? findIn(node, isControl) : null, about = control || node, choices = control && linesOf(control), kind = node.box, inRow = unit?.box === 'row', isTop = unit === tree || unit?.tag === 'main', columns = style['grid-template-columns']?.match(/^repeat\((\d)/)?.[1] || '';
  const isStack = unit?.box === 'column' && unit.style.display === 'flex', side = unit?.style['align-items'] || 'stretch', fills = inRow ? /^\d* ?1 /.test(style.flex || '') : style.width === '100%' || (isStack && !style.width && (style['align-self'] || side) === 'stretch');
  const fill = inRow ? { flex: '1 1 240px', width: null } : isStack ? { 'align-self': 'stretch', width: null, flex: null } : { width: '100%', flex: null, 'align-self': null }, asNeeded = { flex: inRow ? 'none' : null, width: null, ...(inRow ? {} : { 'align-self': side === 'stretch' ? 'flex-start' : null }) };
  if (isPage) return (
    <div className="rk-fe-style">
      <h3>The new page</h3>
      <p className="rk-fe-hint">Click a part to change it, and twice to write on it. Drag it to another place.</p>
      <StyleFields key={tree.id} el={byId(doc, tree.id)} only={PAGE_LOOK} changed={new Set(Object.keys(tree.style))} onChange={(prop, value, gesture) => onStyle({ [prop]: value, 'min-height': '100vh' }, gesture && `${gesture} ${tree.id} ${prop}`, tree.id)} />
      <dl className="rk-part-keys">{[['Enter', 'Write on it'], ['Alt + arrows', 'Move it'], ['Ctrl + D', 'Copy it beside'], ['Ctrl + C, X, V', 'Copy, cut, paste'], ['Delete', 'Remove it'], ['Ctrl + Z', 'Undo']].map(([keys, text]) => <div key={keys}><dt>{keys}</dt><dd>{text}</dd></div>)}</dl>
    </div>
  );
  return (
    <div className="rk-fe-style">
      <nav aria-label="Around this part"><button type="button" onClick={() => onPick(null)}>Page</button>{around.slice(-4).map((item) => <button key={item.id} type="button" aria-current={item === node || undefined} onClick={() => onPick(item.id)}>{partName(item).split(' “')[0]}</button>)}</nav>
      <h3>{partName(node)}</h3>
      {words !== null && <label className="rk-fe-words"><span>Words</span><textarea rows={2} value={words} onChange={(event) => onWords(event.target.value)} /></label>}
      {words !== null && node.children.length === 1 && <label className="rk-fe-words"><span>React data field</span>
        <input className="rk-ws-input" placeholder="Optional, e.g. title" maxLength={50} value={node.attrs['data-rk-prop'] || ''} onChange={(e) => onAttrs(id, { 'data-rk-prop': e.target.value || null })} />
        <small>{node.attrs['data-rk-prop'] && !dataField(node.attrs['data-rk-prop']) ? 'Invalid field. Start with a letter and use letters, digits or underscores. Only the words will export.' : 'All-state React export uses this field from data, with the words above as fallback.'}</small>
      </label>}
      {node.tag === 'button' && <label className="rk-build-state"><input type="checkbox" checked={node.attrs['data-rk-retry'] === 'true'} onChange={(e) => onAttrs(id, { 'data-rk-retry': e.target.checked ? 'true' : null })} /> Call onRetry in React</label>}
      {(lines || choices) && <label className="rk-fe-words"><span>{lines && node.tag !== 'select' ? 'Lines' : 'Choices, one on each line'}</span><textarea rows={4} value={(lines || choices).join('\n')} onChange={(event) => onLines(lines ? node.id : control.id, event.target.value.split('\n'))} /></label>}
      {extra}
      {ABOUT[about.tag] && <fieldset><legend>{control ? 'The field' : 'What it is'}</legend>{ABOUT[about.tag].map(([name, label, type]) => <Fact key={name} node={about} name={name} label={label} kind={type} onChange={onAttrs} />)}</fieldset>}
      {node.tag === 'img' && pictures.length > 0 && <div className="rk-part-pictures" role="group" aria-label="Pictures of your page">{pictures.slice(0, 12).map(({ id: key, name, node: own }) => { const { src, alt = '', 'data-rk-file': file = null } = coreOf(own).attrs; return <button key={key} type="button" title={name} aria-label={`Use ${name}`} aria-pressed={src === node.attrs.src} onClick={() => onAttrs(node.id, { src, alt, 'data-rk-file': file })}><img src={src} alt="" /></button>; })}</div>}
      {/^h[1-4]$/.test(node.tag) && <fieldset><legend>What it is</legend><Choice label="Level" value={node.tag} options={['h1', 'h2', 'h3', 'h4'].map((tag) => [tag, tag[1]])} onChange={onTag} /></fieldset>}
      {kind && (
        <fieldset>
          <legend>Layout</legend>
          <Choice label="Its parts" value={kind} options={KINDS} onChange={onBox} />
          {kind === 'grid' && <Choice label="Columns" value={columns} options={COLUMNS} onChange={(count) => onStyle({ 'grid-template-columns': count ? `repeat(${count}, minmax(0, 1fr))` : AS_FITS })} />}
          {style.display && <Choice label={kind === 'column' ? 'Side' : 'Height'} value={style['align-items'] || 'stretch'} options={ALIGN[kind]} onChange={(value) => onStyle({ 'align-items': value })} />}
          {kind === 'row' && <Choice label="Place" value={style['justify-content'] || 'flex-start'} options={SPREAD} onChange={(value) => onStyle({ 'justify-content': value })} />}
          {node.tag === 'section' && isTop && <Choice label="Width" value={style['max-width'] || ''} options={WIDTHS} onChange={(value) => onStyle(value ? { 'max-width': value, width: '100%', margin: '0 auto' } : { 'max-width': null, width: null, margin: null })} />}
        </fieldset>
      )}
      {!isTop && (
        <fieldset>
          <legend>Room it takes</legend>
          <Choice label="Width" value={fills ? 'fill' : style.width ? 'fixed' : 'own'} options={[['own', 'As needed'], ['fill', inRow ? 'Share the row' : 'Full width']]} onChange={(value) => onStyle(value === 'fill' ? fill : asNeeded)} />
        </fieldset>
      )}
      <StyleFields key={id} el={el} changed={new Set(Object.keys(style))} onChange={(prop, value, gesture) => onStyle({ [prop]: value, ...(prop === 'width' ? { flex: inRow ? 'none' : null } : {}) }, gesture && `${gesture} ${id} ${prop}`)} />
      {!isTop && <fieldset><legend>Boxes</legend><div className="rk-part-boxes">{['Row', 'Column', 'Card'].map((name) => <button key={name} type="button" className="rk-dna-button" onClick={() => onWrap(name.toLowerCase())}>Put a {name.toLowerCase()} around it</button>)}{kind && node.children.length > 0 && <button type="button" className="rk-dna-button" onClick={onUnwrap}>Take this box away</button>}</div></fieldset>}
    </div>
  );
}
