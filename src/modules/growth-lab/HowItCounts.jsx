import { ArrowLeft } from 'lucide-react';
import { GUESS, SMALL, STEPS } from '../../core/growth/estimate.js';
import { fullNumber, plural } from '../../core/growth/words.js';
import { Place } from './Words.jsx';

const SHARES = [0.001, 0.01, 0.1];

/** What the estimate rests on, with the parts that only the owner of the project can know as settings. */
export default function HowItCounts({ model, options, backText, onBack, onChange, onOpenFile }) {
  const tables = model.tables.filter((table) => table.used).sort((a, b) => a.name.localeCompare(b.name)), unseen = tables.filter((table) => !table.known);
  const toggle = (id) => onChange({ ...options, small: options.small.includes(id) ? options.small.filter((other) => other !== id) : [...options.small, id] });
  return (
    <>
      <button type="button" className="rk-ws-ghost-btn rk-growth-back" onClick={onBack}><ArrowLeft aria-hidden="true" /> {backText}</button>
      <div>
        <h2>How it counts</h2>
        <p>Growth Lab reads your code, not your database. For each query it works out which rows the database has to look at: through an index if one fits, otherwise the whole table. It counts rows and not seconds, because the time also depends on your server.</p>
      </div>
      <fieldset>
        <legend>A filter that can match many rows finds</legend>
        <div className="rk-dna-segment">{SHARES.map((share) => <button key={share} type="button" aria-pressed={options.share === share} onClick={() => onChange({ ...options, share })}>{share * 100}%</button>)}</div>
        <p>of its table, for example all orders of one customer.</p>
      </fieldset>
      {tables.length > 0 && (
        <fieldset>
          <legend>Tables that stay small</legend>
          <p>Pick tables that never grow, such as countries or plans. They stay at {SMALL} rows.</p>
          <div className="rk-chips">{tables.map((table) => <button key={table.id} type="button" className="rk-dna-button" aria-pressed={options.small.includes(table.id)} onClick={() => toggle(table.id)}>{table.name}</button>)}</div>
        </fieldset>
      )}
      {unseen.length > 0 && (
        <fieldset>
          <legend>{unseen.length === 1 ? 'A table that the code does not describe' : `${unseen.length} tables that the code does not describe`}</legend>
          <p>No definition was found for {unseen.slice(0, 6).map((table) => table.name).join(', ')}{unseen.length > 6 ? ` and ${unseen.length - 6} more` : ''}, so their indexes cannot be seen.</p>
          <div className="rk-dna-segment">{[['exist', 'Assume indexes'], ['missing', 'Assume none']].map(([id, label]) => <button key={id} type="button" aria-pressed={options.unseen === id} onClick={() => onChange({ ...options, unseen: id })}>{label}</button>)}</div>
        </fieldset>
      )}
      <div>
        <h3>When a route is heavy</h3>
        <table>
          <thead><tr><th scope="col">One request</th><th scope="col">Getting heavy</th><th scope="col">Heavy</th></tr></thead>
          <tbody>{[['read', 'Rows read'], ['returned', 'Rows sent back'], ['queries', 'Queries']].map(([key, label]) => <tr key={key}><th scope="row">{label}</th>{STEPS[key].map((limit) => <td key={limit}>over {fullNumber(limit)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <div>
        <h3>What the code leaves open</h3>
        <ul>
          <li>Visitors who may choose the page size ask for {GUESS.limit} rows, and for page {GUESS.page}.</li>
          <li>A list that a visitor sends holds {GUESS.list} items.</li>
          <li>However many users there are, {GUESS.admins} of them are admins.</li>
          <li>Dates cover two years, so a count per day has 730 rows.</li>
          <li>A loop that tries again until something works runs once.</li>
          <li>Where the code picks one of several queries, the heaviest one counts.</li>
        </ul>
      </div>
      {model.unread.length > 0 && (
        <div>
          <h3>{plural(model.unread.length, 'query', 'queries')} could not be read</h3>
          <p>The SQL is put together in a way that only shows when it runs, so {model.unread.length === 1 ? 'it is' : 'they are'} not counted.</p>
          <ul className="rk-places">{model.unread.map(({ path, line }) => <li key={`${path}:${line}`}><Place path={path} line={line} onOpenFile={onOpenFile} /></li>)}</ul>
        </div>
      )}
    </>
  );
}
