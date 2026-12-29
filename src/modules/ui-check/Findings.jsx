import { Check } from 'lucide-react';
import { useState } from 'react';
import { shortSelector } from '../../core/page/names.js';
import { planFix } from './marks.js';

const GROUPS = [['place', 'In the wrong place'], ['room', 'Room for your data and words'], ['fit', 'On this screen'], ['screens', 'On other screens'], ['lineup', 'Almost the same']];

function Fixes({ doc, item, onChange, onFix }) {
  const [asked, setAsked] = useState(null);
  const make = (changes) => { setAsked(null); onChange(changes); };
  function choose(fix) {
    if (onFix) { onFix(item, fix); return; }
    const plan = planFix(doc, item, fix);
    if (plan.isShared) setAsked({ fix, plan }); else make(plan.all.length ? plan.all : plan.ones);
  }
  if (asked) {
    const { plan } = asked, [first] = plan.all;
    return (
      <div className="rk-fe-ask" role="group" aria-label="What should change?">
        <p>Other parts use this style too.</p>
        <button type="button" className="rk-dna-button" onClick={() => make(plan.all)}>All {plan.reached} with <code>{shortSelector(first.selector)}</code></button>
        {plan.ones.length > 0 && <button type="button" className="rk-dna-button" onClick={() => make(plan.ones)}>{plan.covered > 1 ? `Only these ${plan.covered}` : 'Only this one'}</button>}
        <button type="button" className="rk-ws-ghost-btn" onClick={() => setAsked(null)}>Cancel</button>
      </div>
    );
  }
  return item.fixes.map((fix) => <button key={fix.text} type="button" className="rk-dna-button" onClick={() => choose(fix)}>{fix.text}</button>);
}

function Item({ item, isOpen, doc, onOpen, onEdit, onChange, onFix, onIgnore }) {
  const count = item.places?.length || 1;
  return (
    <li data-open={isOpen || undefined}>
      <button type="button" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : item)}><b>{item.title}{count > 1 && <span> in {count} places</span>}</b><span>{item.detail}</span></button>
      {isOpen && (
        <div className="rk-check-fixes">
          <Fixes doc={doc} item={item} onChange={onChange} onFix={onFix} />
          <button type="button" className="rk-dna-button" onClick={() => onEdit(item.ids[0])}>Change it myself</button>
          {onIgnore && <button type="button" className="rk-ws-ghost-btn" onClick={() => onIgnore(item)}>It’s meant to be</button>}
        </div>
      )}
    </li>
  );
}

/** The list of mistakes, sorted by what they mean. `onFix` takes a fix as it is, otherwise it becomes changes of the page. */
export function Wrong({ items, openId, doc, isBusy, ...actions }) {
  if (!items.length) return <p className="rk-fe-hint">{isBusy ? 'Measuring the page…' : 'Nothing found on this screen. Try other widths with the ruler, or longer words.'}</p>;
  return GROUPS.map(([id, title]) => {
    const list = items.filter(({ group }) => group === id);
    return list.length > 0 && <section key={id} className="rk-check-group"><h3>{title} <span>{list.length}</span></h3><ul>{list.map((item) => <Item key={item.id} item={item} doc={doc} isOpen={item.id === openId} {...actions} />)}</ul></section>;
  });
}

export function Right({ items, ignored, onRestore }) {
  return (
    <>
      <ul className="rk-check-right">{items.map(({ id, text }) => <li key={id}><Check aria-hidden="true" /> {text}</li>)}</ul>
      {ignored.length > 0 && <section className="rk-check-group"><h3>Meant to be <span>{ignored.length}</span></h3><ul>{ignored.map((item) => <li key={item.id}><div><b>{item.title}</b><span>{item.detail}</span></div><button type="button" className="rk-ws-ghost-btn" onClick={() => onRestore(item)}>Put back</button></li>)}</ul></section>}
    </>
  );
}
