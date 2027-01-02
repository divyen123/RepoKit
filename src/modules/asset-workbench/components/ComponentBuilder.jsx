import {
  BadgeCheck, Bell, ChartNoAxesColumn, ChevronDown, CircleHelp, Columns3, CreditCard, Image,
  ListCollapse, LoaderCircle, Monitor, Moon, MousePointerClick, RotateCcw, Search, Smartphone, Sun, Tablet, TextCursorInput, ToggleRight,
} from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { PRESETS, STATES, title, TYPES } from '../../../core/assets/components/catalog.js';
import { designFor, resetState, settings, updateDesign } from '../../../core/assets/components/design.js';
import { generateTokens, THEMES } from '../../../core/assets/tokens/theme.js';
import { withTokens } from '../../../core/assets/tokens/bindings.js';
import { slot } from '../../../core/assets/library/items.js';
import Properties from './Properties.jsx';
import Preview from './Preview.jsx';
import ApplyEffect from './ApplyEffect.jsx';
import './builder.css';

const ExportDialog = lazy(() => import('./ExportDialog.jsx'));
const DesignSystem = lazy(() => import('./DesignSystem.jsx'));
const TokenStudio = lazy(() => import('../tokens/TokenStudio.jsx'));
const MyLibrary = lazy(() => import('../library/MyLibrary.jsx'));
const icons = [MousePointerClick, Image, TextCursorInput, ToggleRight, LoaderCircle, BadgeCheck, CircleHelp, ChartNoAxesColumn, Columns3, ListCollapse, CreditCard, Bell];
const devices = [['Desktop', Monitor], ['Tablet', Tablet], ['Mobile', Smartphone]];

