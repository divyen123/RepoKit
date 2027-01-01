import { useEffect, useRef } from 'react';
import { downloadTextFile } from '../../core/download.js';
import { summarizeTrials } from '../../core/promptReliability.js';
import { dollars } from '../../core/sampleCost.js';

const percent = (value) => value === null ? '—' : value + '%';
const delta = (value) => (value > 0 ? '+' : '') + value + ' pp';

export default function TrialResults({ result, versions, item, modelId, evaluator, live, repeats }) {
  const section = useRef(null);
  useEffect(() => { section.current.scrollIntoView({ block: 'nearest' }); }, [result]);
  const stats = summarizeTrials(result.rows, versions.map(({ id }) => id), evaluator, item.expected);
  const [current, baseline] = stats;
  const complete = stats.every(({ total }) => total === repeats);
  const costMicros = stats.reduce((sum, row) => sum + row.costMicros, 0);
  const report = { modelId, caseId: item.id, evaluator: evaluator.type, source: live ? 'live' : 'local', complete, repeats, costMicros, stats };
  return <section ref={section} aria-label="Reliability results" className="rk-trial-results">
    <header>
      <h3>{complete ? 'Reliability results' : 'Partial results'}</h3>
      {live && <p>Estimated total for {result.rows.length} responses · {dollars(costMicros)}</p>}
      <button type="button" className="rk-dna-button" onClick={() => downloadTextFile('prompt-reliability.json', JSON.stringify(report, null, 2), 'application/json')}>Export metrics</button>
    </header>
    {complete && baseline && <p>{current.id} vs {baseline.id} · Pass rate {delta(current.passRate - baseline.passRate)} · Agreement {delta(current.agreement - baseline.agreement)} (percentage points)</p>}
    <div className="rk-trial-columns">
      {stats.map(({ id, total, passed, passRate, distinct, agreement, outcomes, latencyMs, costMicros }) =>
        <article key={id} aria-label={'Results for ' + id}>
          <h3>{id} · {passed}/{total} passed</h3>
          <p><b>{percent(passRate)}</b> pass rate · <b>{percent(agreement)}</b> agreement</p>
          <p>{distinct} distinct {distinct === 1 ? 'answer' : 'answers'}{latencyMs !== null && ' · ' + latencyMs + ' ms average'}{live && total > 0 && ' · ~' + dollars(costMicros)}</p>
          {result.rows.filter((row) => row.id === id).map(({ text }, i) => <details key={i}>
            <summary data-result={outcomes[i]}>Trial {i + 1} · {outcomes[i] ? 'Pass' : 'Fail'}</summary>
            <pre>{text || 'Empty response'}</pre>
          </details>)}
        </article>)}
    </div>
    <p>Agreement is the share of all trials with the most common nonempty answer, ignoring outer whitespace. It takes at least two trials. Empty answers fail. Exports omit prompt text, inputs and answers.</p>
  </section>;
}
