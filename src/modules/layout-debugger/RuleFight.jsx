import { useState } from 'react';
import Fix from '../frontend/Fix.jsx';

const nameOfSheet = (sheet) => sheet.split('/').pop() || 'a style on the page';

/** Which rule decides a value, and why each of the others lost. */
export default function RuleFight({ properties, fightFor, onUse }) {
  const [shown, setShown] = useState(null), [wanted, setWanted] = useState(null), [isAll, setIsAll] = useState(false);
  const many = properties.filter(({ sets }) => sets > 1), list = isAll || !many.length ? properties : many;
  if (!properties.length) return <p className="rk-fe-hint">No style rule sets anything on this part.</p>;
  return (
    <section className="rk-why-fight">
      <h3>Which rule wins?</h3>
      <div className="rk-why-props">
        {list.slice(0, 60).map(({ prop, sets }) => <button key={prop} type="button" className="rk-dna-button" aria-pressed={shown?.prop === prop} onClick={() => { setShown({ prop, list: fightFor(prop) }); setWanted(null); }}>{prop}{sets > 1 && <span>{sets}</span>}</button>)}
        {many.length > 0 && properties.length > many.length && <button type="button" className="rk-ws-ghost-btn" onClick={() => setIsAll(!isAll)}>{isAll ? 'Only those with a fight' : `All ${properties.length}`}</button>}
      </div>
      {shown && (shown.list.length ? (
        <ol className="rk-why-rules">
          {shown.list.map((item, i) => (
            <li key={i} data-wins={item.isWinner || undefined}>
              <p><code>{item.own || 'style on the tag'}</code><b>{item.value}{item.important && ' !important'}</b></p>
              <small>{item.isWinner ? 'Wins. ' : `${item.reason.text} `}{item.type === 'rule' && `${nameOfSheet(item.sheet)}${item.layer ? `, layer ${item.layer}` : ''}${item.at ? `, ${item.at}` : ''}`}</small>
              {!item.isWinner && (wanted === i ? <Fix fix={item.fix} result="the rule wins" onUse={onUse} /> : <button type="button" className="rk-fe-link" onClick={() => setWanted(i)}>Let this one win</button>)}
            </li>
          ))}
        </ol>
      ) : <p className="rk-fe-hint">This value comes from what is around the part, or from the browser.</p>)}
    </section>
  );
}
