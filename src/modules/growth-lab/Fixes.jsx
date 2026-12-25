import { Check, Copy } from 'lucide-react';
import { memo, useState } from 'react';
import { copyToClipboard } from '../../core/download.js';
import { fixEffect, plural } from '../../core/growth/words.js';
import { Place, RouteName } from './Words.jsx';

/** Code with a button that copies it. */
function Code({ text }) {
  const [isCopied, setIsCopied] = useState(false);
  async function copy() {
    if (!await copyToClipboard(text)) return;
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 1600);
  }
  return (
    <div className="rk-fix-code">
      <pre tabIndex={0} aria-label="Code to add">{text}</pre>
      <button type="button" className="rk-ws-icon-btn" aria-label={isCopied ? 'Copied' : 'Copy the code'} title={isCopied ? 'Copied' : 'Copy the code'} onClick={copy}>
        {isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </button>
    </div>
  );
}

function Fix({ fix, routes, routeId, isOn, onToggle, onOpenFile }) {
  const effect = fixEffect(fix, routeId), route = routes.get((effect || fix.routes[0]).id), others = fix.routes.length - 1;
  return (
    <li className="rk-fix" data-on={isOn || undefined}>
      <label>
        <span>{fix.title}</span>
        <input type="checkbox" role="switch" className="rk-growth-switch" checked={isOn} onChange={() => onToggle(fix)} />
      </label>
      <p>
        {effect ? <><b>{effect.from}</b> to <b>{effect.to}</b> {effect.unit}</> : 'Without it, the whole table is read'}
        {!routeId && <> in <span className="rk-lane-name"><RouteName route={route} /></span></>}.{others > 0 && ` Also helps ${plural(others, 'more route')}.`}
      </p>
      <details>
        <summary>Show the code</summary>
        <Code text={fix.code} />
        <p>{[fix.where, ...fix.notes].join(' ')}</p>
        {fix.path && <Place path={fix.path} line={fix.line} onOpenFile={onOpenFile} />}
      </details>
    </li>
  );
}

/** Changes that help, each with a switch that tries it out on the curves. */
export default memo(function Fixes({ fixes, routes, routeId, switched, onToggle, onOpenFile }) {
  return <ul className="rk-fixes">{fixes.map((fix) => <Fix key={fix.id} fix={fix} routes={routes} routeId={routeId} isOn={switched.includes(fix.id)} onToggle={onToggle} onOpenFile={onOpenFile} />)}</ul>;
});
