import { useEffect, useMemo, useState } from 'react';
import GlideSelect from '../../components/GlideSelect.jsx';
import { RelatedMark } from '../../components/PinButton.jsx';
import { useFollow } from '../../context/FollowContext.js';
import { parsePostgresSchema, SAMPLE_PG_SCHEMA, sqlFromRepo } from '../../core/pgSchemaParser.js';
import { SAMPLE_PROMPT_WORKSPACE } from '../../core/promptEval.js';
import { checkPromptTable, fixPromptTable, suggestTable } from '../../core/promptTableCheck.js';
import { fixSchema } from '../../core/schemaFix.js';

const LEVELS = {
  problem: { label: 'Problem', className: 'text-[var(--err-text)]' },
  risk: { label: 'Risk', className: 'text-[var(--warn-text)]' },
  unsaved: { label: 'Not saved', className: 'text-[var(--text-muted)]' },
  unknown: { label: 'Check yourself', className: 'text-[var(--info-text)]' },
  ok: { label: 'Fits', className: 'text-[var(--ok-text)]' },
};

/** What is open in DB Schema comes first, then the project's .sql files, then the demo tables. */
function findTables(dbSchema, repoFiles, repoName) {
  if (dbSchema?.schema.tables.length) {
    return { schema: dbSchema.schema, note: dbSchema.live ? 'Tables come from the live database open in DB Schema.' : 'Tables come from the SQL open in DB Schema.' };
  }
  const project = repoFiles ? parsePostgresSchema(sqlFromRepo(repoFiles)) : null;
  if (project?.tables.length) return { schema: project, note: `Tables come from the .sql files in ${repoName}.` };
  const missing = repoFiles ? `${repoName} has no tables in .sql files, so these are demo tables.` : 'These are demo tables.';
  return { schema: parsePostgresSchema(SAMPLE_PG_SCHEMA), isDemo: true, note: `${missing} Open a project with .sql files, or load SQL or a live database in DB Schema, to check your own.` };
}

