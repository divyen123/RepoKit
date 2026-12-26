import { useState } from 'react';
import { judgeBudget, TARGETS, usedBy } from '../../core/assets/budget.js';
import { memoryOf } from '../../hooks/useAssets.js';

const number = (value) => (value >= 100 ? Math.round(value).toLocaleString('en') : Number(value.toFixed(value < 10 ? 1 : 0)).toString());

/** How much of a page's room all models together take, before and after. */
export default function Budget({ models, onTimes }) {
  const [target, setTarget] = useState('phone'), [own, setOwn] = useState({}), limits = { ...TARGETS.find(({ id }) => id === target).limits, ...own };
  const sum = (isAfter) => usedBy(models.map(({ counts, pictures, size, result, times }) => ({ ...counts, times, memory: memoryOf(isAfter && result ? result.pictures : pictures), bytes: isAfter && result ? result.size : size })));
  const before = judgeBudget(sum(false), limits), after = judgeBudget(sum(true), limits);
  return (
    <section className="rk-budget">
      <header><h3>Budget of the page</h3><div className="rk-dna-segment" role="group" aria-label="Device">{TARGETS.map(({ id, label }) => <button key={id} type="button" aria-pressed={id === target} onClick={() => { setTarget(id); setOwn({}); }}>{label}</button>)}</div></header>
      {models.map(({ id, name, times }) => <label key={id} className="rk-budget-times"><span>{name} is on the page</span><input className="rk-ws-input" type="number" min="1" max="999" value={times} onChange={(event) => onTimes(id, Math.min(999, Math.max(1, Math.round(Number(event.target.value)) || 1)))} /> times</label>)}
      <ul>{after.map(({ id, label, unit, used, limit, share, isOver }, i) => (
        <li key={id} data-over={isOver || undefined}>
          <span>{label}</span><b>{number(used)}{unit}{number(before[i].used) !== number(used) && <s>{number(before[i].used)}</s>}</b>
          <i><u style={{ width: `${Math.min(100, before[i].share * 100)}%` }} /><em style={{ width: `${Math.min(100, share * 100)}%` }} /></i>
          <label>of <input className="rk-ws-input" type="number" min="0" aria-label={`Most ${label.toLowerCase()}`} value={limit} onChange={(event) => setOwn({ ...own, [id]: Math.max(0, Number(event.target.value) || 0) })} /></label>
        </li>
      ))}</ul>
      <p className="rk-fe-hint">These limits are rules of thumb to start from. Change them to what your page needs.</p>
    </section>
  );
}
