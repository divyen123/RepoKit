import { Check, ChevronRight } from 'lucide-react';
import Fix from '../frontend/Fix.jsx';

const RESULT = { sticky: 'it sticks', layer: 'it can be seen', anchor: 'it fits from 320 to 1600px', rule: 'the rule wins' };
const ROLES = { culprit: 'the reason', target: 'this part', rival: 'on top' };

/** The way from the page down to the part, with the one that stops it. */
function Chain({ chain, onPick }) {
  return (
    <ol className="rk-why-chain">
      {chain.map((item, i) => (
        <li key={`${item.id} ${i}`} data-role={item.role || undefined} style={{ '--deep': item.role === 'rival' ? Math.max(0, i - 2) : i }}>
          <button type="button" onClick={() => onPick(item.id)}><b>{item.name}</b>{ROLES[item.role] && <em>{ROLES[item.role]}</em>}{item.note && <code>{item.note}</code>}</button>
        </li>
      ))}
    </ol>
  );
}

/** One thing that is written in the code but does not happen, or that does. */
export default function Cause({ cause, isOpen, onOpen, onPick, onUse }) {
  const count = cause.places?.length || 1, Icon = cause.isFine ? Check : ChevronRight;
  return (
    <li className="rk-why-cause" data-open={isOpen || undefined} data-fine={cause.isFine || undefined}>
      <button type="button" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : cause)}><Icon aria-hidden="true" /><span><b>{cause.title}{count > 1 && ` in ${count} places`}</b><span>{cause.around ? `${cause.around}, which is around it` : cause.chain.find(({ id }) => id === cause.target)?.name}</span></span></button>
      {isOpen && (
        <div className="rk-why-more">
          <p>{cause.story}</p>
          <Chain chain={cause.chain} onPick={onPick} />
          {cause.preview && <strong className="rk-why-preview">{cause.preview}</strong>}
          {!cause.isFine && (cause.kind === 'geometry' && !cause.fix
            ? <p className="rk-fe-hint">Select a part above to inspect its CSS. Review the layout before changing it.</p>
            : <Fix fix={cause.fix} result={cause.result || RESULT[cause.kind]} onUse={onUse} />)}
        </div>
      )}
    </li>
  );
}
