import { GitBranch } from 'lucide-react';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { outagePreset } from '../../core/outage/chaos.js';
import { needsOf } from '../../core/outage/switchOff.js';
import { explainEnd, explainRoute, explainWay, listNames, nameOfPart, namesOf, STATE_TEXT } from '../../core/outage/words.js';
import CodeLines from './CodeLines.jsx';
import { Breaker, MiniScreen } from './OutageNodes.jsx';

const ENDING = { hides: 'The user gets no message, so the screen looks empty, old or as if it worked.', unsure: 'This could not be read from the code, so check it by hand.', shows: 'The user finds out that something is wrong.', fine: 'Everything this screen needs is on.' };

function Place({ path, line, onOpenFile }) {
  const text = <>{path}<b>:{line}</b></>;
  return onOpenFile
    ? <button type="button" className="rk-outage-place" title="Show this file in Repository DNA" onClick={() => onOpenFile(path)}>{text}</button>
    : <span className="rk-outage-place">{text}</span>;
}

/** Requests that end at the same place are one problem, with one fix. */
function groupCases(cases) {
  const places = new Map();
  for (const found of cases) for (const end of found.ends) {
    const key = `${end.path}:${end.line}${end.why}`;
    if (!places.has(key)) places.set(key, { end, from: new Map() });
    places.get(key).from.set(found.id, found);
  }
  return [...places.values()].map(({ end, from }) => ({ end, from: [...from.values()] }));
}

function TestFailure({ route, state }) {
  const openSuite = useOpenSuite();
  const preset = outagePreset(route, state.routes.get(route?.id)?.how);
  return preset && <button type="button" className="rk-dna-button" title={preset.only}
    onClick={() => openSuite('network-chaos', { kind: 'outage', ...preset })}>Test in Network Chaos</button>;
}

export function ScreenDetails({ map, screen, state, files, onOpenFile }) {
  const { state: verdict, cases } = state.screens.get(screen.id);
  const needs = needsOf(map, screen.id);
  return (
    <>
      <div className="rk-outage-title">
        <MiniScreen state={verdict} kind={screen.kind} />
        <div className="min-w-0"><h2>{screen.name}</h2><p data-state={verdict}>{STATE_TEXT[verdict]}</p></div>
      </div>
      <p className="rk-outage-text">{ENDING[verdict]}{needs.length > 0 && ` It needs ${listNames(namesOf(needs))}.`}</p>
      {onOpenFile && <button type="button" className="rk-dna-button" onClick={() => onOpenFile(screen.id)}><GitBranch className="h-3.5 w-3.5" aria-hidden="true" /> Show in Repository DNA</button>}
      {groupCases(cases).map(({ end, from }) => {
        const { title, text, fix } = explainEnd(end);
        return (
          <article key={`${end.path}:${end.line}${end.why}`} className="rk-outage-case" data-state={end.verdict}>
            <h3>{title}</h3>
            <p>{text}</p>
            <Place path={end.path} line={end.line} onOpenFile={onOpenFile} />
            <CodeLines content={files[end.path]?.content} line={end.line} to={end.to} />
            {end.verdict === 'hides' && fix && <p className="rk-outage-fix"><strong>Fix:</strong> {fix}</p>}
            {from.length === 1 && <TestFailure route={map.routes.find((route) => route.id === from[0].route)} state={state} />}
            <details>
              <summary>{from.length === 1 ? 'How the failure gets here' : `${from.length} requests end here`}</summary>
              {from.map((found) => (
                <ol key={found.id} className="rk-outage-steps">
                  {from.length > 1 && <li><TestFailure route={map.routes.find((route) => route.id === found.route)} state={state} /></li>}
                  {explainWay(map, state, found).map(({ code, text, path, line }) => (
                    <li key={text}>{code && <code>{code}</code>} {text} {path && <Place path={path} line={line} onOpenFile={onOpenFile} />}</li>
                  ))}
                </ol>
              ))}
            </details>
          </article>
        );
      })}
    </>
  );
}

export function RoutesDetails({ group, state, files, onOpenFile }) {
  return (
    <>
      <div className="rk-outage-title"><div className="min-w-0"><h2>{group.name}</h2><p>{group.path || 'The code of this server is not in the project.'}</p></div></div>
      {onOpenFile && group.path && <button type="button" className="rk-dna-button" onClick={() => onOpenFile(group.path)}><GitBranch className="h-3.5 w-3.5" aria-hidden="true" /> Show in Repository DNA</button>}
      {group.routes.map((route) => {
        const answer = state.routes.get(route.id), { title, text } = answer ? explainRoute(answer) : { title: 'Works', text: '' };
        const isBad = answer && !/^(?:works|reply|down)$/.test(answer.how);
        return (
          <details key={route.id} className="rk-outage-route" data-state={isBad ? 'hides' : answer && answer.how !== 'works' ? 'broken' : 'fine'}>
            <summary><code>{route.method} {route.address}</code><small>{title}</small></summary>
            {text && <p>{text}</p>}
            <TestFailure route={route} state={state} />
            {route.path && <Place path={answer?.path || route.path} line={answer?.line || route.line} onOpenFile={onOpenFile} />}
            {route.path && <CodeLines content={files[answer?.path || route.path]?.content} line={answer?.line || route.line} to={answer?.to || route.line} />}
          </details>
        );
      })}
    </>
  );
}

export function PartDetails({ part, isOff, preview, files, onToggle, onOpenFile }) {
  return (
    <>
      <div className="rk-outage-title">
        <div className="min-w-0"><h2>{nameOfPart(part)}</h2><p>{isOff ? 'Switched off' : preview.text}</p></div>
        <Breaker part={part} isOff={isOff} onToggle={() => onToggle(part.id)} />
      </div>
      {part.kind === 'server' && <p className="rk-outage-text">Off means that no route answers at all, as when the server has crashed or the connection is lost.</p>}
      {part.path && (
        <section>
          <h3>Connected here</h3>
          <Place path={part.path} line={part.line} onOpenFile={onOpenFile} />
          <CodeLines content={files[part.path]?.content} line={part.line} />
        </section>
      )}
      {part.loose.length > 0 && (
        <section>
          <h3>Calls that lead to no route or screen</h3>
          <p className="rk-outage-text">They run in the background, or the way to them could not be followed.</p>
          <ul className="rk-outage-loose">{part.loose.slice(0, 30).map(({ path, line }) => <li key={`${path}:${line}`}><Place path={path} line={line} onOpenFile={onOpenFile} /></li>)}</ul>
        </section>
      )}
    </>
  );
}
