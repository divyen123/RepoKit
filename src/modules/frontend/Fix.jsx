import { useMemo } from 'react';
import { usePage } from '../../context/PageContext.js';
import { buildPatch } from '../../core/page/patch.js';
import Diff from './Diff.jsx';

/** A fix as before and after. It was tried on a hidden copy of the page, so `result` says what it does there. */
export default function Fix({ fix, result, onUse }) {
  const { files } = usePage(), changes = fix?.changes, patch = useMemo(() => (changes ? buildPatch(files, changes) : null), [files, changes]);
  if (!fix) return <p className="rk-fe-hint">No small fix worked on a copy of the page. Something else around it has to change.</p>;
  return (
    <div className="rk-fe-fix">
      <h4>Fix</h4>
      {patch.files.map(({ path, before, after }) => <div key={path}><small>{path}</small><Diff path={path} before={before} after={after} around={1} /></div>)}
      {!patch.files.length && <pre className="rk-fe-diff">{changes.map((change, i) => <span key={i}><code data-type="remove">{change.kind === 'class' ? change.drop.join(' ') || change.was : `${change.prop}: ${change.was}`}</code><code data-type="add">{change.kind === 'class' ? change.add.join(' ') || 'taken out' : `${change.prop}: ${change.value}${change.important ? ' !important' : ''}`}</code></span>)}</pre>}
      <p>On a copy, {result}. {fix.moved ? `${fix.moved} other part${fix.moved === 1 ? '' : 's'} of the page move${fix.moved === 1 ? 's' : ''}.` : 'Nothing else moves.'}</p>
      <button type="button" className="rk-cta rk-ws-btn" onClick={() => onUse(changes)}>Use this fix</button>
    </div>
  );
}
