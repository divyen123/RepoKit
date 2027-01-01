import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { useState } from 'react';
import { ICONS, MOTIONS, title } from '../../../core/assets/components/catalog.js';
import { settings } from '../../../core/assets/components/design.js';
import { SURFACES, surfaceInk } from '../../../core/assets/surfaces.js';

function Text({ label, value, edit, multiline = false, help }) {
  const Element = multiline ? 'textarea' : 'input';
  return (
    <label className="rk-cb-field">
      <span>{label}</span>
      <Element className="rk-ws-input" aria-label={label} value={value} maxLength={multiline ? 600 : 160} rows={multiline ? 3 : undefined}
        onChange={(event) => edit(event.target.value)} />
      {help && <small>{help}</small>}
    </label>
  );
}

function Choice({ label, value, options, edit }) {
  return (
    <label className="rk-cb-field">
      <span>{label}</span>
      <select aria-label={label} value={value} className="rk-ws-input" onChange={(event) => edit(event.target.value)}>
        {options.map((s) => <option key={s} value={s}>{title(s)}</option>)}
      </select>
    </label>
  );
}

function Check({ label, value, edit }) {
  return <label className="rk-cb-check"><input type="checkbox" checked={value} onChange={(event) => edit(event.target.checked)} /> {label}</label>;
}

export function Colour({ label, value, edit }) {
  const [draft, setDraft] = useState(null);
  function change(event) {
    const text = event.target.value;
    setDraft(text);
    if (/^#?[\da-f]{6}$/i.test(text)) edit('#' + text.slice(-6).toLowerCase());
  }
  return (
    <div className="rk-cb-field">
      <span>{label}</span>
      <div className="rk-cb-colour">
        <input type="color" aria-label={label} value={value} onChange={(event) => edit(event.target.value)} />
        <input aria-label={`${label} hex`} spellCheck={false} maxLength={7} value={draft ?? value} onChange={change}
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} onBlur={() => setDraft(null)} />
      </div>
    </div>
  );
}

function Slider({ label, value, min = 0, max, step = 1, unit = 'px', edit }) {
  return (
    <label className="rk-cb-slider">
      <span>{label}</span>
      <input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={(event) => edit(Number(event.target.value))} />
      <output>{value}{unit}</output>
    </label>
  );
}

function Content({ type, b, field }) {
  return (
    <>
      {b.detail != null && <Text label={type === 'input' ? 'Placeholder' : 'Description'} {...field('detail')} multiline={['card', 'accordion', 'toast'].includes(type)} />}
      <div className="rk-cb-pair">
        {b.action != null && <Text label={({ input: 'Prefix', tooltip: 'Shortcut', badge: 'Count', accordion: 'Number' })[type] || 'Action text'} {...field('action')} />}
        {b.icon != null && <Choice label="Icon" options={['None', ...Object.keys(ICONS)]} {...field('icon')} />}
        {b.art && <Choice label="Artwork" options={['Peaks', 'Orbit', 'Bloom']} {...field('art')} />}
        {b.inputType && <Choice label="Input type" options={['text', 'search', 'email', 'password', 'tel', 'url']} {...field('inputType')} />}
        {b.fieldName != null && <Text label="Field name" {...field('fieldName')} />}
        {b.side && <Choice label="Position" options={['Top', 'Bottom', 'Left', 'Right']} {...field('side')} />}
        {b.price != null && <Text label="Price" {...field('price')} />}
        {b.ribbon != null && <Text label="Ribbon" {...field('ribbon')} />}
      </div>
      {b.items != null && <Text label={type === 'pricing' ? 'Features' : 'Tabs'} multiline {...field('items')}
        help={type === 'pricing' ? 'One feature per line, up to eight.' : 'One tab per line, up to eight. Use Label | Panel text.'} />}
      {b.checked != null && <Check label="Start switched on" {...field('checked')} />}
      {b.expanded != null && <Check label="Start expanded" {...field('expanded')} />}
      {b.value != null && <Slider label="Progress" max={100} unit="%" {...field('value')} />}
      {b.thickness != null && <Slider label="Thickness" min={3} max={28} {...field('thickness')} />}
      {b.seconds != null && <><Slider label="Auto dismiss" max={20} unit="s" {...field('seconds')} /><small>Set to 0 to keep the notification open.</small></>}
    </>
  );
}

