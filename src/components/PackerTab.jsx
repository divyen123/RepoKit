import { ArrowUpRight, Check, Copy, Download, ShieldOff } from 'lucide-react';
import { useRef, useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { copyToClipboard, downloadTextFile } from '../core/download.js';
import { formatTokenCount } from '../core/tokenEstimator.js';
import CodePreview from './CodePreview.jsx';
import RedactionPreviewDialog from './RedactionPreviewDialog.jsx';
import RepoSidebar from './RepoSidebar.jsx';
import SpringCheck from './SpringCheck.jsx';
import ResizeHandle from './ResizeHandle.jsx';
import SafetyBanner from './SafetyBanner.jsx';
import TokenBudgetBar from './TokenBudgetBar.jsx';
import { AdvancedDisclosure, ModuleHeader } from './WorkspaceUI.jsx';

export default function PackerTab() {
  const {
    state,
    dispatch,
    promptBundle,
    flaggedCheckedFiles,
    activeTokenCounter,
    isExactMode,
    setUseExactTokenizer,
  } = useWorkspace();
  const [copied, setCopied] = useState(false);
  const [treeWidth, setTreeWidth] = useState(290);
  const [mobilePane, setMobilePane] = useState('files');
  const [redactionOpen, setRedactionOpen] = useState(false);
  const layoutRef = useRef(null);

  const { packer } = state;

  async function handleCopyBundle() {
    if (!promptBundle.text) return;
    const res = await copyToClipboard(promptBundle.text);
    if (res.ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  function handleDownloadBundle() {
    if (!promptBundle.text) return;
    const ext = packer.format === 'markdown' ? 'md' : 'xml';
    const mime = packer.format === 'markdown' ? 'text/markdown;charset=utf-8' : 'application/xml;charset=utf-8';
    const prefix = state.repoName || 'repokit';
    downloadTextFile(`${prefix}-context.${ext}`, promptBundle.text, mime);
  }

  function handleUncheckFlagged() {
    const flaggedSet = new Set(flaggedCheckedFiles.map((f) => f.path));
    dispatch({
      type: 'SET_CHECKED_PATHS',
      paths: state.checkedPaths.filter((p) => !flaggedSet.has(p)),
    });
  }

  const secretItems = [];
  for (const file of flaggedCheckedFiles) {
    if (file.secrets.length === 0) {
      secretItems.push({
        key: `${file.path}-name`,
        content: <span><code className="font-mono-code text-[var(--text-primary)]">{file.path}</code> — Sensitive filename</span>,
      });
      continue;
    }
    const contentHits = file.secrets.filter((s) => s.rule !== 'sensitive-file');
    const hits = contentHits.length > 0 ? contentHits : file.secrets;
    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      secretItems.push({
        key: `${file.path}-${hit.rule}-${hit.line}-${i}`,
        content: (
          <span>
            <code className="font-mono-code text-[var(--text-primary)]">{file.path}</code>{' '}
            <span className="rk-nums font-mono-code font-medium text-[var(--err-text)]">{hit.matchPreview} · L{hit.line}</span>{' '}
            <span className="text-[var(--text-muted)]">— {hit.message}</span>
          </span>
        ),
      });
    }
  }

  return (
    <div className="rk-module-shell">
      <ModuleHeader
        title="Context Packer"
        description="Select repository files and export a clean prompt bundle."
        badge={
          <span className="rk-stack-chip rk-nums">
            {promptBundle.includedCount} files · {isExactMode ? '' : '~'}{formatTokenCount(promptBundle.totalTokens)} tok
            {promptBundle.omittedLines > 0 ? ` · -${promptBundle.omittedLines}L` : ''}
          </span>
        }
        actions={
          <>
            <div className="rk-packer-switch lg:hidden" role="group" aria-label="Packer pane">
              <button type="button" aria-pressed={mobilePane === 'files'} onClick={() => setMobilePane('files')}>Files</button>
              <button type="button" aria-pressed={mobilePane === 'preview'} onClick={() => setMobilePane('preview')}>Preview</button>
            </div>
            <div className="rk-preview-switch" role="group" aria-label="Bundle output format">
              {[{ id: 'xml', label: 'XML' }, { id: 'markdown', label: 'Markdown' }].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={packer.format === opt.id}
                  onClick={() => dispatch({ type: 'UPDATE_PACKER', patch: { format: opt.id } })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleDownloadBundle}
              disabled={!promptBundle.text}
              className="rk-dna-button inline-flex items-center gap-1"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={handleCopyBundle}
              disabled={!promptBundle.text}
              aria-live="polite"
              style={copied ? { backgroundColor: 'var(--ok-solid-bg)', color: 'var(--ok-solid-text)' } : undefined}
              className={`rk-ws-btn inline-flex items-center gap-1.5 ${copied ? '' : 'rk-cta'}`}
            >
              {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy Bundle'}</span>
            </button>
          </>
        }
      />

      <div ref={layoutRef} className="rk-packer-layout">
        <div className="rk-packer-tree" data-visible={mobilePane === 'files'} style={{ width: `${treeWidth}px` }}>
          <RepoSidebar width={treeWidth} embedded />
        </div>
        <ResizeHandle
          label="Resize repository files panel"
          value={treeWidth}
          min={220}
          max={460}
          step={20}
          onChange={setTreeWidth}
          valueFromPointer={(clientX) => clientX - (layoutRef.current?.getBoundingClientRect().left || 0)}
          className="rk-sidebar-handle"
        />

        <div className="rk-packer-main" data-visible={mobilePane === 'preview'}>
          <div className="rk-module-body rk-scroll">
            {flaggedCheckedFiles.length > 0 && (
              <SafetyBanner
                severity={packer.maskSecretsInOutput ? 'info' : 'high'}
                collapsible
                defaultOpen={!packer.maskSecretsInOutput}
                title={
                  packer.maskSecretsInOutput
                    ? `Secrets masked in output (${promptBundle.redactedCount} redacted)`
                    : `${flaggedCheckedFiles.length} selected file(s) may contain secrets`
                }
                items={secretItems}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={handleUncheckFlagged}
                      className="rk-dna-button inline-flex items-center gap-1"
                    >
                      <ShieldOff className="h-3 w-3 text-[var(--err-text)]" aria-hidden="true" />
                      <span>Uncheck Flagged</span>
                    </button>
                    {packer.maskSecretsInOutput && promptBundle.redactedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setRedactionOpen(true)}
                        className="rk-dna-button"
                      >
                        Preview redactions ({promptBundle.redactedCount})
                      </button>
                    )}
                    {!packer.maskSecretsInOutput && (
                      <button
                        type="button"
                        onClick={() => dispatch({ type: 'UPDATE_PACKER', patch: { maskSecretsInOutput: true } })}
                        className="rk-ws-btn"
                        style={{ backgroundColor: 'var(--err-solid-bg)', color: 'var(--err-solid-text)' }}
                      >
                        Mask in Output
                      </button>
                    )}
                  </>
                }
              />
            )}

            {promptBundle.warnings.length > 0 && (
              <SafetyBanner
                severity="medium"
                compact
                title="XML delimiter notice"
                items={promptBundle.warnings}
                actions={
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'UPDATE_PACKER', patch: { format: 'markdown' } })}
                    className="rk-dna-button"
                  >
                    Switch to Markdown
                  </button>
                }
              />
            )}

            <CodePreview
              title={`Preview · ${promptBundle.includedCount} file${promptBundle.includedCount === 1 ? '' : 's'} (${packer.format.toUpperCase()})`}
              content={promptBundle.text}
              tokenCounter={activeTokenCounter}
              isExactTokens={isExactMode}
              showCopy={false}
              emptyMessage="Check files in the tree (or include AGENTS.md) to build your prompt bundle."
            />

            <AdvancedDisclosure
              title="Advanced Options"
              hint="Token budget, comment stripping, AGENTS.md & tokenizer"
              onReset={() => dispatch({
                type: 'UPDATE_PACKER',
                patch: {
                  stripComments: false,
                  prependAgentsMd: true,
                  maskSecretsInOutput: false,
                  skeletonMode: false,
                  cacheFriendlyOrder: false,
                  targetBudget: 32000,
                },
              })}
            >
              <div className="space-y-3">
                <TokenBudgetBar totalTokens={promptBundle.totalTokens} />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rk-handoff-check rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-2">
                    <SpringCheck
                      checked={packer.stripComments}
                      onChange={(next) => dispatch({ type: 'UPDATE_PACKER', patch: { stripComments: next } })}
                      label="Strip comments"
                      boxSize={16}
                      boxRadius={5}
                      fontSize={12}
                      rowHeight={20}
                      color="var(--text-secondary)"
                    />
                  </div>
                  <div className="rk-handoff-check justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-2">
                    <SpringCheck
                      checked={packer.prependAgentsMd}
                      onChange={(next) => dispatch({ type: 'UPDATE_PACKER', patch: { prependAgentsMd: next } })}
                      label={<span>Include <code className="font-mono-code">AGENTS.md</code></span>}
                      boxSize={16}
                      boxRadius={5}
                      fontSize={12}
                      rowHeight={20}
                      color="var(--text-secondary)"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        dispatch({ type: 'SET_ACTIVE_TAB', tab: 'agents' });
                      }}
                      className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                    >
                      <span>Edit</span>
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="rk-handoff-check rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-2">
                    <SpringCheck
                      checked={packer.maskSecretsInOutput}
                      onChange={(next) => dispatch({ type: 'UPDATE_PACKER', patch: { maskSecretsInOutput: next } })}
                      label="Mask secrets in output"
                      boxSize={16}
                      boxRadius={5}
                      fontSize={12}
                      rowHeight={20}
                      color="var(--text-secondary)"
                    />
                  </div>
                  <div className="rk-handoff-check rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-2">
                    <SpringCheck
                      checked={Boolean(packer.useExactTokenizer)}
                      disabled={state.exactTokenizerStatus === 'loading'}
                      onChange={(next) => setUseExactTokenizer(next)}
                      label={state.exactTokenizerStatus === 'loading' ? 'Loading tokenizer…' : 'Exact tokens (cl100k_base)'}
                      boxSize={16}
                      boxRadius={5}
                      fontSize={12}
                      rowHeight={20}
                      color="var(--text-secondary)"
                    />
                  </div>
                  <div className="rk-handoff-check rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-2">
                    <SpringCheck
                      checked={Boolean(packer.skeletonMode)}
                      onChange={(next) => dispatch({ type: 'UPDATE_PACKER', patch: { skeletonMode: next } })}
                      label="Skeleton mode (signatures only)"
                      boxSize={16}
                      boxRadius={5}
                      fontSize={12}
                      rowHeight={20}
                      color="var(--text-secondary)"
                    />
                  </div>
                  <div className="rk-handoff-check rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-2">
                    <SpringCheck
                      checked={Boolean(packer.cacheFriendlyOrder)}
                      onChange={(next) => dispatch({ type: 'UPDATE_PACKER', patch: { cacheFriendlyOrder: next } })}
                      label="Cache-friendly order (static first)"
                      boxSize={16}
                      boxRadius={5}
                      fontSize={12}
                      rowHeight={20}
                      color="var(--text-secondary)"
                    />
                  </div>
                </div>
              </div>
            </AdvancedDisclosure>
          </div>
        </div>
      </div>

      <RedactionPreviewDialog
        open={redactionOpen}
        changes={promptBundle.redactionPreview || []}
        totalCount={promptBundle.redactedCount || 0}
        onClose={() => setRedactionOpen(false)}
      />
    </div>
  );
}
