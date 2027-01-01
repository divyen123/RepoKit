import { useState } from 'react';

export default function Accessibility({ review, selected, select, edit }) {
  const [list, setList] = useState('order');
  if (!review) return <p className="rk-fe-hint">Checking this page…</p>;
  const { issues, order, limited } = review;
  const stops = list === 'order', rows = stops ? order : issues;
  const index = rows.findIndex((item) => item.id === selected);
  return <section className="rk-check-access" aria-label="Accessibility inspector">
    <h3>Accessibility inspector</h3>
    <p>Predicted Tab order at {review.width}px. Check focus changes caused by scripts in the running app. Contrast ratios are estimates.</p>
    {limited && <p role="status">Partial review. Checks cover up to 500 controls and the first 2,000 elements for text contrast.</p>}
    <div className="rk-dna-segment">
      <button type="button" aria-pressed={stops} onClick={() => setList('order')}>Tab order ({order.length})</button>
      <button type="button" aria-pressed={!stops} onClick={() => setList('issues')}>Issues ({issues.length})</button>
    </div>
    {stops && order.length > 0 && <div className="rk-fe-tools">
      <button type="button" className="rk-dna-button" disabled={index < 1} onClick={() => select(order[index - 1].id)}>Previous stop</button>
      <button type="button" className="rk-dna-button" disabled={index + 1 >= order.length} onClick={() => select(order[index + 1].id)}>Next stop</button>
    </div>}
    {index >= 0 && <div className="rk-fe-tools">
      <b role="status">{stops ? `Stop ${index + 1} · ${rows[index].name || rows[index].kind}` : rows[index].detail}</b>
      <button type="button" className="rk-dna-button" onClick={() => edit(selected)}>Inspect styles</button>
    </div>}
    {!rows.length && <p>{stops ? 'No keyboard stops found.' : 'No issues detected by these checks.'}</p>}
    <ol>{rows.map((row, i) => <li key={i}>
      <button type="button" aria-pressed={selected === row.id} onClick={() => select(row.id)}>
        <b>{stops ? `${i + 1}. ${row.name || 'Unnamed ' + row.kind}` : row.title}</b>
        <span>{stops ? row.kind : row.detail}</span>
      </button>
    </li>)}</ol>
  </section>;
}