function Effects({ current, overrides, update, tune }) {
  return (
    <section>
      <h4>Visual effects</h4>
      <div className="rk-cb-tools">
        {Object.entries(SURFACES).map(([kind, name]) => {
          const key = kind + 'Effect', value = current[key];
          const custom = overrides && Object.hasOwn(overrides, key);
          return (
            <div key={kind} data-on={!!value}>
              <button type="button" onClick={() => tune(kind, value)} aria-label={`Tune ${name}`}>
                <SlidersHorizontal aria-hidden="true" />{name}
              </button>
              {value && <button type="button" title={`Remove ${name}`} aria-label={`Remove ${name}`} onClick={() => update({ [key]: null })}><X /></button>}
              {custom && <button type="button" aria-label={`Inherit ${name}`} title="Use Default" onClick={() => update({ [key]: undefined })}><RotateCcw /></button>}
            </div>
          );
        })}
      </div>
      {(current.glassEffect || current.backgroundEffect) && <small>Remove the fill effects to edit the base background.</small>}
    </section>
  );
}

export default function Properties({ design, state, update, reset, tune, link, showTokens }) {
  const { type, base } = design, current = settings(design, state), shared = state === 'default';
  const customFill = current.glassEffect || current.backgroundEffect;
  const field = (key) => ({ value: current[key], edit: (value) => update({ [key]: value }) });
  return (
    <aside className="rk-cb-props rk-scroll" aria-label="Component properties">
      <header>
        <h3>{shared ? 'Properties' : `${title(state)} state`}</h3>
        <button className="rk-ws-ghost-btn" type="button" onClick={reset} disabled={!shared && !design.overrides[state]}>
          <RotateCcw aria-hidden="true" />{shared ? 'Reset preset' : 'Reset state'}
        </button>
      </header>
      <section>
        {!shared && <p>Changes here apply only to {title(state)}. Edit Default for shared properties.</p>}
        <Text label={shared ? 'Label' : 'State label'} {...field('label')} />
        {shared && <Content type={type} b={base} field={field} />}
      </section>
      {shared && <section>
        <h4>Design tokens</h4>
        <div className="rk-cb-pair">
          <select aria-label="Component theme" className="rk-ws-input" value={design.mode || ''} onChange={(e) => link(e.target.value)}>
            <option value="">Unlinked</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
          <button type="button" className="rk-dna-button" onClick={showTokens}>Edit tokens</button>
        </div>
        {design.mode && <small>Linked to {design.tokens.prefix}. Manual edits override tokens.</small>}
      </section>}
      <Effects current={current} overrides={design.overrides[state]} update={update} tune={tune} />
      <section>
        <h4>Appearance</h4>
        <div className="rk-cb-pair">
          {!customFill && <Colour label="Background" {...field('background')} />}
          <Colour label="Text" value={surfaceInk(current)}
            edit={(foreground) => update({ foreground, ...(customFill && { matchText: false }) })} />
          <Colour label="Accent" {...field('accent')} />
          {!current.borderEffect && <Colour label="Border" {...field('border')} />}
        </div>
        {customFill ? <Check label="Adjust text contrast for this fill" value={current.matchText !== false} edit={(matchText) => update({ matchText })} />
          : <Check label="Gradient fill" {...field('gradient')} />}
        {!customFill && current.gradient && <>
          <Colour label="End colour" {...field('end')} />
          <Slider label="Angle" max={360} unit="°" {...field('angle')} />
        </>}
        {!current.borderEffect && <Slider label="Radius" max={50} {...field('radius')} />}
        <Slider label="Padding" min={2} max={36} {...field('padding')} />
        {!current.borderEffect && <Slider label="Border width" max={6} {...field('borderWidth')} />}
        {!current.shadowEffect && <Slider label="Shadow" max={36} {...field('shadow')} />}
        <Slider label="Opacity" min={10} max={100} unit="%" {...field('opacity')} />
      </section>
      <section>
        <h4>Typography</h4>
        <Slider label="Font size" min={10} max={32} {...field('fontSize')} />
        <Slider label="Weight" min={300} max={900} step={100} unit="" {...field('weight')} />
      </section>
      <section>
        <h4>Motion</h4>
        <button type="button" className="rk-dna-button" aria-label="Open Motion Designer" onClick={() => tune('motion', current.motionEffect)}>
          <SlidersHorizontal aria-hidden="true" /> {current.motionEffect ? `Edit ${current.motionEffect.label}` : 'Motion Designer'}
        </button>
        {(current.motionEffect || design.overrides[state]?.motionEffect === null) && <div className="rk-cb-pair">
          {current.motionEffect && <button type="button" className="rk-dna-button" onClick={() => update({ motionEffect: null })}>Remove motion</button>}
          {!shared && design.overrides[state]?.motionEffect !== undefined &&
            <button type="button" className="rk-dna-button" onClick={() => update({ motionEffect: undefined })}>Inherit motion</button>}
        </div>}
        <Choice label="Effect" options={MOTIONS} {...field('motion')} />
        <Slider label="Scale" min={65} max={130} unit="%" {...field('scale')} />
        <Slider label="Duration" min={50} max={2500} step={design.tokens ? 25 : 50} unit="ms" {...field('duration')} />
      </section>
    </aside>
  );
}
