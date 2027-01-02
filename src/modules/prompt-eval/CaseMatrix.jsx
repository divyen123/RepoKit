import { useState } from 'react';
import GlideSelect from '../../components/GlideSelect.jsx';
import { caseProblem, compareAnswers, MAX_CASES, recordAnswer } from '../../core/promptCases.js';
import { SAMPLE_PROMPT_WORKSPACE } from '../../core/promptEval.js';
import './case-matrix.css';
import FieldEvaluation from './FieldEvaluation.jsx';

function Answer({ row, title }) {
  return (
    <div>
      <b>{title}</b>
      <strong data-result={row.tested ? String(row.pass) : undefined}>{!row.tested ? 'Untested' : row.pass ? 'Pass' : 'Fail'}</strong>
      <p>{row.reason}</p>
      {row.source && <>
        <pre>{row.actual || 'Empty response'}</pre>
        <p>{row.source} · {row.totalTokens} tokens · {row.latencyMs !== null && `${row.latencyMs} ms · `}{`$${row.costUsd.toFixed(6)}`}</p>
      </>}
    </div>
  );
}

export default function CaseMatrix({ cases, onChange, names, version, versions, baseline, setBaseline, evaluator, current, previous, busy }) {
  const [editing, setEditing] = useState(null);
  const examples = SAMPLE_PROMPT_WORKSPACE.cases;
  const modelId = current.modelId;
  function add() {
    const id = `case-${Math.max(0, ...cases.map((item) => Number(item.id.split('-')[1]) || 0)) + 1}`;
    onChange([...cases, { id, input: {}, expected: '' }]);
    setEditing(id);
  }
  const replace = (item, next) => onChange(cases.map((old) => old === item ? next : old));
  const expectedUsed = ['exact', 'contains'].includes(evaluator.type) || (evaluator.type === 'regex' && !evaluator.pattern);

  return (
    <section className="rk-cases" aria-label="Test cases">
      <header>
        <h2>Test-Case Matrix · {modelId}</h2>
        <FieldEvaluation version={version} baseline={baseline} cases={cases} />
        <span>{cases.length} / {MAX_CASES} cases</span>
        <button className="rk-dna-button" type="button" disabled={busy || cases.length >= MAX_CASES} onClick={add}>Add case</button>
        {cases.some((item) => examples.includes(item)) && <button className="rk-dna-button" type="button" disabled={busy}
          onClick={() => onChange(cases.filter((item) => !examples.includes(item)))}>Remove examples</button>}
      </header>
      <p>Each live run sends the inputs and expectations for every case to your project. Pasted answers stay in this tab. Pass rates use tested cases only.</p>
      <header>
        Compare {version.id} with
        <GlideSelect ariaLabel="Compare with version" value={baseline.id} onChange={setBaseline} menuWidth={230}
          options={versions.filter(({ id }) => id !== version.id).map(({ id, label }) => ({ value: id, label }))} />
        {current.total > current.tested && <span>{current.total - current.tested} untested on {version.id}</span>}
      </header>
      {!cases.length && <p>Add a test case to evaluate this prompt.</p>}
      {cases.map((item, i) => {
        const row = current.rows[i], other = previous.rows[i], change = compareAnswers(other, row);
        const issue = caseProblem(item, names, evaluator);
        const expanded = editing === item.id;
        return (
          <article key={item.id} aria-label={`Test case ${i + 1}`}>
            <div className="rk-case-head">
              <b>Case {i + 1}</b>
              {change && <span data-result={change.outcome === 'Improved' ? 'true' : change.outcome === 'Regressed' ? 'false' : undefined}>
                {change.outcome}{change.costDelta !== 0 && ` · $${Math.abs(change.costDelta).toFixed(6)} ${change.costDelta > 0 ? 'more' : 'less'} on ${version.id}`}
              </span>}
              <button type="button" className="rk-dna-button" aria-expanded={expanded} onClick={() => setEditing(expanded ? null : item.id)}>{expanded ? 'Done' : 'Edit case'}</button>
              <button type="button" className="rk-dna-button" disabled={busy} onClick={() => onChange(cases.filter((old) => old !== item))}>Remove case</button>
            </div>
            {issue && <p role="alert">{issue}</p>}
            {expanded && (
              <fieldset disabled={busy}>
                {names.map((name) => (
                  <label key={name}>Variable · {name}
                    <textarea aria-label={`Variable ${name}`} rows={2} autoComplete="off" value={Object.hasOwn(item.input, name) ? item.input[name] : ''}
                      onChange={(e) => replace(item, { ...item, input: { ...item.input, [name]: e.target.value }, outputs: {} })} />
                  </label>
                ))}
                {!names.length && <p>Add {'{{variable}}'} to a prompt to use different inputs.</p>}
                <label>Expected answer{!expectedUsed && ' (reference for field evaluation)'}
                  <textarea rows={2} aria-label="Expected answer" autoComplete="off" value={item.expected} onChange={(e) => replace(item, { ...item, expected: e.target.value })} />
                </label>
                <label>Recorded answer · {version.id} · {modelId}
                  <textarea rows={3} aria-label="Recorded answer" autoComplete="off" placeholder="Paste a response to test locally" value={row.actual}
                    onChange={(e) => replace(item, recordAnswer(item, version, modelId, e.target.value && { text: e.target.value, source: 'Pasted' }))} />
                </label>
                <p>Editing an input clears the answers for this case. Changes apply immediately.</p>
              </fieldset>
            )}
            <div className="rk-case-columns">
              <div>
                {Object.entries(item.input).map(([name, value]) => <div key={name}><b>{name}</b><pre>{value}</pre></div>)}
                <b>Expected{!expectedUsed && ' (reference only)'}</b><pre>{item.expected || '—'}</pre>
              </div>
              <Answer row={other} title={baseline.id} />
              <Answer row={row} title={version.id} />
            </div>
          </article>
        );
      })}
    </section>
  );
}
