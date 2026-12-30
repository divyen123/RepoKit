import { ChevronDown, ListRestart } from 'lucide-react';
import { useMemo } from 'react';
import { recoveryOptions } from '../../core/outage/switchOff.js';
import { listNames, nameOfPart, namesOf, plural } from '../../core/outage/words.js';

function recommendation(options) {
  const [best, second] = options;
  const count = best.restored.length;
  if (!count) return 'No single switch can fully restore a screen yet.';
  if (count === second.restored.length && best.affected.length === second.affected.length) {
    const tied = options.filter((item) => item.restored.length === count && item.affected.length === best.affected.length);
    return `${tied.length} switches could each restore ${plural(count, 'screen')}.`;
  }
  return `Turn on ${namesOf([best.part])[0]} first to restore ${plural(count, 'screen')}.`;
}

export default function Recovery({ map, off, state, onRestore }) {
  const options = useMemo(() => recoveryOptions(map, off, state), [map, off, state]);
  if (!options.length) return null;
  return (
    <details className="rk-recovery">
      <summary>
        <ListRestart size={16} aria-hidden="true" />
        <span><strong>Recovery priority</strong> · {recommendation(options)}</span>
        <span className="hidden text-right sm:inline">Compare switches</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <ol aria-label="Recovery options">
        {options.map(({ part, restored, affected }) => (
          <li key={part.id}>
            <div>
              <strong>{nameOfPart(part)} · {plural(restored.length, 'screen')} restored</strong>
              {restored.length > 0 && <p>Back to normal · {listNames(restored.map((screen) => screen.name))}</p>}
              {affected.length > 0 && <p>Still affected · {listNames(affected.map((screen) => screen.name))}</p>}
            </div>
            <button type="button" className="rk-dna-button" aria-label={`Turn on ${nameOfPart(part)}`} onClick={() => onRestore(part.id)}>Turn on</button>
          </li>
        ))}
      </ol>
    </details>
  );
}
