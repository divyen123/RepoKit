import { Check, ChevronRight, Copy, Download, RefreshCw, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSharedAnalysis } from '../context/AnalysisContext.js';
import { useWorkspace } from '../context/useWorkspace.js';
import { diffLines } from '../core/diff.js';
import { copyToClipboard, downloadTextFile } from '../core/download.js';
import { formatTokenCount } from '../core/tokenEstimator.js';
import { AGENTS_PRESETS } from '../data/presets.js';
import AgentsPresetsBar from './AgentsPresetsBar.jsx';
import MarkdownPreview from './MarkdownPreview.jsx';
import SaveToFolderButton from './SaveToFolderButton.jsx';
import SplitWorkspace from './SplitWorkspace.jsx';
import { AdvancedDisclosure, ModuleHeader } from './WorkspaceUI.jsx';

function ChipGroup({ items, selectedIds, detectedIds = [], onToggle }) {
  const detectedSet = new Set(detectedIds);
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item) => {
        const active = selectedIds.includes(item.id);
        const detected = detectedSet.has(item.id);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onToggle(item.id)}
            aria-pressed={active}
            title={item.text || item.label}
            className={`rk-transition inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium ${
              active
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            {detected && <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok-text)]" title="Detected from repository" aria-hidden="true" />}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function buildAutoSections(agents, detectedMeta, analysis) {
  const stackLabels = new Map(AGENTS_PRESETS.stacks.map((s) => [s.id, s.label]));
  const ruleText = new Map(AGENTS_PRESETS.rules.map((r) => [r.id, r.text]));
  const guardText = new Map(AGENTS_PRESETS.guardrails.map((g) => [g.id, g.text]));

  const stackLines = (agents.selectedStacks || []).map((id) => `- ${stackLabels.get(id) || id}`);
  if (detectedMeta.topFolders?.length) {
    stackLines.push('', '### Key folders', ...detectedMeta.topFolders.slice(0, 8).map((f) => `- \`${f}\``));
  }
  if (analysis?.files?.length) {
    const entries = analysis.files.filter((f) => f.entry).map((f) => f.path).slice(0, 5);
    if (entries.length) stackLines.push(`- Entry points: ${entries.map((p) => `\`${p}\``).join(', ')}`);
  }

  const scriptMap = new Map((detectedMeta.scripts || []).map((s) => [s.name, s]));
  const cmdLines = (agents.selectedScriptNames || [])
    .map((n) => scriptMap.get(n))
    .filter(Boolean)
    .map((s) => `- ${s.name}: \`${s.cmd}\``);
  for (const line of String(agents.customCommands || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    cmdLines.push(line.startsWith('-') ? line : `- ${line}`);
  }

  const convLines = (agents.selectedRules || []).map((id) => `- ${ruleText.get(id) || id}`);
  const guardLines = (agents.selectedGuardrails || []).map((id) => `- ${guardText.get(id) || id}`);
  const notes = String(agents.customNotes || '').trim();

  return {
    stack: stackLines.join('\n').trim(),
    commands: cmdLines.join('\n').trim(),
    conventions: [...convLines, ...(guardLines.length ? ['', '### Guardrails', ...guardLines] : [])].join('\n').trim(),
    notes,
  };
}

