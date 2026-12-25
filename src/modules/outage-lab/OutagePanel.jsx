import { ArrowLeft, ChevronRight } from 'lucide-react';
import { explainEnd, findProblems, listNames, nameOfPart, plural } from '../../core/outage/words.js';
import { PartDetails, RoutesDetails, ScreenDetails } from './OutageDetails.jsx';
import { Breaker, MiniScreen } from './OutageNodes.jsx';

const GROUPS = [['hides', 'Hide the failure'], ['unsure', 'Not sure'], ['shows', 'Tell the user'], ['fine', 'Not affected']];
const LIGHTS = [['on', 'The route works'], ['out', 'It fails and sends an error'], ['bad', 'It fails quietly, so the browser cannot know']];
const WINDOWS = [['shows', 'The user gets a message'], ['hides', 'The user sees nothing, or old data'], ['unsure', 'The code could not be followed']];

function Problems({ title, problems, onSelect }) {
  return (
    <section>
      <h2>{title} <span>{problems.length}</span></h2>
      <ul className="rk-outage-rows">
        {problems.map(({ key, end, screens }) => (
          <li key={key}>
            <button type="button" className="rk-outage-row is-problem" data-id={[...screens.keys()][0]} onClick={() => onSelect([...screens.keys()][0])}>
              <span className="min-w-0"><strong>{explainEnd(end).title}</strong><small>{listNames([...screens.values()])}</small><small className="rk-outage-place">{end.path}<b>:{end.line}</b></small></span>
              <ChevronRight className="rk-outage-chevron" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Beside the map: what to fix, and how to read the map. */
function Overview({ map, state, off, onSelect }) {
  const problems = findProblems(map, state), unsure = findProblems(map, state, 'unsure');
  return (
    <>
      {!off.length && <section><h2>Switch something off</h2><p className="rk-outage-text">Every line on this map is a connection in the code. Use a switch on the left, then follow the lines to see what your users would see.</p></section>}
      {off.length > 0 && !problems.length && !unsure.length && <section><h2>Nothing to fix here</h2><p className="rk-outage-text">{state.counts.shows ? 'The user is told on every screen that is affected.' : 'No screen depends on it.'}</p></section>}
      {problems.length > 0 && <Problems title="What to fix" problems={problems} onSelect={onSelect} />}
      {unsure.length > 0 && <Problems title="Check by hand" problems={unsure} onSelect={onSelect} />}
      <section>
        <h2>How to read the map</h2>
        <ul className="rk-outage-legend">
          {LIGHTS.map(([light, text]) => <li key={light}><span><i data-light={light} /></span>{text}</li>)}
          {WINDOWS.map(([id, text]) => <li key={id}><span><MiniScreen state={id} /></span>{text}</li>)}
        </ul>
      </section>
    </>
  );
}

/** The parts of the app with their switches. */
function Parts({ map, off, previews, onToggle, onSelect }) {
  const linked = map.parts.filter((part) => part.isLinked), rest = map.parts.filter((part) => !part.isLinked);
  return (
    <section aria-labelledby="rk-outage-parts">
      <h2 id="rk-outage-parts">What the app needs</h2>
      <ul className="rk-outage-rows">
        {linked.map((part) => {
          const isOff = off.includes(part.id), preview = previews.get(part.id);
          return (
            <li key={part.id} data-state={isOff ? 'off' : 'on'}>
              <button type="button" className="rk-outage-row" data-id={part.id} onClick={() => onSelect(part.id)}>
                <span className="min-w-0">
                  <strong>{part.name}{part.detail && <> <em>{part.detail}</em></>}</strong>
                  <small data-tone={!isOff && preview.isBad ? 'bad' : undefined}>{isOff ? 'Switched off' : preview.text}</small>
                </span>
              </button>
              <Breaker part={part} isOff={isOff} onToggle={() => onToggle(part.id)} />
            </li>
          );
        })}
      </ul>
      {rest.length > 0 && (
        <p className="rk-outage-note">
          Also found, but not linked to a route or screen: {rest.map((part) => `${nameOfPart(part)}, ${plural(part.loose.length, 'call')}`).join('; ')}.
        </p>
      )}
    </section>
  );
}

function Screens({ map, state, onSelect }) {
  return (
    <section aria-labelledby="rk-outage-screens">
      <h2 id="rk-outage-screens">What the user sees</h2>
      {GROUPS.map(([id, title]) => {
        const screens = map.screens.filter((screen) => state.screens.get(screen.id).state === id);
        return screens.length > 0 && (
          <div key={id}>
            <h3 data-state={id}>{title} <span>{screens.length}</span></h3>
            <ul className="rk-outage-rows">
              {screens.map((screen) => (
                <li key={screen.id}>
                  <button type="button" className="rk-outage-row" data-id={screen.id} onClick={() => onSelect(screen.id)}>
                    <MiniScreen state={id} kind={screen.kind} />
                    <span className="min-w-0"><strong>{screen.name}</strong><small>{screen.id}</small></span>
                    <ChevronRight className="rk-outage-chevron" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/** The side panel of the map. On its own it is the list view, which has everything on the map as text. */
export default function OutagePanel({ map, groups, state, off, selected, previews, files, isList, onToggle, onSelect, onOpenFile }) {
  const part = map.parts.find(({ id }) => id === selected), screen = map.screens.find(({ id }) => id === selected), group = groups.find(({ id }) => id === selected);
  const shared = { files, onOpenFile };
  if (!part && !screen && !group) {
    return (
      <div className="rk-outage-panel">
        {isList ? <Parts map={map} off={off} previews={previews} onToggle={onToggle} onSelect={onSelect} /> : <Overview map={map} state={state} off={off} onSelect={onSelect} />}
        {isList && map.screens.length > 0 && <Screens map={map} state={state} onSelect={onSelect} />}
      </div>
    );
  }
  return (
    <div className="rk-outage-panel" key={selected}>
      <button type="button" className="rk-ws-ghost-btn rk-outage-back" onClick={() => onSelect(null)}><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> {isList ? 'All parts and screens' : 'Back'}</button>
      {screen && <ScreenDetails map={map} screen={screen} state={state} {...shared} />}
      {group && <RoutesDetails group={group} state={state} {...shared} />}
      {part && <PartDetails part={part} isOff={off.includes(part.id)} preview={previews.get(part.id)} onToggle={onToggle} {...shared} />}
    </div>
  );
}
