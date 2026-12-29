import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { readColor, toHex } from '../../core/page/lineup.js';
import { styleOf } from '../../page/frame.js';
import { colorUses } from '../../page/measure.js';

const GROUPS = [
  { title: 'Size', rows: [['width', 'Width', 'px'], ['height', 'Height', 'px'], ['max-width', 'At most', 'px']] },
  { title: 'Space inside', rows: [['padding-top', 'Top', 'px'], ['padding-bottom', 'Bottom', 'px'], ['padding-left', 'Left', 'px'], ['padding-right', 'Right', 'px']] },
  { title: 'Space outside', rows: [['margin-top', 'Top', 'px'], ['margin-bottom', 'Bottom', 'px'], ['margin-left', 'Left', 'px'], ['margin-right', 'Right', 'px'], ['gap', 'Between parts', 'px', 'box']] },
  { title: 'Look', rows: [['background-color', 'Background', 'color'], ['border-color', 'Border', 'color'], ['border-width', 'Border width', 'px'], ['border-radius', 'Corners', 'px'], ['box-shadow', 'Shadow', 'shadow']] },
  { title: 'Text', rows: [['color', 'Colour', 'color'], ['font-size', 'Size', 'px'], ['font-weight', 'Weight', 'weight'], ['line-height', 'Line height', 'px'], ['text-align', 'Align', 'align']] },
];
const LONG = { gap: 'row-gap', 'border-radius': 'border-top-left-radius', 'border-width': 'border-top-width', 'border-color': 'border-top-color' };
const WEIGHTS = ['300', '400', '500', '600', '700', '800'], ALIGNS = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];
const SHADOWS = [['none', 'None'], ['0 1px 3px rgb(0 0 0 / 0.16)', 'Soft'], ['0 8px 28px rgb(0 0 0 / 0.18)', 'Strong']];
/** Browsers write a shadow in another order, so only its numbers are compared. */
const numbersIn = (shadow) => (shadow.match(/[\d.]+/g) || []).map(Number).filter(Boolean).sort().join(' ');
const isFlow = (el) => /flex|grid/.test(styleOf(el).display);

function Pixels({ value, label, onChange }) {
  const [draft, setDraft] = useState(null), number = Number.parseFloat(value), shown = Number.isFinite(number) ? Math.round(number * 10) / 10 : '';
  const step = (by) => onChange(`${Math.round(((shown || 0) + by) * 100) / 100}px`, 'step');
  return (
    <span className="rk-fe-number">
      <button type="button" aria-label={`${label}: one less`} onClick={() => step(-1)}><Minus aria-hidden="true" /></button>
      <input type="number" aria-label={label} value={draft ?? shown} placeholder="auto" onChange={(event) => { setDraft(event.target.value); if (event.target.value !== '') onChange(`${event.target.value}px`, 'type'); }} onBlur={() => setDraft(null)} />
      <button type="button" aria-label={`${label}: one more`} onClick={() => step(1)}><Plus aria-hidden="true" /></button>
    </span>
  );
}

function Value({ type, label, value, colors, onChange }) {
  if (type === 'color') {
    const isSolid = Boolean(readColor(value)), hex = isSolid ? toHex(value) : '#ffffff';
    return (
      <span className="rk-fe-colors">
        {colors.map((color) => <button key={color} type="button" style={{ background: color }} aria-label={`${label}: ${color}, used on this page`} title={`${color}, used on this page`} aria-pressed={isSolid && hex === color} onClick={() => onChange(color)} />)}
        <label className="rk-fe-color"><input type="color" aria-label={label} value={hex} onChange={(event) => onChange(event.target.value, 'type')} /><span>{isSolid ? hex : /, 0\)$|transparent/.test(value) ? 'None' : 'See-through'}</span></label>
      </span>
    );
  }
  if (type === 'weight') return <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>{[...new Set([...WEIGHTS, value])].sort().map((option) => <option key={option}>{option}</option>)}</select>;
  if (type === 'shadow') { const now = SHADOWS.find(([shadow]) => numbersIn(shadow) === numbersIn(value)); return <select aria-label={label} value={now?.[0] ?? ''} onChange={(event) => onChange(event.target.value)}>{!now && <option value="">As it is</option>}{SHADOWS.map(([shadow, name]) => <option key={name} value={shadow}>{name}</option>)}</select>; }
  if (type === 'align') { const now = { start: 'left', end: 'right' }[value] || value; return <span className="rk-dna-segment">{ALIGNS.map(([id, name]) => <button key={id} type="button" aria-pressed={now === id} onClick={() => onChange(id)}>{name}</button>)}</span>; }
  return <Pixels value={value} label={label} onChange={onChange} />;
}

/** The colours a page uses most for one purpose, so that a new part can have the same ones. */
function pageColors(doc) {
  const uses = colorUses(doc), top = (prop) => uses.filter((use) => use.prop === prop && readColor(use.color)).sort((a, b) => b.ids.length - a.ids.length).slice(0, 5).map((use) => toHex(use.color));
  return { color: top('color'), 'background-color': top('background-color'), 'border-color': top('border-color') };
}

/** Sizes, spaces, colours and text of one element. `changed` holds the names that were already changed, `only` the names to show. */
export default function StyleFields({ el, changed, only, onChange }) {
  const css = styleOf(el), [colors] = useState(() => pageColors(el.ownerDocument));
  const groups = GROUPS.map((group) => ({ ...group, rows: group.rows.filter(([prop, , , need]) => (!only || only.includes(prop)) && (need !== 'box' || isFlow(el))) })).filter(({ rows }) => rows.length);
  return groups.map((group) => (
    <fieldset key={group.title} data-pairs={/^S/.test(group.title) || undefined}>
      <legend>{group.title}</legend>
      {group.rows.map(([prop, label, type]) => <div key={prop} data-changed={changed.has(prop) || undefined}><span>{label}</span><Value type={type} label={`${group.title}: ${label}`} colors={colors[prop] || []} value={css.getPropertyValue(LONG[prop] || prop)} onChange={(value, gesture) => onChange(prop, value, gesture)} /></div>)}
    </fieldset>
  ));
}
