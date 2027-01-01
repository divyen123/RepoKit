import { RotateCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CALM, changeLevers, LEVERS } from '../../core/helper/chaos.js';
import { retryStatus, verdictsOf } from '../../core/helper/requests.js';
import { chaosExample } from '../../data/chaosExample.js';
import { useLiveApp } from '../../hooks/useLiveApp.js';
import AppBar from '../frontend/AppBar.jsx';
import AppFrame from '../frontend/AppFrame.jsx';
import HelperDialog from '../frontend/HelperDialog.jsx';
import RequestRow from './RequestRow.jsx';
import ResponseEditor from './ResponseEditor.jsx';
import ScenarioBuilder, { Timeline } from './ScenarioBuilder.jsx';
import './network-chaos.css';

const TRIES = { order: 'Now type a word in a search field, letter by letter.', wait: 'Now do something in the app that loads data.', answer: 'Now do something in the app that saves or loads data.' };

/** Pulls levers on the requests of a running app, and tells what the app made of the answers. */
export default function NetworkChaosSuite({ active, focus }) {
  const [dismissed, setDismissed] = useState(null);
  const [needsUpdate, setNeedsUpdate] = useState(false);
  const [canMock, setCanMock] = useState(false);
  const [supported, setSupported] = useState(false), [run, setRun] = useState(null);
  const [address, setAddress] = useState(null), [round, setRound] = useState(0), [levers, setLevers] = useState(CALM), [requests, setRequests] = useState([]), [clock, setClock] = useState(0), [isAsking, setIsAsking] = useState(false);
  // Levers that the app has not confirmed yet. On slow internet, people are faster than the app.
  const unheard = useRef(null);
  const onMessage = useCallback((message, index, answer) => {
    if (message.type === 'here') {
      setNeedsUpdate(!message.canFailOnce);
      setCanMock(!!message.canMockJson);
      if (!message.canMockJson && unheard.current?.fixture) unheard.current = null;
      setSupported(!!message.canSequence);
      if (!message.canSequence && unheard.current?.scenario) unheard.current = null;
      setRequests(message.requests || []);
      if (unheard.current?.answer === 'once' && !message.canFailOnce) unheard.current = null;
      if (unheard.current) answer({ type: 'levers', levers: unheard.current });
      else setLevers({ ...CALM, ...message.levers });
    }
    if (message.type === 'request' && message.request) setRequests((old) => (old.some(({ id }) => id === message.request.id) ? old.map((sent) => (sent.id === message.request.id ? message.request : sent)) : [...old, message.request].slice(-60)));
    if (message.type === 'levers') { unheard.current = null; setLevers({ ...CALM, ...message.levers }); }
    if (message.type === 'cleared') setRequests([]);
  }, []);
  const app = useLiveApp({ address, onMessage }), { post } = app;
  const pull = (change) => { const next = changeLevers(levers, change); unheard.current = next; setLevers(next); post({ type: 'levers', levers: next }); };
  const restart = (next) => { unheard.current = null; setRun(null); setSupported(false); setAddress(next); setRound(round + 1); setRequests([]); setLevers(CALM); setNeedsUpdate(false); };

  const isWaiting = requests.some(({ endAt }) => endAt === undefined), newest = requests.at(-1);
  // Only while something waits, so that its bar grows.
  useEffect(() => { if (!active || !isWaiting) return undefined; const began = Date.now(), timer = setInterval(() => setClock(Date.now() - began), 200); return () => { clearInterval(timer); setClock(0); }; }, [active, isWaiting, newest?.id]);
  const { from, span, now } = useMemo(() => { const last = requests.slice(-12), start = last[0]?.sentAt ?? 0, end = Math.max(...last.map(({ sentAt, endAt }) => endAt ?? sentAt), start) + clock; return { from: start, span: Math.max(400, end - start), now: end }; }, [requests, clock]);
  const wrong = requests.flatMap(verdictsOf).filter(({ tone }) => tone === 'wrong').length, pulled = LEVERS.find(([name]) => levers[name] !== 'normal');
  const retry = !run && retryStatus(requests, levers.answer === 'once');

  return (
    <div className="rk-fe-module rk-chaos">
      <AppBar key={address || 'example'} address={address} onAddress={restart} onHelper={() => setIsAsking(true)}>
        <ScenarioBuilder pull={pull} levers={levers} ready={app.step === 'here'} supported={supported} example={!address} start={setRun} incoming={focus?.kind === 'slow' ? focus.plan : null} />
        <ResponseEditor home={address ? new URL(address).origin : 'https://harbor.example'} requests={requests} supported={canMock && app.step === 'here'}
          apply={(fixture) => { setRun(null); pull({ fixture }); }} />
        <button type="button" className="rk-dna-button" onClick={() => { unheard.current = levers.scenario || levers.fixture ? CALM : levers; setRun(null); setRound(round + 1); }}><RotateCw aria-hidden="true" /> Load again</button>
      </AppBar>
      {levers.fixture && <div className="rk-fe-notice">
        <p role="status">Mocking JSON · {levers.fixture.method} {levers.fixture.url} · Matching requests skip the server.</p>
        <button className="rk-dna-button" type="button" onClick={() => pull(CALM)}>Stop mock</button>
      </div>}
      {focus?.kind === 'outage' && dismissed !== focus && (
        <div className="rk-fe-notice">
          <p>From Outage Lab · {address ? 'Replace current settings for' : 'Open your app above or try the example. Match'} requests containing <code>{focus.only}</code> with any method.</p>
          <span>
            <button type="button" className="rk-dna-button" disabled={app.step !== 'here' || (needsUpdate && focus.change.answer === 'once')}
              onClick={() => { setRun(null); pull({ ...CALM, ...focus.change, only: focus.only }); setDismissed(focus); }}>Apply {focus.label}</button>
            <button type="button" className="rk-ws-ghost-btn" onClick={() => setDismissed(focus)}>Dismiss</button>
          </span>
        </div>
      )}
      <div className="rk-fe-body">
        <AppFrame app={app} round={round} address={address} example={chaosExample} title="Harbor House booking" active={active} onHelper={() => setIsAsking(true)} />
        <aside aria-label="Levers and requests">
          <div className="rk-levers">
            {LEVERS.map(([name, title, options]) => (
              <fieldset key={name}><legend>{title}</legend><div>
                {options.map(([value, label]) => (
                  <label key={value} data-on={levers[name] === value || undefined}>
                    <input type="radio" name={`rk-${name}`} checked={levers[name] === value} disabled={needsUpdate && value === 'once'} onChange={() => { setRun(null); pull({ [name]: value }); }} />{label}
                  </label>
                ))}
                {name === 'wait' && levers.wait === 'pin' && <button type="button" className="rk-dna-button" disabled={!isWaiting} onClick={() => post({ type: 'release' })}>Let them go</button>}
              </div></fieldset>
            ))}
            <label className="rk-levers-only"><span>Only addresses or queries with</span><input className="rk-ws-input" value={levers.only} disabled={!!levers.scenario} placeholder="/api/rooms" spellCheck={false} onChange={(event) => pull({ only: event.target.value })} /></label>
            {needsUpdate && <button type="button" className="rk-dna-button" onClick={() => setIsAsking(true)}>Update the helper to use 500 once</button>}
          </div>
          <div className="rk-asks rk-scroll" role="region" aria-label="Requests" tabIndex={-1}>
            {run && <Timeline run={run} requests={requests} active={!!levers.scenario} stop={() => pull(CALM)} dismiss={() => setRun(null)} />}
            {retry && <div className="rk-retry-result" role="status" data-tone={retry.tone}>
              <strong>{retry.title}</strong>
              <p>{retry.text}</p>
            </div>}
            <header><h3>Requests <span>{requests.length}</span></h3>{wrong > 0 && <b>{wrong} went wrong in the app</b>}{requests.length > 0 && <button type="button" className="rk-ws-ghost-btn" disabled={!!levers.scenario} onClick={() => { setRun(null); post({ type: 'clear' }); setRequests([]); }}>Clear</button>}</header>
            {!requests.length && !retry && <p className="rk-fe-hint">{pulled ? TRIES[pulled[0]] : 'Pull a lever, then use the app. You see what each request brought back, and what the app made of it.'}</p>}
            <ol>{requests.toReversed().map((sent) => <RequestRow key={`${round} ${sent.id}`} sent={sent} from={Math.min(from, sent.sentAt)} span={span} now={now} home={address ? new URL(address).origin : 'https://harbor.example'} />)}</ol>
          </div>
        </aside>
      </div>
      {isAsking && <HelperDialog onClose={() => setIsAsking(false)} />}
    </div>
  );
}
