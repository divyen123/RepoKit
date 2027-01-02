import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { evaluateFields, fieldRules, ruleTypes } from '../../core/promptFields.js';
import { downloadTextFile } from '../../core/download.js';

const percent = (n) => n == null ? 'Untested' : n + '%';

function Rule({ rule, number, update, remove }) {
  const change = (key) => (event) => update({ ...rule, [key]: event.target.value });
  return <div className="rk-field-row">
    <label>Field path<input className="rk-ws-input" maxLength={160} aria-label={'Field path ' + number} placeholder="result.score" value={rule.path} onChange={change('path')} /></label>
    <label>Check<select className="rk-ws-input" aria-label={'Field rule ' + number} value={rule.type}
      onChange={(e) => update({ ...rule, type: e.target.value, setting: e.target.value === 'number' ? '0' : '' })}>
      {Object.entries(ruleTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    {rule.type === 'allowed' && <label>Allowed JSON array<input className="rk-ws-input" maxLength={2000} aria-label={'Allowed values ' + number} value={rule.setting} onChange={change('setting')} /></label>}
    {rule.type === 'number' && <label>Absolute tolerance<input className="rk-ws-input" type="number" min="0" step="any" aria-label={'Tolerance ' + number} value={rule.setting} onChange={change('setting')} /></label>}
    {rule.type !== 'ignore' && <label>Weight<input className="rk-ws-input" type="number" min="0" max="1000" step="any" aria-label={'Weight ' + number} value={rule.weight} onChange={change('weight')} /></label>}
    <button type="button" className="rk-ws-icon-btn" aria-label={'Remove rule ' + number} onClick={remove}><X size={15} /></button>
  </div>;
}

function Scores({ report }) {
  return <div className="rk-field-scores">
    {report.comparisons.map(({ version, model, fields, tested, score, results }) =>
      <section key={version + '|' + model} aria-label={version + ' ' + model}>
        <header><b>{version} · {model}</b><strong>{percent(score)}</strong></header>
        <p>{tested} of {report.cases} cases recorded</p>
        {tested > 0 && <>
          {fields.map(({ path, accuracy, passed }) =>
            <div key={path}><span>{path}</span><span>{passed}/{tested} · {percent(accuracy)}</span></div>)}
          <details><summary>Case results</summary>
            {results.map((result) => <article key={result.case}>
              <b>Case {result.case} · {percent(result.score)}</b>
              {result.checks.map((status, i) => <p key={i} data-result={String(status === 'Pass')}>{fields[i].path} · {status}</p>)}
            </article>)}
          </details>
        </>}
      </section>)}
  </div>;
}

export default function FieldEvaluation({ cases, version, baseline }) {
  const dialog = useRef(null);
  const [rules, setRules] = useState(fieldRules), [open, setOpen] = useState(false);
  const report = useMemo(() => open && evaluateFields(rules, cases, [version, baseline]), [open, rules, cases, version, baseline]);
  return <>
    <button type="button" className="rk-dna-button" onClick={() => { setOpen(true); dialog.current.showModal(); }}>Field evaluation</button>
    <dialog className="rk-source-dialog rk-field-eval" ref={dialog} aria-label="Field evaluation" onClose={() => setOpen(false)}>
      <header><h2>Field evaluation</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close field evaluation" onClick={() => dialog.current.close()}><X size={16} /></button>
      </header>
      <p>Score recorded JSON locally across both versions. Use paths like items.0.price. For exact and numeric checks, enter matching JSON in each case’s Expected answer. A single expected value applies to every such check.</p>
      {rules.map((rule, i) => <Rule key={i} number={i + 1} rule={rule} update={(next) => setRules(rules.map((r, n) => n === i ? next : r))}
        remove={() => setRules(rules.filter((_, n) => n !== i))} />)}
      <header>
        <button type="button" className="rk-dna-button" disabled={rules.length >= 30} onClick={() => setRules([...rules, { path: '', type: 'exact', setting: '', weight: '1' }])}>Add field</button>
        <button type="button" className="rk-dna-button" onClick={() => setRules(fieldRules)}>Reset example rules</button>
        <button type="button" className="rk-dna-button" disabled={!report || !!report.error}
          onClick={() => downloadTextFile('field-scores.json', JSON.stringify(report, null, 2), 'application/json')}>Export scores</button>
      </header>
      <p>Weighted score = passed weight / possible weight across recorded cases. Invalid JSON and missing expectations fail the affected checks. Ignored fields, stale answers and untested cases are excluded.</p>
      {report && (report.error ? <p role="alert">{report.error}</p> : <Scores report={report} />)}
    </dialog>
  </>;
}
