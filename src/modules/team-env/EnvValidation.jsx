import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { downloadTextFile } from '../../core/download.js';
import { isSensitiveKey } from '../../core/envMatrix.js';
import { ENV_TYPES, envRule, matrixIssues, validationScript } from '../../core/envValidation.js';

const blank = { key: '', type: 'string', scope: '', required: true, allowed: '', requires: '' };
const describes = (rule) => [rule.scope || 'All environments', rule.required ? 'required' : 'optional', rule.type,
  rule.allowed.length ? 'one of ' + rule.allowed.join(', ') : '', rule.requires.length ? 'requires ' + rule.requires.join(', ') : ''].filter(Boolean).join(' · ');

export default function EnvValidation({ matrix }) {
  const dialog = useRef(null), keyInput = useRef(null);
  const [rules, setRules] = useState([]), [draft, setDraft] = useState(blank), [editing, setEditing] = useState(null), [error, setError] = useState('');
  const results = useMemo(() => rules.length ? matrixIssues(matrix, rules) : [], [matrix, rules]);
  const count = results.reduce((sum, item) => sum + item.issues.length, 0);
  const update = (changes) => { setDraft({ ...draft, ...changes }); setError(''); };
  function edit(rule) {
    setEditing(rule);
    setDraft(rule ? { ...rule, requires: rule.requires.join(', '), allowed: rule.allowed.join(', ') } : blank);
    setError('');
    keyInput.current?.focus();
  }
  function save(event) {
    event.preventDefault();
    try {
      const next = envRule(draft);
      if (rules.some((rule) => rule !== editing && rule.key === next.key && (!rule.scope || !next.scope || rule.scope === next.scope))) {
        setError('This key already has a rule covering that environment. Edit it first.');
        return;
      }
      setRules(editing ? rules.map((rule) => rule === editing ? next : rule) : [...rules, next]);
      edit(null);
    } catch (e) { setError(e.message); }
  }
  return <>
    <button type="button" className="rk-dna-button" onClick={() => dialog.current.showModal()}>Validation rules{rules.length ? ` · ${count} issue${count === 1 ? '' : 's'}` : ''}</button>
    <dialog ref={dialog} className="rk-source-dialog text-sm" aria-label="Environment validation">
      <header className="mb-2 flex items-center justify-between">
        <h2 className="text-base font-semibold">Environment validation</h2>
        <button type="button" className="rk-ws-icon-btn" aria-label="Close validation" onClick={() => dialog.current.close()}><X size={16} /></button>
      </header>
      <p className="mb-4 text-xs text-[var(--text-secondary)]">Rules check the final definitions in the matrix. They stay in this tab and never read the vault. Only use public labels in allowed lists. These lists go into the export.</p>
      <form onSubmit={save} className="grid grid-cols-1 gap-3 rounded-lg bg-[var(--bg-panel)] p-3 sm:grid-cols-3" autoComplete="off">
        <label className="grid min-w-0 gap-1">Key<input className="rk-ws-input min-w-0" ref={keyInput} list="rk-rule-keys" placeholder="PORT" maxLength={128} required value={draft.key}
          onChange={(e) => update({ key: e.target.value, ...(isSensitiveKey(e.target.value) ? { allowed: '' } : {}) })} /></label>
        <datalist id="rk-rule-keys">{matrix.rows.map(({ key }) => <option key={key} value={key} />)}</datalist>
        <label className="grid min-w-0 gap-1">Type<select className="rk-ws-input min-w-0" value={draft.type} onChange={(e) => update({ type: e.target.value })}>
          {ENV_TYPES.map((name) => <option key={name} value={name}>{name}</option>)}
        </select></label>
        <label className="grid min-w-0 gap-1">Environment<select className="rk-ws-input min-w-0" value={draft.scope} onChange={(e) => update({ scope: e.target.value })}>
          <option value="">All environments</option>{matrix.environments.map((name) => <option key={name} value={name}>{name}</option>)}
        </select></label>
        <label className="grid min-w-0 gap-1">Allowed public values<input className="rk-ws-input min-w-0" maxLength={512} disabled={isSensitiveKey(draft.key)} placeholder={isSensitiveKey(draft.key) ? 'Disabled for secrets' : 'dev, prod'} value={draft.allowed} onChange={(e) => update({ allowed: e.target.value })} /></label>
        <label className="grid min-w-0 gap-1">Requires when set<input className="rk-ws-input min-w-0" maxLength={512} placeholder="HOST, REGION" value={draft.requires} onChange={(e) => update({ requires: e.target.value })} /></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={draft.required} onChange={(e) => update({ required: e.target.checked })} />Required</label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
          <button className="rk-ws-btn rk-cta" type="submit">{editing ? 'Update rule' : 'Add rule'}</button>
          {editing && <button className="rk-dna-button" type="button" onClick={() => edit(null)}>Cancel edit</button>}
          {error && <span className="text-[var(--err-text)]" role="alert">{error}</span>}
        </div>
      </form>
      {rules.length > 0 && <>
        <ul className="my-3 max-h-48 overflow-auto">
          {rules.map((rule) => <li key={rule.scope + '/' + rule.key} className="flex items-center gap-2 border-b border-[var(--border-subtle)] py-2 text-xs">
            <div className="min-w-0 flex-1 wrap-anywhere"><b>{rule.key}</b> · {describes(rule)}</div>
            <button type="button" className="rk-dna-button" aria-label={'Edit ' + rule.key + ' ' + rule.scope} onClick={() => edit(rule)}>Edit</button>
            <button type="button" className="rk-dna-button" aria-label={'Remove ' + rule.key + ' ' + rule.scope} onClick={() => { setRules(rules.filter((r) => r !== rule)); if (editing === rule) edit(null); }}>Remove</button>
          </li>)}
        </ul>
        <section aria-label="Validation results" aria-live="polite" className="grid gap-2 sm:grid-cols-2">
          {results.map(({ name, checked, issues }) => <div key={name} className="rounded-lg border border-[var(--border-subtle)] p-3 text-xs wrap-anywhere">
            <b>{name}</b> · {checked ? (issues.length ? `${issues.length} failed check${issues.length === 1 ? '' : 's'}` : 'Passed') : 'No matching rules'}
            {issues.map(({ key, reason }) => <p className="mt-1 text-[var(--err-text)]" key={key + reason}>{key} · {reason}</p>)}
          </div>)}
        </section>
        <p className="my-3 text-xs text-[var(--text-secondary)]">Load the variables in CI, then run <code>node validate-env.mjs {matrix.environments.at(-1)}</code>. A failed check exits with code 1. Matrix values stay out of the file.</p>
        <button className="rk-dna-button" type="button" onClick={() => downloadTextFile('validate-env.mjs', validationScript(rules, matrix.environments))}>Export CI validator</button>
      </>}
    </dialog>
  </>;
}