function Library({ type, select, drafts }) {
  const [query, setQuery] = useState('');
  const matches = PRESETS.filter((p) => `${TYPES[p.type]} ${p.name} ${p.base.label}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <nav className="rk-cb-library rk-scroll" aria-label="Component library">
      <h3>Library <small>{PRESETS.length}</small></h3>
      <label><Search aria-hidden="true" />
        <input className="rk-ws-input" type="search" aria-label="Search components" placeholder="Search components" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {query.trim() ? <>
        {matches.map((p) => (
          <button key={p.id} type="button" onClick={() => { select(p); setQuery(''); }}>
            <span>{p.name}<small>{TYPES[p.type]}</small></span>
          </button>
        ))}
        {!matches.length && <p>No matching presets</p>}
      </> : Object.entries(TYPES).map(([id, label], index) => {
        const Icon = icons[index];
        const items = PRESETS.filter((p) => p.type === id);
        return (
          <button type="button" key={id} aria-label={label} aria-current={type === id ? 'true' : undefined}
            onClick={() => select(items.find((p) => p.id === drafts[id]) || items[0])}>
            <Icon aria-hidden="true" /><span>{label}</span><small>{items.length}</small>
          </button>
        );
      })}
    </nav>
  );
}

function Presets({ selected, drafts, select, resolve }) {
  const items = PRESETS.filter((p) => p.type === selected.type);
  return (
    <section className="rk-cb-presets" aria-label="Presets">
      <h3>Presets</h3>
      <div>{items.map((item) => {
        const edited = drafts[item.id];
        return (
          <div key={item.id} className="rk-cb-sample" data-picked={selected.id === item.id || undefined} data-type={item.type}>
            <div inert aria-hidden="true"><div><Preview mini state={item.type === 'tooltip' ? 'hover' : 'default'} design={resolve(edited || designFor(item))} /></div></div>
            <button type="button" aria-pressed={item.id === selected.id} onClick={() => select(item)}>
              {edited && <i aria-hidden="true" title="Edited" />} {item.name}
            </button>
          </div>
        );
      })}</div>
    </section>
  );
}

function Example({ design, state, running }) {
  const [clicks, setClicks] = useState(0);
  const [exiting, setExiting] = useState(false);
  const animation = settings(design, state).motionEffect;
  const { base, type } = design;
  const help = {
    button: 'Click to test the action', input: 'Type to test the field', toggle: 'Click the switch to try it',
    tabs: 'Select a tab or use the arrow keys', tooltip: 'Hover or focus to show the tooltip',
    accordion: 'Click the title to expand or collapse', toast: 'Dismiss the notification to test it',
    pricing: 'Click the plan action to test it', card: 'Click the card action to test it',
  };
  return (
    <>
      <div className="rk-cb-surface">
        <Preview design={design} state={state} exiting={exiting} onAction={() => setClicks((n) => n + 1)} running={running} />
      </div>
      {animation?.trigger === 'exit' && <button type="button" className="rk-dna-button" onClick={() => setExiting(!exiting)}>{exiting ? 'Show component' : 'Preview exit'}</button>}
      <small role="status">{['disabled', 'loading'].includes(state) ? 'Interaction locked in this state'
        : clicks ? `${base.action || base.label} · Clicked ${clicks}${clicks === 1 ? ' time' : ' times'}` : help[type]}</small>
    </>
  );
}

function Canvas({ design, state, running, replay, retry, test, build }) {
  const [device, setDevice] = useState('Desktop');
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  const { base, type, name, id } = design;
  return (
    <section className="rk-cb-canvas" aria-label="Interactive preview">
      <header>
        <h3>{TYPES[type]} <ChevronDown aria-hidden="true" /> <b>{name}</b></h3>
        <div className="rk-cb-actions">
          <button className="rk-dna-button" type="button" onClick={build}>Design system</button>
          <button className="rk-dna-button" type="button" onClick={() => test({ design, state })}>Test &amp; use</button>
          <div className="rk-dna-segment" role="group" aria-label="Preview width">
            {devices.map(([mode, Icon]) => <button key={mode} type="button" aria-label={mode} title={mode} aria-pressed={device === mode} onClick={() => setDevice(mode)}><Icon /></button>)}
          </div>
          <button type="button" className="rk-ws-icon-btn" aria-label="Dark preview" aria-pressed={dark} title="Dark preview" onClick={() => setDark(!dark)}>{dark ? <Sun /> : <Moon />}</button>
          <button type="button" className="rk-ws-icon-btn" aria-label="Restart preview" title="Restart preview" onClick={retry}><RotateCcw /></button>
        </div>
      </header>
      <div className="rk-cb-frame" data-device={device} data-dark={dark}>
        <Example key={`${id} ${state} ${replay} ${base.expanded} ${base.checked} ${base.seconds}`} design={design} state={state} running={running} />
      </div>
    </section>
  );
}

export default function ComponentBuilder({ view, visit, active, exporting, close, tune, applying, finish, tools, restoreTool, saving, closeSave, test }) {
  const shown = view === 'components', tokensShown = view === 'tokens';
  const showComponents = () => visit('components');
  const [origins, setOrigins] = useState({});
  const [system, setSystem] = useState(null), [building, setBuilding] = useState(false);
  const [selected, setSelected] = useState(PRESETS[0]), [drafts, setDrafts] = useState({}), [last, setLast] = useState({});
  const [state, setState] = useState('default'), [replay, setReplay] = useState(0);
  const [theme, setTheme] = useState(THEMES[0]), [mode, setMode] = useState('light');
  const [links, setLinks] = useState({});
  const tokens = useMemo(() => generateTokens(theme), [theme]);
  const resolve = (draft) => withTokens(draft, tokens, links[draft.id]);
  const source = drafts[selected.id] || designFor(selected);
  const design = resolve(source);
  function link(value, all = false) {
    if (all) setLinks(value ? Object.fromEntries(PRESETS.map((item) => [item.id, value])) : {});
    else setLinks((current) => ({ ...current, [selected.id]: value }));
  }
  function select(preset, nextState = 'default') {
    setSelected(preset);
    setState(nextState);
    setLast({ ...last, [preset.type]: preset.id });
  }
  function apply(preset, nextState, draft) {
    setDrafts((all) => ({ ...all, [preset.id]: draft }));
    select(preset, nextState);
    setReplay((n) => n + 1);
    finish(true);
  }
  function update(patch) {
    setDrafts((all) => ({ ...all, [selected.id]: updateDesign(all[selected.id] || designFor(selected), state, patch) }));
  }
  function reset() {
    if (state === 'default') {
      setDrafts({ ...drafts, [selected.id]: undefined });
      setOrigins((all) => ({ ...all, [selected.id]: null }));
    } else setDrafts({ ...drafts, [selected.id]: resetState(source, state) });
    setReplay(replay + 1);
  }
  function remember(item) {
    setOrigins((all) => ({ ...all, [slot(item)]: { id: item.id, revision: item.revision } }));
  }
  function restore(item) {
    remember(item);
    const { kind, value } = item;
    if (value.theme) {
      setTheme(value.theme);
      setMode(value.mode);
      if (kind === 'component') setOrigins((all) => ({ ...all, tokens: null }));
    }
    if (kind === 'component') {
      const { id } = value.design;
      setDrafts((all) => ({ ...all, [id]: value.design }));
      setLinks((all) => ({ ...all, [id]: value.mode || null }));
      select(PRESETS.find((preset) => preset.id === id), value.state);
      setReplay((n) => n + 1);
      showComponents();
    } else if (kind === 'tokens') visit('tokens');
    else { restoreTool(item); visit('tuner'); }
  }
  return <>
    {(view === 'library' || (active && saving)) && <Suspense fallback={<span role="status">Opening library…</span>}>
      <MyLibrary view={view} visit={visit} active={active} restore={restore} origins={origins} remember={remember} closeSave={closeSave} test={test}
        editor={{ source, state, drafts, links, theme, mode, tools }} />
    </Suspense>}
    {tokensShown && <Suspense fallback={<span role="status">Opening design tokens…</span>}>
      <TokenStudio theme={theme} setTheme={setTheme} mode={mode} setMode={setMode} tokens={tokens}
        source={source} select={select} links={links} link={link} open={showComponents} />
      {active && exporting && <ExportDialog tokens={tokens} onClose={close} />}
    </Suspense>}
    {applying && active && <ApplyEffect effect={applying} selected={selected} drafts={drafts} state={state}
      cancel={() => finish(false)} save={apply} resolve={resolve} />}
    <div className="rk-cb" hidden={!shown}>
      <Library type={selected.type} select={select} drafts={last} />
      <div className="rk-cb-main">
        <Canvas design={design} state={state} running={active && shown} replay={replay} retry={() => setReplay(replay + 1)} test={test} build={() => setBuilding(true)} />
        {building && shown && active && <Suspense fallback={<span role="status">Opening design system…</span>}>
          <DesignSystem initial={system} drafts={drafts} theme={theme} mode={mode} selected={selected.id}
            finish={(snapshot, entry) => {
              setSystem(snapshot);
              setBuilding(false);
              if (entry) {
                const { id } = entry.design;
                setDrafts((all) => ({ ...all, [id]: entry.design }));
                setOrigins((all) => ({ ...all, [id]: null }));
                setLinks((all) => ({ ...all, [id]: null }));
                select(PRESETS.find((p) => p.id === id), entry.state);
                setReplay((n) => n + 1);
              }
            }} />
        </Suspense>}
        <div className="rk-cb-states" role="group" aria-label="Component state">
          {STATES.map((id) => (
            <button key={id} type="button" aria-pressed={state === id} data-edited={!!design.overrides[id] || undefined}
              onClick={() => setState(id)}>{title(id)}</button>
          ))}
        </div>
        <Presets selected={selected} select={select} drafts={drafts} resolve={resolve} />
      </div>
      <Properties key={`${design.id} ${state}`} design={design} state={state} update={update} reset={reset} tune={tune}
        link={link} showTokens={() => { if (design.mode) setMode(design.mode); visit('tokens'); }} />
      {active && shown && exporting && <Suspense fallback={<span role="status">Preparing export…</span>}><ExportDialog design={design} onClose={close} /></Suspense>}
    </div>
  </>;
}