/** Text with `code` parts. */
function Marked({ children }) {
  return children.split('`').map((part, i) => (
    i % 2 ? <code key={i} className="font-mono-code text-[11px] text-[var(--text-primary)] [overflow-wrap:anywhere]">{part}</code> : part
  ));
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export default function PromptTableCheck({ evaluator, onChangeSchema, onResult, dbSchema, repoFiles, repoName }) {
  const { relation } = useFollow();
  const [pickedId, setPickedId] = useState('');
  const [chosen, setChosen] = useState({});
  const [applied, setApplied] = useState(null);
  const { schema, note, isDemo } = useMemo(() => findTables(dbSchema, repoFiles, repoName), [dbSchema, repoFiles, repoName]);
  const usesSchema = evaluator.type === 'json_schema';
  const suggested = useMemo(() => (usesSchema ? suggestTable(evaluator.schema, schema.tables) : null), [usesSchema, evaluator.schema, schema]);
  const table = schema.tables.find((t) => t.id === pickedId) || suggested;
  const result = useMemo(
    () => (usesSchema ? checkPromptTable(evaluator.schema, table || { columns: [] }, { enums: schema.enums, chosen: chosen[table?.id] }) : null),
    [usesSchema, evaluator.schema, table, schema, chosen],
  );

  // Needs Attention lists the user's own mismatches, not the ones in the demo prompt or demo tables.
  const report = useMemo(() => {
    if (!result || result.error || !table || isDemo || evaluator.schema === SAMPLE_PROMPT_WORKSPACE.evaluator.schema) return null;
    const rows = result.rows.flatMap((row) => row.found.filter((f) => f.level === 'problem' || f.level === 'risk').slice(0, 1)
      .map((f) => ({ field: row.field, text: f.text.replaceAll('`', ''), level: f.level })));
    return { table: table.id.replace(/^public\./, ''), rows };
  }, [result, table, isDemo, evaluator.schema]);
  useEffect(() => { onResult?.(report); }, [report, onResult]);

  function apply(after) {
    setApplied({ before: evaluator.schema, after });
    onChangeSchema(after);
  }
  const fixes = result?.rows.flatMap((row) => row.found.filter((f) => f.patch)).length || 0;

  const hint = !usesSchema
    ? 'Choose JSON Schema in Evaluator to compare this prompt’s answers with a table.'
    : result.error || (table ? '' : 'Pick the table this prompt’s answers are saved to.');
  const { problem = 0, risk = 0 } = result?.counts || {};
  const summary = problem || risk
    ? [problem && plural(problem, 'problem'), risk && plural(risk, 'risk')].filter(Boolean).join(', ')
    : 'No problems found';

  return (
    <section aria-label="Database check" className="@container min-w-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_16rem]">
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">
            Database Check
            {!hint && (
              <span role="status" className={`ml-2 font-medium ${LEVELS[problem ? 'problem' : risk ? 'risk' : 'ok'].className}`}>{summary}</span>
            )}
          </h2>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">Can the table store every answer the JSON Schema allows? {note}</p>
        </div>
        {usesSchema && !result.error && (
          <GlideSelect
            options={schema.tables.map((t) => ({ value: t.id, label: t.id.replace(/^public\./, '') }))}
            value={table?.id || ''}
            onChange={setPickedId}
            placeholder="Pick a table"
            ariaLabel="Table to check"
            size="sm"
            radius={8}
            menuWidth={220}
            align="right"
            surfaceColor="var(--bg-elevated)"
            highlightColor="var(--bg-hover)"
          />
        )}
      </div>

      {hint ? <p className="mt-3 text-xs text-[var(--text-secondary)]">{hint}</p> : (
        <>
          {(fixes > 1 || applied?.after === evaluator.schema) && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              {fixes > 1 && (
                <button type="button" className="rk-dna-button" onClick={() => apply(fixPromptTable(evaluator.schema, table, { enums: schema.enums, chosen: chosen[table.id] }))}>
                  Apply All {fixes} Changes
                </button>
              )}
              {applied?.after === evaluator.schema && (
                <>
                  <span role="status" className="text-[var(--ok-text)]">JSON Schema updated.</span>
                  <button type="button" className="rk-ws-ghost-btn" onClick={() => { onChangeSchema(applied.before); setApplied(null); }}>Undo</button>
                </>
              )}
            </div>
          )}
          {result.list && <p className="mt-2 text-[11px] text-[var(--text-muted)]">{result.list}</p>}
          <ul className="mt-3 divide-y divide-[var(--border-subtle)]">
            {result.rows.map((row) => {
              const target = { kind: 'column', name: `${table.name}.${row.column}`, schema: table.schema, table: table.name, column: row.column };
              const related = row.column && relation(target);
              return (
              <li key={row.field} className={`${related ? `rk-follow is-${related} ` : ''}grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 py-2.5 text-xs @sm:grid-cols-[minmax(0,1fr)_auto_56px]`}>
                <span className="flex items-center gap-1.5 pt-1.5 font-mono-code font-medium text-[var(--text-primary)] [overflow-wrap:anywhere]">
                  {row.field}
                  {related === 'pinned' && <span className="font-sans text-[11px] font-normal text-[var(--accent-text)]">Following</span>}
                  <RelatedMark target={target} />
                </span>
                <span className="order-3 col-span-2 flex items-center gap-2 @sm:order-none @sm:col-span-1">
                  <GlideSelect
                    options={[{ value: '', label: 'Not saved' }, ...table.columns.map((c) => ({ value: c.name, label: c.name }))]}
                    value={row.column}
                    onChange={(column) => setChosen((prev) => ({ ...prev, [table.id]: { ...prev[table.id], [row.field]: column } }))}
                    ariaLabel={`Column for ${row.field}`}
                    size="sm"
                    radius={8}
                    menuWidth={200}
                    surfaceColor="var(--bg-elevated)"
                    highlightColor="var(--bg-hover)"
                  />
                </span>
                <span className={`pt-1.5 text-right font-medium ${LEVELS[row.level].className}`}>{LEVELS[row.level].label}</span>
                {row.found.length > 0 && (
                  <ul className="order-4 col-span-full space-y-1 text-[var(--text-secondary)]">
                    {row.found.map((f) => (
                      <li key={f.text} className="flex items-start justify-between gap-3">
                        <span className="min-w-0"><Marked>{f.text}</Marked>{f.fix && <> <Marked>{f.fix}</Marked></>}</span>
                        {f.patch && (
                          <button
                            type="button"
                            className="rk-dna-button shrink-0"
                            aria-label={`Apply to ${row.field}: ${f.fix}`}
                            onClick={() => apply(fixSchema(evaluator.schema, row.field, f.patch))}
                          >
                            Apply
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
              );
            })}
          </ul>
          {result.needed.length > 0 && (
            <p className="mt-2 border-t border-[var(--border-subtle)] pt-2.5 text-[11px] text-[var(--text-muted)]">
              Your code has to fill <Marked>{result.needed.map((name) => `\`${name}\``).join(', ')}</Marked>. The table needs {result.needed.length > 1 ? 'them' : 'it'}, and the prompt doesn’t return {result.needed.length > 1 ? 'them' : 'it'}.
            </p>
          )}
          {(problem > 0 || risk > 0) && (
            <p className="mt-2 text-[11px] text-[var(--text-muted)]">
              Say the same limits in the prompt text. The schema checks answers, but the model never sees it.
            </p>
          )}
        </>
      )}
    </section>
  );
}
