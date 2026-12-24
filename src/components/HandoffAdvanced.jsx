import { ChevronRight, SlidersHorizontal } from 'lucide-react';
import GlideSelect from './GlideSelect.jsx';
import SpringCheck from './SpringCheck.jsx';
import {
  AGENTS,
  makeDecision,
  makeEvidence,
  makeRestriction,
  makeTask,
  moveTask,
  PRIORITIES,
  SECTIONS,
  setTaskStatus,
  TASK_STATES,
  VERIFICATION_STATES,
  verificationLabel,
} from '../core/handoff/model.js';

const PACKAGE_LABELS = {
  project: 'Project context (PROJECT_CONTEXT.md)',
  progress: 'Timeline & issues (IMPLEMENTATION_STATUS.md, KNOWN_ISSUES.md)',
  decisions: 'Architecture decisions (ARCHITECTURE_DECISIONS.md)',
  restrictions: 'Project restrictions (PROJECT_RULES.md)',
  verification: 'Verification report (VERIFICATION_REPORT.md)',
  next: 'Continuation prompt (NEXT_TASKS.md)',
  context: 'Attached context bundles',
  reports: 'Attached module reports',
  instructions: 'Approved AGENTS.md',
};

function Field({ label, value, onChange, multiline = false, source }) {
  return (
    <label className="rk-handoff-adv-field">
      <span>
        {label}
        {source && <small className="ml-1.5 font-normal text-[var(--text-muted)]">· {source}</small>}
      </span>
      {multiline
        ? <textarea rows={2} value={value} onChange={(e) => onChange(e.target.value)} />
        : <input value={value} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

function Select({ label, value, options, onChange }) {
  return (
    <div className="rk-handoff-adv-field">
      <span>{label}</span>
      <GlideSelect
        options={options}
        value={value}
        onChange={onChange}
        ariaLabel={label}
        size="sm"
        radius={8}
        menuWidth={200}
        className="w-full"
      />
    </div>
  );
}

function Check({ label, checked, onChange }) {
  return (
    <SpringCheck
      checked={checked}
      onChange={onChange}
      label={label}
      boxSize={15}
      boxRadius={4}
      fontSize={12}
      rowHeight={22}
      color="var(--text-secondary)"
      className="rk-handoff-check"
    />
  );
}

export default function HandoffAdvanced({
  model,
  stagedSources,
  onUpdateModel,
  onUpdateField,
  onUpdateRows,
  onAttachSource,
  makeId,
}) {
  function sourceFor(group, key) {
    const path = group + '.' + key;
    const source = model.provenance[path];
    const reported = model.reportedProvenance?.[path];
    return source ? source + (reported ? ' · reported as ' + reported : '') : '';
  }

  function rowPatch(group, rowId, patch) {
    onUpdateRows(group, (list) => list.map((r) => r.id === rowId ? { ...r, ...patch } : r));
  }

  function removeRow(group, rowId) {
    onUpdateRows(group, (list) => list.filter((r) => r.id !== rowId).map((r) => group === 'tasks'
      ? { ...r, dependencies: r.dependencies.split(',').map((v) => v.trim()).filter((v) => v && v !== rowId).join(', ') }
      : r));
  }

  function addRow(group, factory) {
    onUpdateRows(group, (list) => [...list, factory(makeId())]);
  }

  return (
    <details className="rk-handoff-accordion rk-handoff-advanced">
      <summary className="rk-handoff-summary">
        <ChevronRight className="rk-handoff-chevron h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        <span className="rk-handoff-summary-title">Advanced Options</span>
        <span className="rk-handoff-hint ml-auto hidden truncate sm:inline">Optional metadata &amp; package settings</span>
      </summary>

      <div className="rk-handoff-panel space-y-4">
        <div className="space-y-2">
          <h3 className="rk-handoff-subheading">Metadata</h3>
          <div className="rk-handoff-adv-grid">
            <Field label="Document title" value={model.title} onChange={(v) => onUpdateModel('title', v)} />
            <Field label="Repository association" value={model.repository} onChange={(v) => onUpdateModel('repository', v)} />
            <Select label="Source agent" value={model.sourceAgent} options={AGENTS} onChange={(v) => onUpdateModel('sourceAgent', v)} />
            <Field label="Branch" value={model.project.branch} source={sourceFor('project', 'branch')} onChange={(v) => onUpdateField('project', 'branch', v)} />
            <Field label="Commit" value={model.project.commit} source={sourceFor('project', 'commit')} onChange={(v) => onUpdateField('project', 'commit', v)} />
            <Field label="Current phase" value={model.project.phase} source={sourceFor('project', 'phase')} onChange={(v) => onUpdateField('project', 'phase', v)} />
          </div>
          <Field label="Completed phases" value={model.project.completedPhases} source={sourceFor('project', 'completedPhases')} onChange={(v) => onUpdateField('project', 'completedPhases', v)} />
        </div>

        <div className="space-y-2">
          <h3 className="rk-handoff-subheading">Task overrides &amp; guardrails</h3>
          <div className="rk-handoff-adv-grid">
            <Field label="Relevant files (manual override)" value={model.next.files} multiline source={sourceFor('next', 'files')} onChange={(v) => onUpdateField('next', 'files', v)} />
            <Field label="Custom acceptance criteria" value={model.next.criteria} multiline source={sourceFor('next', 'criteria')} onChange={(v) => onUpdateField('next', 'criteria', v)} />
            <Field label="Custom stop conditions" value={model.next.stop} multiline source={sourceFor('next', 'stop')} onChange={(v) => onUpdateField('next', 'stop', v)} />
            <Field label="Actions requiring approval" value={model.next.approval} multiline source={sourceFor('next', 'approval')} onChange={(v) => onUpdateField('next', 'approval', v)} />
            <Field label="Suggested sequence" value={model.next.sequence} multiline source={sourceFor('next', 'sequence')} onChange={(v) => onUpdateField('next', 'sequence', v)} />
          </div>
          <Field label="Custom verification steps" value={model.next.verification} multiline source={sourceFor('next', 'verification')} onChange={(v) => onUpdateField('next', 'verification', v)} />
          <Field label="Additional constraints" value={model.next.custom} multiline source={sourceFor('next', 'custom')} onChange={(v) => onUpdateField('next', 'custom', v)} />
        </div>

        <details className="rk-handoff-subdisclosure">
          <summary>
            <ChevronRight className="rk-handoff-chevron h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Detailed task tracking ({model.tasks.length})</span>
          </summary>
          <div className="rk-handoff-subbody space-y-2">
            <button type="button" className="rk-dna-button" onClick={() => addRow('tasks', makeTask)}>Add task</button>
            {model.tasks.map((t, index) => (
              <article className="rk-handoff-row" key={t.id}>
                <div className="rk-dna-toolbar">
                  <strong className="text-xs">Task {index + 1}</strong>
                  <span className="rk-smart-tag">{t.source}{t.reportedSource ? ' · reported as ' + t.reportedSource : ''}</span>
                </div>
                <Field label="Task title" value={t.title} onChange={(v) => rowPatch('tasks', t.id, { title: v })} />
                <div className="rk-handoff-adv-grid">
                  <Select label="Status" value={t.status} options={TASK_STATES} onChange={(v) => onUpdateRows('tasks', (list) => setTaskStatus(list, t.id, v))} />
                  <Select label="Priority" value={t.priority} options={PRIORITIES} onChange={(v) => rowPatch('tasks', t.id, { priority: v })} />
                </div>
                {model.tasks.some((other) => other.id !== t.id) && (
                  <div className="rk-handoff-adv-field">
                    <span>Dependencies</span>
                    <div className="flex flex-col gap-1 pt-0.5">
                      {model.tasks.filter((other) => other.id !== t.id).map((other) => {
                        const deps = t.dependencies.split(',').map((v) => v.trim()).filter(Boolean);
                        const isDep = deps.includes(other.id);
                        return (
                          <Check
                            key={other.id}
                            label={other.title || other.id}
                            checked={isDep}
                            onChange={(next) => {
                              const updated = next ? [...deps, other.id] : deps.filter((v) => v !== other.id);
                              rowPatch('tasks', t.id, { dependencies: updated.join(', ') });
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
                <Field label="Acceptance criteria" value={t.criteria} multiline onChange={(v) => rowPatch('tasks', t.id, { criteria: v })} />
                <Field label="Verification notes" value={t.verification} multiline onChange={(v) => rowPatch('tasks', t.id, { verification: v })} />
                <div className="rk-dna-actions mt-2">
                  <button type="button" className="rk-dna-button" disabled={!index} onClick={() => onUpdateRows('tasks', (list) => moveTask(list, t.id, -1))}>Move up</button>
                  <button type="button" className="rk-dna-button" disabled={index === model.tasks.length - 1} onClick={() => onUpdateRows('tasks', (list) => moveTask(list, t.id, 1))}>Move down</button>
                  <button type="button" className="rk-dna-button" onClick={() => removeRow('tasks', t.id)}>Remove</button>
                </div>
              </article>
            ))}
          </div>
        </details>

        <details className="rk-handoff-subdisclosure">
          <summary>
            <ChevronRight className="rk-handoff-chevron h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Structured architecture decisions ({model.decisions.length})</span>
          </summary>
          <div className="rk-handoff-subbody space-y-2">
            <button type="button" className="rk-dna-button" onClick={() => addRow('decisions', makeDecision)}>Add decision</button>
            {model.decisions.map((d) => (
              <article className="rk-handoff-row" key={d.id}>
                <span className="rk-smart-tag">{d.source}</span>
                <Field label="Decision title" value={d.title} onChange={(v) => rowPatch('decisions', d.id, { title: v })} />
                <Field label="Selected approach" value={d.approach} multiline onChange={(v) => rowPatch('decisions', d.id, { approach: v })} />
                <Field label="Reason" value={d.reason} multiline onChange={(v) => rowPatch('decisions', d.id, { reason: v })} />
                <Field label="Alternatives considered" value={d.alternatives} multiline onChange={(v) => rowPatch('decisions', d.id, { alternatives: v })} />
                <Field label="Consequences" value={d.consequences} multiline onChange={(v) => rowPatch('decisions', d.id, { consequences: v })} />
                <button type="button" className="rk-dna-button mt-2" onClick={() => removeRow('decisions', d.id)}>Remove decision</button>
              </article>
            ))}
          </div>
        </details>

        <details className="rk-handoff-subdisclosure">
          <summary>
            <ChevronRight className="rk-handoff-chevron h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Restrictions &amp; verification records ({model.restrictions.length + model.evidence.length})</span>
          </summary>
          <div className="rk-handoff-subbody space-y-3">
            <div className="space-y-2">
              <button type="button" className="rk-dna-button" onClick={() => addRow('restrictions', makeRestriction)}>Add restriction</button>
              {model.restrictions.map((r) => (
                <article className="rk-handoff-row" key={r.id}>
                  <Field label="Restriction" source={r.source} value={r.text} multiline onChange={(v) => rowPatch('restrictions', r.id, { text: v, approved: false })} />
                  <div className="rk-dna-toolbar mt-1.5">
                    <Check label="Developer approved" checked={r.approved} onChange={(v) => rowPatch('restrictions', r.id, { approved: v })} />
                    <button type="button" className="rk-dna-button" onClick={() => removeRow('restrictions', r.id)}>Remove</button>
                  </div>
                </article>
              ))}
            </div>
            <div className="space-y-2">
              <button type="button" className="rk-dna-button" onClick={() => addRow('evidence', makeEvidence)}>Record verification result</button>
              {model.evidence.map((e) => (
                <article className="rk-handoff-row" key={e.id}>
                  <p className="rk-handoff-hint">{verificationLabel(e)}</p>
                  <div className="rk-handoff-adv-grid">
                    <Select label="Verification type" value={e.kind} options={['Build', 'Lint', 'Tests', 'Browser', 'Other']} onChange={(v) => rowPatch('evidence', e.id, { kind: v, confirmed: false, source: 'user' })} />
                    <Select label="Result" value={e.status} options={VERIFICATION_STATES} onChange={(v) => rowPatch('evidence', e.id, { status: v, confirmed: false, source: 'user' })} />
                  </div>
                  <Field label="Command used" value={e.command} onChange={(v) => rowPatch('evidence', e.id, { command: v, confirmed: false, source: 'user' })} />
                  <Field label="Source of result" value={e.origin} onChange={(v) => rowPatch('evidence', e.id, { origin: v, confirmed: false, source: 'user' })} />
                  <Field label="Evidence and gaps" value={e.detail} multiline onChange={(v) => rowPatch('evidence', e.id, { detail: v, confirmed: false, source: 'user' })} />
                  <div className="rk-dna-toolbar mt-1.5">
                    <Check label="I independently recorded this result" checked={e.confirmed} onChange={(v) => rowPatch('evidence', e.id, { confirmed: v, source: v ? 'recorded' : 'user' })} />
                    <button type="button" className="rk-dna-button" onClick={() => removeRow('evidence', e.id)}>Remove</button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </details>

        <details className="rk-handoff-subdisclosure">
          <summary>
            <ChevronRight className="rk-handoff-chevron h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Staged reports, context &amp; ZIP package settings</span>
          </summary>
          <div className="rk-handoff-subbody space-y-3">
            {stagedSources.length > 0 ? (
              <div className="space-y-1.5">
                {stagedSources.map((source) => (
                  <div className="rk-dna-toolbar" key={source.name}>
                    <span className="text-xs font-medium">{source.name}</span>
                    <button type="button" className="rk-dna-button" onClick={() => onAttachSource(source)}>Include artifact</button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="rk-handoff-hint">Use Send to handoff in Smart Context, AI Readiness, or Change Impact to stage reports here.</p>
            )}
            {model.artifacts.length > 0 && (
              <div className="space-y-1.5">
                {model.artifacts.map((a) => (
                  <div className="rk-dna-toolbar" key={a.id}>
                    <span className="text-xs">{a.name} ({a.text.length.toLocaleString()} chars)</span>
                    <button type="button" className="rk-dna-button" onClick={() => removeRow('artifacts', a.id)}>Remove</button>
                  </div>
                ))}
              </div>
            )}
            <div className="grid gap-1.5 pt-1 sm:grid-cols-2">
              {SECTIONS.map((key) => (
                <Check
                  key={key}
                  label={PACKAGE_LABELS[key] || key}
                  checked={model.included.includes(key)}
                  onChange={(v) => onUpdateModel('included', v
                    ? [...model.included, key]
                    : model.included.filter((s) => s !== key))}
                />
              ))}
            </div>
          </div>
        </details>
      </div>
    </details>
  );
}