export default function AgentsMdTab() {
  const { state, dispatch, activeTokenCounter, isExactMode } = useWorkspace();
  const analysis = useSharedAnalysis();
  const { agents, detectedMeta, packer } = state;

  const hasExisting = Boolean(detectedMeta.existingAgentsMd);
  const usingExisting = packer.agentsMdSource === 'existing' && hasExisting;

  const autoSections = useMemo(
    () => buildAutoSections(agents, detectedMeta, analysis?.status === 'ready' ? analysis.result : null),
    [agents, detectedMeta, analysis],
  );

  // Track edits per repository separately from auto-generated text.
  const [sectionEdits, setSectionEdits] = useState({});
  const [existingEdit, setExistingEdit] = useState(null);
  const [showDiff, setShowDiff] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');
  const prevRepoRef = useRef(state.files);

  useEffect(() => {
    if (prevRepoRef.current === state.files) return;
    prevRepoRef.current = state.files;
    // oxlint-disable-next-line react/set-state-in-effect
    setSectionEdits({});
    setExistingEdit(null);
    if (detectedMeta.existingAgentsMd) {
      dispatch({ type: 'UPDATE_PACKER', patch: { agentsMdSource: 'existing' } });
    }
  }, [state.files, detectedMeta.existingAgentsMd, dispatch]);

  // Load existing AGENTS.md verbatim on first open when present.
  const autoLoadedRef = useRef(false);
  useEffect(() => {
    if (autoLoadedRef.current) return;
    if (hasExisting) {
      autoLoadedRef.current = true;
      dispatch({ type: 'UPDATE_PACKER', patch: { agentsMdSource: 'existing' } });
    }
  }, [hasExisting, dispatch]);

  const effectiveExisting = existingEdit !== null ? existingEdit : (detectedMeta.existingAgentsMd || '');

  const generatedMarkdown = useMemo(() => {
    const stack = sectionEdits.stack ?? autoSections.stack;
    const commands = sectionEdits.commands ?? autoSections.commands;
    const conventions = sectionEdits.conventions ?? autoSections.conventions;
    const notes = sectionEdits.notes ?? autoSections.notes;
    const blocks = ['# AGENTS.md'];
    if (stack.trim()) blocks.push(`## Tech Stack & Structure\n\n${stack.trim()}`);
    if (commands.trim()) blocks.push(`## Common Commands\n\n${commands.trim()}`);
    if (conventions.trim()) blocks.push(`## Coding Conventions\n\n${conventions.trim()}`);
    if (notes.trim()) blocks.push(`## Additional Notes\n\n${notes.trim()}`);
    return blocks.join('\n\n') + '\n';
  }, [sectionEdits, autoSections]);

  const previewText = usingExisting ? effectiveExisting : generatedMarkdown;
  const tokenWeight = useMemo(() => activeTokenCounter(previewText), [activeTokenCounter, previewText]);
  const weightStatus = tokenWeight > 1200 ? { label: 'Heavy (trim recommended)', color: 'var(--budget-orange)' }
    : tokenWeight > 600 ? { label: 'Moderate', color: 'var(--budget-yellow)' }
      : { label: 'Concise', color: 'var(--budget-green)' };
  const diffResult = useMemo(
    () => (hasExisting && showDiff ? diffLines(effectiveExisting, generatedMarkdown) : null),
    [hasExisting, showDiff, effectiveExisting, generatedMarkdown],
  );

  async function handleCopy() {
    const res = await copyToClipboard(previewText);
    if (res.ok) {
      setCopied(true);
      setNotice('AGENTS.md copied.');
      setTimeout(() => setCopied(false), 1800);
    }
  }

  function handleDownload() {
    downloadTextFile('AGENTS.md', previewText, 'text/markdown;charset=utf-8');
    setNotice('AGENTS.md download requested.');
  }

  function handleRegenerate() {
    setSectionEdits({});
    setExistingEdit(null);
    dispatch({ type: 'UPDATE_PACKER', patch: { agentsMdSource: 'generated' } });
    setNotice('Draft refreshed from repository metadata.');
  }

  const SECTION_LIST = [
    {
      id: 'stack',
      title: 'Tech Stack & Structure',
      tag: 'Detected',
      evidence: detectedMeta.stacks.length ? 'package.json + Repository DNA' : 'Folder structure',
      open: true,
      rows: 9,
    },
    {
      id: 'commands',
      title: 'Common Commands',
      tag: detectedMeta.scripts.length ? 'Detected' : 'Suggested',
      evidence: detectedMeta.scripts.length ? 'package.json → scripts' : 'No scripts detected',
      open: false,
      rows: 4,
    },
    {
      id: 'conventions',
      title: 'Conventions & Guardrails',
      tag: 'Suggested defaults',
      evidence: 'RepoKit defaults (review before saving)',
      open: false,
      rows: 6,
    },
    {
      id: 'notes',
      title: 'Extra Notes',
      tag: 'Optional',
      evidence: 'Manual additions',
      open: false,
      rows: 4,
    },
  ];

  return (
    <div className="rk-module-shell">
      <ModuleHeader
        title="AGENTS.md Studio"
        description={usingExisting ? `Editing existing ${detectedMeta.existingAgentsPath || 'AGENTS.md'} (saved only on explicit action).` : 'Automatically drafted project instructions ready to review and export.'}
        badge={hasExisting ? (
          <span className="rk-stack-chip">
            {usingExisting ? 'Existing file loaded' : 'Generated draft'}
          </span>
        ) : null}
        actions={
          <>
            {hasExisting && (
              <>
                <button
                  type="button"
                  className="rk-dna-button"
                  aria-pressed={showDiff}
                  onClick={() => setShowDiff((v) => !v)}
                >
                  {showDiff ? 'Hide diff' : 'Diff vs Existing'}
                </button>
                <button
                  type="button"
                  className="rk-dna-button"
                  onClick={() => dispatch({ type: 'UPDATE_PACKER', patch: { agentsMdSource: usingExisting ? 'generated' : 'existing' } })}
                >
                  {usingExisting ? 'Use generated draft' : 'Load existing file'}
                </button>
              </>
            )}
            <button type="button" className="rk-dna-button inline-flex items-center gap-1" onClick={handleRegenerate}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Regenerate</span>
            </button>
          </>
        }
      />

      <div className="min-h-0 flex-1">
        <SplitWorkspace>
          <div className="rk-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
            {detectedMeta.packageJsonError && (
              <p role="alert" className="rk-smart-warning">{detectedMeta.packageJsonError}</p>
            )}

            {usingExisting ? (
              <section className="rk-ws-panel flex min-h-[260px] flex-1 flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="existing-agents-editor" className="text-xs font-semibold">
                    {detectedMeta.existingAgentsPath || 'AGENTS.md'}
                  </label>
                  {existingEdit !== null && (
                    <button type="button" className="rk-ws-ghost-btn inline-flex items-center gap-1" onClick={() => setExistingEdit(null)}>
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Revert</span>
                    </button>
                  )}
                </div>
                <textarea
                  id="existing-agents-editor"
                  value={effectiveExisting}
                  onChange={(e) => setExistingEdit(e.target.value)}
                  className="rk-handoff-textarea rk-scroll font-mono-code min-h-[260px] flex-1"
                />
              </section>
            ) : (
              <div className="flex flex-col gap-1.5">
                {SECTION_LIST.map((sec) => {
                  const edited = Object.hasOwn(sectionEdits, sec.id);
                  const val = edited ? sectionEdits[sec.id] : autoSections[sec.id];
                  return (
                    <details key={sec.id} className="rk-handoff-accordion" open={sec.open || undefined}>
                      <summary className="rk-handoff-summary">
                        <ChevronRight className="rk-handoff-chevron h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="rk-handoff-summary-title">{sec.title}</span>
                        <span className={`rk-handoff-status ${edited ? 'is-edited' : 'is-auto'}`}>
                          {edited ? 'Edited' : sec.tag}
                        </span>
                      </summary>
                      <div className="rk-handoff-panel space-y-2">
                        <p className="text-[11px] text-[var(--text-muted)]">Source: {sec.evidence}</p>
                        <label className="sr-only" htmlFor={`agents-sec-${sec.id}`}>{sec.title}</label>
                        <textarea
                          id={`agents-sec-${sec.id}`}
                          rows={sec.rows}
                          value={val}
                          onChange={(e) => setSectionEdits((prev) => ({ ...prev, [sec.id]: e.target.value }))}
                          className="rk-handoff-textarea font-mono-code"
                        />
                        {edited && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              className="rk-ws-ghost-btn inline-flex items-center gap-1"
                              onClick={() => setSectionEdits((prev) => {
                                const next = { ...prev };
                                delete next[sec.id];
                                return next;
                              })}
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                              <span>Reset section</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>
            )}

            <AdvancedDisclosure
              title="Advanced Options"
              hint="Presets, stack tags, scripts, coding rules & guardrails"
            >
              <div className="space-y-3">
                <AgentsPresetsBar />
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold">Detected &amp; selectable stack</h3>
                  <ChipGroup
                    items={AGENTS_PRESETS.stacks}
                    selectedIds={agents.selectedStacks}
                    detectedIds={detectedMeta.stacks}
                    onToggle={(id) => dispatch({ type: 'TOGGLE_AGENTS_ITEM', field: 'selectedStacks', id })}
                  />
                </div>
                {detectedMeta.scripts.length > 0 && (
                  <div>
                    <h3 className="mb-1.5 text-xs font-semibold">Package scripts</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {detectedMeta.scripts.map((s) => {
                        const active = agents.selectedScriptNames.includes(s.name);
                        return (
                          <button
                            key={s.name}
                            type="button"
                            aria-pressed={active}
                            onClick={() => dispatch({ type: 'TOGGLE_AGENTS_ITEM', field: 'selectedScriptNames', id: s.name })}
                            className={`rounded-md border px-2 py-1 font-mono-code text-xs ${
                              active
                                ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {s.cmd}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold">Suggested coding rules</h3>
                  <ChipGroup
                    items={AGENTS_PRESETS.rules}
                    selectedIds={agents.selectedRules}
                    onToggle={(id) => dispatch({ type: 'TOGGLE_AGENTS_ITEM', field: 'selectedRules', id })}
                  />
                </div>
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold">Suggested guardrails</h3>
                  <ChipGroup
                    items={AGENTS_PRESETS.guardrails}
                    selectedIds={agents.selectedGuardrails}
                    onToggle={(id) => dispatch({ type: 'TOGGLE_AGENTS_ITEM', field: 'selectedGuardrails', id })}
                  />
                </div>
              </div>
            </AdvancedDisclosure>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2.5">
            <div className="rk-handoff-toolbar" role="toolbar" aria-label="AGENTS.md export actions">
              <div className="flex w-full flex-col gap-2">
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="rk-nums font-medium text-[var(--text-primary)]">
                    {isExactMode ? '' : '~'}{formatTokenCount(tokenWeight)} tok
                  </span>
                  <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--progress-bar-track)]" aria-hidden="true">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${Math.min(100, Math.round((tokenWeight / 1600) * 100))}%`, backgroundColor: weightStatus.color }}
                    />
                  </span>
                  <span className="text-[var(--text-muted)]">{weightStatus.label}</span>
                </div>
                <div className="flex min-w-0 flex-nowrap items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="rk-transition inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] px-2 py-1.5 text-[11px] font-medium whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 shrink-0 text-[var(--ok-text)]" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />}
                    <span>{copied ? 'Copied' : 'Copy AGENTS.md'}</span>
                  </button>
                  <SaveToFolderButton filename="AGENTS.md" content={previewText} compact />
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="rk-cta rk-transition inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Download AGENTS.md</span>
                  </button>
                </div>
              </div>
            </div>
            {notice && <p role="status" className="px-1 text-xs text-[var(--text-muted)]">{notice}</p>}
            {showDiff && diffResult ? (
              <section className="flex min-h-[260px] flex-1 flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-code)]" aria-label="Diff against existing AGENTS.md">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3.5 py-2 text-xs">
                  <span className="font-medium">
                    Existing vs Generated draft{' '}
                    <span className="text-[var(--ok-text)]">+{diffResult.added}</span>{' '}
                    <span className="text-[var(--err-text)]">-{diffResult.removed}</span>
                  </span>
                  <button
                    type="button"
                    className="rk-dna-button"
                    onClick={() => {
                      const additions = diffResult.rows.filter((r) => r.type === 'add' && r.text.trim()).map((r) => r.text);
                      if (additions.length) {
                        setExistingEdit(`${effectiveExisting.trimEnd()}\n\n${additions.join('\n')}\n`);
                        dispatch({ type: 'UPDATE_PACKER', patch: { agentsMdSource: 'existing' } });
                        setNotice(`Appended ${additions.length} new line(s) to existing AGENTS.md draft.`);
                      }
                    }}
                  >
                    Append new lines
                  </button>
                </div>
                <div className="rk-scroll min-h-0 flex-1 overflow-auto p-3 font-mono-code text-[11px] leading-relaxed">
                  {diffResult.rows.map((row, idx) => (
                    <div
                      key={idx}
                      className={`whitespace-pre-wrap px-2 py-0.5 ${
                        row.type === 'add'
                          ? 'bg-[var(--ok-bg)] text-[var(--ok-text)]'
                          : row.type === 'remove'
                            ? 'bg-[var(--err-bg)] text-[var(--err-text)]'
                            : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {row.type === 'add' ? '+ ' : row.type === 'remove' ? '- ' : '  '}{row.text}
                    </div>
                  ))}
                  {diffResult.truncated && <p className="mt-2 text-[var(--text-muted)]">Diff truncated at 400 lines.</p>}
                </div>
              </section>
            ) : (
              <MarkdownPreview
                title={usingExisting ? (detectedMeta.existingAgentsPath || 'AGENTS.md') : 'AGENTS.md'}
                content={previewText}
                tokenCounter={activeTokenCounter}
                isExactTokens={isExactMode}
              />
            )}
          </div>
        </SplitWorkspace>
      </div>
    </div>
  );
}
