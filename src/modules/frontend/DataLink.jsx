import { useMemo } from 'react';
import { usePage } from '../../context/PageContext.js';
import { linkable } from '../../core/page/links.js';

/** Which data stands behind a text. It says how long the text can get, so the page can be checked for that. */
export default function DataLink({ text, limit }) {
  const { fields, links, linkData } = usePage(), said = links[text.link], options = useMemo(() => Map.groupBy(linkable(fields), (field) => field.owner), [fields]);
  const isNumber = typeof said === 'number', value = isNumber ? 'number' : said ?? (limit?.isFound ? 'found' : '');
  const choose = (next) => linkData(text.link, next === 'number' ? 120 : next === 'found' ? undefined : next);
  return (
    <div className="rk-fe-data">
      <label><span>Data behind it</span>
        <select className="rk-ws-input" value={value} onChange={(event) => choose(event.target.value)}>
          <option value="">None, these words stay</option>
          {limit?.isFound && <option value="found">{limit.field.owner}.{limit.field.name}, found in the code</option>}
          <option value="number">I’ll give the longest length</option>
          {[...options].map(([owner, list]) => <optgroup key={owner} label={owner}>{list.map((field) => <option key={field.id} value={field.id}>{field.name}{field.max ? ` (${field.max})` : ''}</option>)}</optgroup>)}
        </select>
      </label>
      {isNumber && <label><span>Letters</span><input className="rk-ws-input" type="number" min="1" max="5000" value={said} onChange={(event) => { const next = Math.round(Number(event.target.value)); if (next > 0) linkData(text.link, next); }} /></label>}
      {limit && <p>{limit.max === Infinity ? `${limit.from} has no limit.` : `Can be ${limit.max.toLocaleString('en-US')} letters long.`} {text.limit === null || text.how === 'wraps' ? 'There is room for all of it.' : `${text.limit} fit here.`}</p>}
    </div>
  );
}
