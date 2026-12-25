import { Handle, Position } from '@xyflow/react';
import { ChevronDown, Cloud, Database, FileCode2, Server } from 'lucide-react';
import { explainRoute, nameOfPart, plural, STATE_TEXT } from '../../core/outage/words.js';

const PART_ICONS = { server: Server, database: Database, service: Cloud };

/** The switch of a part, built like the ones in a fuse box. */
export function Breaker({ part, isOff, onToggle }) {
  const name = nameOfPart(part);
  return (
    <button type="button" role="switch" aria-checked={!isOff} aria-label={name} title={isOff ? `Switch ${name} on` : `Switch ${name} off`} onClick={onToggle} className="rk-breaker">
      <span className="rk-breaker-plate" aria-hidden="true" />
    </button>
  );
}

/** What the user sees on a screen: a blank page when nobody tells them, a message when somebody does. */
export function MiniScreen({ state, kind = 'screen' }) {
  return (
    <svg className="rk-mini" data-state={state} viewBox="0 0 56 42" width="56" height="42" aria-hidden="true">
      <rect className="rk-mini-frame" x="1" y="1" width="54" height="40" rx="5" />
      <path className="rk-mini-bar" d="M1 10h54" />
      {kind === 'tool' ? <path className="rk-mini-line" d="M7 5.5h10" /> : <path className="rk-mini-line" d="M6.5 5.5h.01M11 5.5h.01M15.5 5.5h.01" />}
      {state === 'fine' && <path className="rk-mini-line" d="M8 18h26M8 25h38M8 32h20" />}
      {state === 'shows' && <><rect className="rk-mini-alert" x="7" y="16" width="42" height="11" rx="2.5" /><path className="rk-mini-alert-text" d="M12 21.5h.01M17 21.5h24" /><path className="rk-mini-line" d="M8 34h16" /></>}
      {state === 'hides' && <rect className="rk-mini-blank" x="7" y="16" width="42" height="19" rx="2.5" />}
      {state === 'unsure' && <text className="rk-mini-unknown" x="28" y="31">?</text>}
    </svg>
  );
}

/** One light per route: lit while it works, out when it fails, red when it hides the failure. */
const lightOf = (state) => (!state || state.how === 'works' ? 'on' : /^(?:reply|down)$/.test(state.how) ? 'out' : 'bad');

export function PartNode({ data }) {
  const { part, isOff, preview, isSelected, onToggle, onSelect } = data;
  const Icon = PART_ICONS[part.kind];
  return (
    <div className="rk-outage-node" data-state={isOff ? 'off' : 'on'} data-selected={isSelected}>
      <button type="button" className="rk-outage-main" aria-pressed={isSelected} onClick={onSelect}>
        <Icon className="rk-outage-icon" aria-hidden="true" />
        <span className="min-w-0">
          <strong>{part.name}{part.detail && <> <em>{part.detail}</em></>}</strong>
          <small data-tone={!isOff && preview.isBad ? 'bad' : undefined}>{isOff ? 'Switched off' : preview.text}</small>
        </span>
      </button>
      <Breaker part={part} isOff={isOff} onToggle={onToggle} />
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

export function RoutesNode({ data }) {
  const { group, states, isOpen, isSelected, onSelect, onOpen } = data;
  const broken = group.routes.filter(({ id }) => lightOf(states.get(id)) !== 'on').length;
  const quiet = group.routes.filter(({ id }) => lightOf(states.get(id)) === 'bad').length;
  return (
    <div className="rk-outage-node is-routes" data-state={broken ? 'broken' : 'on'} data-selected={isSelected}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="rk-outage-routes-head">
        <button type="button" className="rk-outage-main" aria-pressed={isSelected} onClick={onSelect}>
          <FileCode2 className="rk-outage-icon" aria-hidden="true" />
          <span className="min-w-0">
            <strong>{group.name}</strong>
            <small data-tone={quiet ? 'bad' : undefined}>
              {broken ? `${broken} of ${group.routes.length} ${broken === 1 ? 'fails' : 'fail'}${!quiet ? '' : quiet === broken ? ' quietly' : `, ${quiet} quietly`}` : plural(group.routes.length, 'route')}
            </small>
          </span>
        </button>
        <button type="button" className="rk-outage-open" aria-expanded={isOpen} aria-label={`Addresses in ${group.name}`} onClick={onOpen}>
          <ChevronDown aria-hidden="true" />
        </button>
      </div>
      {isOpen ? (
        <ul className="rk-outage-addresses">
          {group.routes.map((route) => (
            <li key={route.id} title={states.get(route.id) ? explainRoute(states.get(route.id)).title : 'Works'}>
              <i data-light={lightOf(states.get(route.id))} /><b>{route.method}</b><span><bdi>{route.address}</bdi></span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rk-outage-lights" aria-hidden="true">
          {group.routes.map((route) => <i key={route.id} data-light={lightOf(states.get(route.id))} title={`${route.method} ${route.address}`} />)}
        </div>
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

export function ScreenNode({ data }) {
  const { screen, state, isAnyOff, isSelected, onSelect } = data;
  return (
    <div className="rk-outage-node is-screen" data-state={state} data-selected={isSelected}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <button type="button" className="rk-outage-main" aria-pressed={isSelected} onClick={onSelect}>
        <MiniScreen state={state} kind={screen.kind} />
        <span className="min-w-0">
          <strong>{screen.name}</strong>
          <small>{state === 'fine' && !isAnyOff ? (screen.kind === 'tool' ? 'Command-line tool' : 'Screen') : STATE_TEXT[state]}</small>
        </span>
      </button>
    </div>
  );
}
