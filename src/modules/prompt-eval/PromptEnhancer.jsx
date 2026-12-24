import {
  ArrowRight,
  Check,
  Copy,
  Download,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import SpringCheck from '../../components/SpringCheck.jsx';
import { diffLines } from '../../core/diff.js';
import { copyToClipboard, downloadTextFile } from '../../core/download.js';
import { enhancePrompt, SAMPLE_VERBOSE_PROMPT } from '../../core/promptEnhancer.js';

const PRESETS = [
  { id: 'balanced', label: 'Balanced', hint: 'Trim filler & duplicates safely' },
  { id: 'aggressive', label: 'Aggressive', hint: 'Minimum tokens' },
  { id: 'structured', label: 'Structured', hint: 'Compact labeled sections' },
];

export default function PromptEnhancer({ onSendToEditor }) {
  const [input, setInput] = useState(SAMPLE_VERBOSE_PROMPT);
  const [preset, setPreset] = useState('balanced');
  const [trimFiller, setTrimFiller] = useState(true);
  const [compactLines, setCompactLines] = useState(true);
  const [viewMode, setViewMode] = useState('enhanced');
  const [copied, setCopied] = useState(false);

  const result = useMemo(
    () => enhancePrompt(input, { preset, trimFiller, compactLines }),
    [input, preset, trimFiller, compactLines],
  );

  const diff = useMemo(
    () => (viewMode === 'diff' ? diffLines(input, result.enhanced) : { rows: [], added: 0, removed: 0 }),
    [viewMode, input, result.enhanced],
  );

  const maxTokens = Math.max(1, result.originalTokens, result.enhancedTokens);

  async function handleCopy() {
    if (!result.enhanced) return;
    const res = await copyToClipboard(result.enhanced);
    if (res.ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  }

  function handleDownload() {
    if (!result.enhanced) return;
    downloadTextFile('enhanced-prompt.md', `${result.enhanced}\n`, 'text/markdown;charset=utf-8');
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-base)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-3 lg:flex-nowrap">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
            <h1 className="text-sm font-semibold text-[var(--text-primary)]">Enhance My Prompt</h1>
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
              Local · Zero API Cost
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
            Paste any prompt to trim filler, deduplicate rules, protect code/variables, and lower token usage before exporting.
          </p>
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          <button
            type="button"
            onClick={() => setInput(SAMPLE_VERBOSE_PROMPT)}
            className="rk-dna-button inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Demo Prompt
          </button>
          <button
            type="button"
            onClick={() => setInput('')}
            disabled={!input}
            className="rk-dna-button inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Clear
          </button>
        </div>
      </div>

      {/* Both text cards share their two rows (title, text), so the boxes line up even when the buttons wrap. */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-auto p-5 md:grid-cols-2 md:grid-rows-[auto_minmax(260px,1fr)_auto]">
        <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 md:row-span-2 md:grid md:grid-rows-subgrid">
          <div className="flex flex-wrap content-start items-center justify-between gap-2">
            <h2 className="text-xs font-semibold leading-[30px] text-[var(--text-primary)]">Original Prompt</h2>
            <span className="rk-nums text-[11px] text-[var(--text-muted)]">
              ~{result.originalTokens} tok · {input.length} chars
            </span>
          </div>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Paste your prompt here to enhance and reduce tokens…"
            aria-label="Original prompt to enhance"
            className="min-h-[260px] resize-y rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3 font-mono-code text-xs leading-relaxed text-[var(--text-primary)] outline-none focus:border-[var(--accent)] md:min-h-0 md:resize-none"
          />
        </section>

        <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 md:row-span-2 md:grid md:grid-rows-subgrid">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-xs font-semibold leading-[30px] text-[var(--text-primary)]">Enhanced Prompt</h2>
            <div className="rk-preview-switch" role="group" aria-label="Enhanced prompt view">
              <button type="button" aria-pressed={viewMode === 'enhanced'} onClick={() => setViewMode('enhanced')}>
                Enhanced
              </button>
              <button type="button" aria-pressed={viewMode === 'diff'} onClick={() => setViewMode('diff')}>
                Diff
              </button>
            </div>

            <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
              {onSendToEditor && (
                <button
                  type="button"
                  disabled={!result.enhanced}
                  onClick={() => onSendToEditor(result.enhanced)}
                  className="rk-dna-button inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-1.5 text-[11px] disabled:opacity-45"
                >
                  <span>Send to Editor</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                disabled={!result.enhanced}
                onClick={handleCopy}
                className="rk-dna-button inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-1.5 text-[11px] disabled:opacity-45"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[var(--ok-text)]" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                disabled={!result.enhanced}
                onClick={handleDownload}
                className="rk-cta rk-transition inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Export .md</span>
              </button>
            </div>
          </div>

          {viewMode === 'enhanced' ? (
            <pre
              aria-label="Enhanced prompt output"
              className="min-h-[260px] overflow-auto md:min-h-0 whitespace-pre-wrap break-words rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 font-mono-code text-xs leading-relaxed text-[var(--text-primary)]"
            >
              {result.enhanced || 'Paste a prompt on the left to generate a concise version.'}
            </pre>
          ) : (
            <pre
              aria-label="Prompt enhancement diff"
              className="min-h-[260px] overflow-auto md:min-h-0 whitespace-pre-wrap break-words rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 font-mono-code text-xs leading-relaxed"
            >
              {diff.rows.map((line, i) => (
                <div
                  key={`${line.type}-${i}`}
                  className={
                    line.type === 'add'
                      ? 'text-[var(--ok-text)]'
                      : line.type === 'remove'
                        ? 'text-[var(--err-text)]'
                        : 'text-[var(--text-muted)]'
                  }
                >
                  {line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '}
                  {line.text}
                </div>
              ))}
            </pre>
          )}
        </section>

        <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">Settings</h2>
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-[var(--text-muted)]">Optimization preset</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Optimization preset">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={preset === p.id}
                    title={p.hint}
                    onClick={() => setPreset(p.id)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      preset === p.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <SpringCheck
                checked={trimFiller}
                onChange={setTrimFiller}
                boxSize={16}
                boxRadius={5}
                fontSize={12}
                rowHeight={24}
                color="var(--text-secondary)"
                label="Trim filler & politeness phrases"
              />
              <SpringCheck
                checked={compactLines}
                onChange={setCompactLines}
                boxSize={16}
                boxRadius={5}
                fontSize={12}
                rowHeight={24}
                color="var(--text-secondary)"
                label="Deduplicate bullets & compact whitespace"
              />
            </div>
        </section>

        <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">Token Savings</h2>
          <div className="grid grid-cols-3 gap-2 lg:gap-2.5">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 lg:p-3">
              <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">Before</p>
              <p className="rk-nums mt-0.5 text-sm lg:text-base font-semibold text-[var(--text-primary)]">~{result.originalTokens} tok</p>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 lg:p-3">
              <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">After</p>
              <p className="rk-nums mt-0.5 text-sm lg:text-base font-semibold text-[var(--info-text)]">~{result.enhancedTokens} tok</p>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 lg:p-3">
              <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">Saved</p>
              <p
                className={`rk-nums mt-0.5 text-sm lg:text-base font-semibold ${
                  result.savedTokens > 0
                    ? 'text-[var(--ok-text)]'
                    : result.savedTokens < 0
                      ? 'text-[var(--warn-text)]'
                      : 'text-[var(--text-muted)]'
                }`}
              >
                {result.savedTokens > 0
                  ? `-${result.savedTokens} (${result.savedPercent}%)`
                  : result.savedTokens < 0
                    ? `+${Math.abs(result.savedTokens)}`
                    : '0 (0%)'}
              </p>
            </div>
          </div>

          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="w-12 text-[var(--text-muted)]">Before</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                <div className="h-full rounded-full bg-[var(--text-muted)] opacity-55" style={{ width: `${Math.round((result.originalTokens / maxTokens) * 100)}%` }} />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-12 text-[var(--text-muted)]">After</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                <div className="h-full rounded-full bg-[var(--ok-text)]" style={{ width: `${Math.round((result.enhancedTokens / maxTokens) * 100)}%` }} />
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold text-[var(--text-primary)]">Applied optimizations</h3>
              {result.preservedVars.length > 0 && (
                <span className="text-[10px] text-[var(--text-muted)]">
                  Preserved: {result.preservedVars.map((v) => `{{${v}}}`).join(', ')}
                </span>
              )}
            </div>
            {result.appliedChanges.length > 0 ? (
              <ul className="mt-1.5 space-y-1 text-[11px] text-[var(--text-secondary)]">
                {result.appliedChanges.map((item) => (
                  <li key={item.rule}>• {item.detail}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {result.originalTokens > 0
                  ? 'Already concise — no unnecessary tokens detected.'
                  : 'Waiting for prompt text.'}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
