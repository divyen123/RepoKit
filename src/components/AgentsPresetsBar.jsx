import { BookmarkPlus, Download, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { downloadTextFile } from '../core/download.js';
import {
  exportAgentPresetsJson,
  mergeAgentPresets,
  parseAgentPresetsJson,
  sanitizeAgentPreset,
} from '../core/presetIO.js';

export default function AgentsPresetsBar() {
  const { state, dispatch } = useWorkspace();
  const [nameDraft, setNameDraft] = useState('');
  const [notice, setNotice] = useState(null);
  const fileInputRef = useRef(null);

  const savedPresets = state.agentPresets || [];

  function flash(kind, text) {
    setNotice({ kind, text });
    setTimeout(() => setNotice(null), 2800);
  }

  function handleSaveCurrent(event) {
    event.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    const preset = sanitizeAgentPreset({
      name: trimmed,
      ...state.agents,
    });
    if (!preset) return;
    const next = mergeAgentPresets(savedPresets, [preset]);
    dispatch({ type: 'SET_AGENT_PRESETS', presets: next });
    setNameDraft('');
    flash('ok', `Saved preset "${preset.name}".`);
  }

  function handleApply(preset) {
    const validScriptSet = new Set((state.detectedMeta.scripts || []).map((s) => s.name));
    dispatch({
      type: 'UPDATE_AGENTS',
      patch: {
        selectedStacks: preset.selectedStacks,
        selectedScriptNames: preset.selectedScriptNames.filter((n) => validScriptSet.has(n)),
        selectedRules: preset.selectedRules,
        selectedGuardrails: preset.selectedGuardrails,
        customCommands: preset.customCommands,
        customNotes: preset.customNotes,
      },
    });
    dispatch({ type: 'UPDATE_PACKER', patch: { agentsMdSource: 'generated' } });
    flash('ok', `Loaded "${preset.name}".`);
  }

  function handleDelete(id, name) {
    dispatch({
      type: 'SET_AGENT_PRESETS',
      presets: savedPresets.filter((p) => p.id !== id),
    });
    flash('info', `Deleted "${name}".`);
  }

  function handleExport() {
    if (savedPresets.length === 0) return;
    downloadTextFile(
      'repokit-agent-presets.json',
      `${exportAgentPresetsJson(savedPresets)}\n`,
      'application/json;charset=utf-8',
    );
    flash('ok', `Exported ${savedPresets.length} preset(s).`);
  }

  async function handleImportChange(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseAgentPresetsJson(text);
      if (parsed.error) {
        flash('error', parsed.error);
        return;
      }
      const next = mergeAgentPresets(savedPresets, parsed.presets);
      dispatch({ type: 'SET_AGENT_PRESETS', presets: next });
      flash('ok', `Imported ${parsed.presets.length} preset(s).`);
    } catch {
      flash('error', 'Could not read preset file.');
    }
  }

  return (
    <section
      aria-label="Saved AGENTS.md presets"
      className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">Rule Presets</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Reuse your favorite stack and guardrail combinations across repos.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportChange}
            className="hidden"
            aria-label="Import AGENTS.md presets JSON"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rk-transition inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Upload className="h-3 w-3" aria-hidden="true" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={savedPresets.length === 0}
            className="rk-transition inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download className="h-3 w-3" aria-hidden="true" />
            <span>Export</span>
          </button>
        </div>
      </div>

      <form onSubmit={handleSaveCurrent} className="flex items-center gap-2">
        <input
          type="text"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          placeholder="Name current setup (e.g. React SPA)"
          maxLength={60}
          aria-label="New preset name"
          className="rk-transition min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)]"
        />
        <button
          type="submit"
          disabled={!nameDraft.trim()}
          className="rk-transition inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--accent-text)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save</span>
        </button>
      </form>

      {savedPresets.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {savedPresets.map((preset) => (
            <div
              key={preset.id}
              className="inline-flex items-center overflow-hidden rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)] text-xs"
            >
              <button
                type="button"
                onClick={() => handleApply(preset)}
                title={`Apply "${preset.name}" preset`}
                className="rk-transition px-2.5 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                {preset.name}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(preset.id, preset.name)}
                aria-label={`Delete preset ${preset.name}`}
                className="rk-transition border-l border-[var(--border-subtle)] px-1.5 py-1 text-[var(--text-muted)] hover:bg-[var(--err-bg)] hover:text-[var(--err-text)]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      {notice && (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`text-xs font-medium ${
            notice.kind === 'error'
              ? 'text-[var(--err-text)]'
              : notice.kind === 'ok'
                ? 'text-[var(--ok-text)]'
                : 'text-[var(--text-muted)]'
          }`}
        >
          {notice.text}
        </p>
      )}
    </section>
  );
}
