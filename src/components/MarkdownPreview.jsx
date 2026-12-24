import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Maximize2,
  Minimize2,
  Search,
  WrapText,
  X,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { copyToClipboard } from '../core/download.js';
import { parseInlineTokens, parseMarkdownBlocks } from '../core/handoff/markdown.js';
import { findPreviewMatches } from '../core/previewSearch.js';
import { estimateTokens, formatTokenCount } from '../core/tokenEstimator.js';
import CodePreview from './CodePreview.jsx';

function highlightString(text, needle, matchCounter, activeMatch) {
  if (!needle) return text;
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const parts = [];
  let cursor = 0;
  let pos = lowerText.indexOf(lowerNeedle, cursor);
  while (pos !== -1) {
    if (pos > cursor) parts.push(text.slice(cursor, pos));
    const idx = matchCounter.value++;
    parts.push(
      <mark
        key={`md-m-${idx}`}
        data-match-index={idx}
        className={
          idx === activeMatch
            ? 'rounded-sm bg-[var(--warn-solid-bg)] text-[var(--warn-solid-text)]'
            : 'rounded-sm bg-[var(--accent-soft)] text-[var(--accent-text)]'
        }
      >
        {text.slice(pos, pos + needle.length)}
      </mark>,
    );
    cursor = pos + needle.length;
    pos = lowerText.indexOf(lowerNeedle, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.length ? parts : text;
}

function renderInline(text, needle, matchCounter, activeMatch) {
  const tokens = parseInlineTokens(text);
  return tokens.map((tok, i) => {
    switch (tok.type) {
      case 'code':
        return (
          <code key={i} className="rk-md-code">
            {highlightString(tok.value, needle, matchCounter, activeMatch)}
          </code>
        );
      case 'strong':
        return <strong key={i}>{highlightString(tok.value, needle, matchCounter, activeMatch)}</strong>;
      case 'em':
        return <em key={i}>{highlightString(tok.value, needle, matchCounter, activeMatch)}</em>;
      case 'del':
        return <del key={i}>{highlightString(tok.value, needle, matchCounter, activeMatch)}</del>;
      case 'image-omitted':
        return (
          <span key={i} className="rk-md-omitted" title="External images are not loaded automatically">
            [Image omitted: {tok.alt}]
          </span>
        );
      case 'link':
        return (
          <span
            key={i}
            className="rk-md-link"
            title={tok.href ? `Link target (not auto-loaded): ${tok.href}` : 'Unsafe link target stripped'}
          >
            {highlightString(tok.text, needle, matchCounter, activeMatch)}
          </span>
        );
      default:
        return <span key={i}>{highlightString(tok.value, needle, matchCounter, activeMatch)}</span>;
    }
  });
}

function RenderedMarkdown({ content, query, activeMatch, wrapLines, containerRef, isFullscreen }) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);
  const needle = query.trim();
  const matchCounter = { value: 0 };

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      aria-label="Rendered Markdown preview"
      className="rk-scroll rk-md-body min-h-0 flex-1 overflow-auto p-4 sm:p-5"
    >
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          const level = Math.min(6, Math.max(1, block.level + (isFullscreen ? 0 : 1)));
          const Tag = `h${level}`;
          return <Tag key={index} className={`rk-md-h${Math.min(6, block.level)}`}>{renderInline(block.text, needle, matchCounter, activeMatch)}</Tag>;
        }
        if (block.type === 'code') {
          return (
            <pre key={index} className={`rk-md-pre ${wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre overflow-x-auto'}`}>
              <code>{highlightString(block.value, needle, matchCounter, activeMatch)}</code>
            </pre>
          );
        }
        if (block.type === 'hr') {
          return <hr key={index} className="rk-md-hr" />;
        }
        if (block.type === 'blockquote') {
          return <blockquote key={index} className="rk-md-quote">{renderInline(block.text, needle, matchCounter, activeMatch)}</blockquote>;
        }
        if (block.type === 'table') {
          return (
            <div key={index} className="rk-md-table-wrap">
              <table className="rk-md-table">
                <thead>
                  <tr>
                    {block.headers.map((h, ci) => (
                      <th key={ci} scope="col">{renderInline(h, needle, matchCounter, activeMatch)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci}>{renderInline(cell, needle, matchCounter, activeMatch)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag key={index} className={block.ordered ? 'rk-md-ol' : 'rk-md-ul'}>
              {block.items.map((item, li) => (
                <li key={li} style={item.indent ? { marginInlineStart: `${Math.min(item.indent, 4) * 16}px` } : undefined}>
                  {item.checked !== null && (
                    <span className={`rk-md-check ${item.checked ? 'is-checked' : ''}`} aria-label={item.checked ? 'Checked' : 'Unchecked'}>
                      {item.checked ? '✓' : '○'}
                    </span>
                  )}
                  <span>{renderInline(item.text, needle, matchCounter, activeMatch)}</span>
                </li>
              ))}
            </ListTag>
          );
        }
        return <p key={index}>{renderInline(block.text, needle, matchCounter, activeMatch)}</p>;
      })}
    </div>
  );
}

function PreviewBody({
  title,
  content,
  mode,
  setMode,
  wrapLines,
  setWrapLines,
  tokenCounter,
  isExactTokens,
  isFullscreen,
  onToggleFullscreen,
  showCopy = false,
}) {
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [activeMatch, setActiveMatch] = useState(0);
  const [copied, setCopied] = useState(false);
  const findId = useId();
  const findInputRef = useRef(null);
  const renderedRef = useRef(null);

  const lines = useMemo(() => (content ? content.split('\n') : []), [content]);
  const matches = useMemo(() => (mode === 'rendered' ? findPreviewMatches(lines, findQuery) : []), [mode, lines, findQuery]);
  const currentMatch = Math.min(activeMatch, Math.max(0, matches.length - 1));
  const tokenCount = useMemo(() => tokenCounter(content), [tokenCounter, content]);

  useEffect(() => {
    if (findOpen && mode === 'rendered') findInputRef.current?.focus();
  }, [findOpen, mode]);

  useEffect(() => {
    if (mode === 'rendered' && matches.length > 0) {
      renderedRef.current?.querySelector(`[data-match-index="${currentMatch}"]`)
        ?.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  }, [mode, currentMatch, matches]);

  async function handleCopy() {
    if (!content) return;
    const res = await copyToClipboard(content);
    if (res.ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  const modeSwitch = (
    <div className="rk-preview-switch" role="group" aria-label="Preview mode">
      <button type="button" aria-pressed={mode === 'rendered'} onClick={() => setMode('rendered')}>
        Rendered
      </button>
      <button type="button" aria-pressed={mode === 'raw'} onClick={() => setMode('raw')}>
        Raw
      </button>
    </div>
  );

  const fullscreenButton = (
    <button
      type="button"
      onClick={onToggleFullscreen}
      aria-label={isFullscreen ? 'Exit fullscreen preview' : 'Open fullscreen preview'}
      title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen preview'}
      className="rk-transition inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
    >
      {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />}
      <span className="hidden sm:inline">{isFullscreen ? 'Exit' : 'Expand'}</span>
    </button>
  );

  if (mode === 'raw') {
    return (
      <CodePreview
        title={title}
        content={content}
        emptyMessage="No handoff content yet."
        showCopy={showCopy}
        tokenCounter={tokenCounter}
        isExactTokens={isExactTokens}
        wrapLines={wrapLines}
        leadingControls={modeSwitch}
        trailingControls={fullscreenButton}
        className={isFullscreen ? 'h-full' : ''}
      />
    );
  }

  const hasSearch = findQuery.trim().length > 0;
  const activeMatchLabel = matches.length >= 2000
    ? `${currentMatch + 1} of 2,000`
    : matches.length > 0 ? `${currentMatch + 1} of ${matches.length}` : '0 matches';

  return (
    <div className={`flex min-h-[260px] flex-1 flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-code)] ${isFullscreen ? 'h-full' : ''}`}>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {modeSwitch}
          <span className="text-xs font-medium text-[var(--text-primary)]">{title}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rk-nums flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <span>{lines.length.toLocaleString()} lines</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-[var(--text-primary)]">
              {isExactTokens ? '' : '~'}{formatTokenCount(tokenCount)} tok
            </span>
          </div>
          <button
            type="button"
            aria-label={findOpen ? 'Close find in preview' : 'Find in preview'}
            aria-pressed={findOpen}
            title="Find in preview"
            onClick={() => {
              setFindOpen((open) => !open);
              if (findOpen) setFindQuery('');
            }}
            className="rk-transition inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Find</span>
          </button>
          <button
            type="button"
            aria-pressed={wrapLines}
            aria-label={wrapLines ? 'Disable line wrapping' : 'Wrap long lines'}
            title={wrapLines ? 'Disable line wrapping' : 'Wrap long lines'}
            onClick={() => setWrapLines((v) => !v)}
            className="rk-transition inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <WrapText className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Wrap</span>
          </button>
          {fullscreenButton}
          {showCopy && (
            <button
              type="button"
              onClick={handleCopy}
              disabled={!content}
              className="rk-transition inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[var(--ok-text)]" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          )}
        </div>
      </div>

      {findOpen && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3.5 py-2">
          <label className="sr-only" htmlFor={findId}>Find text in preview</label>
          <input
            id={findId}
            ref={findInputRef}
            type="search"
            value={findQuery}
            onChange={(e) => { setFindQuery(e.target.value); setActiveMatch(0); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length > 0) {
                e.preventDefault();
                setActiveMatch((cur) => e.shiftKey ? (cur - 1 + matches.length) % matches.length : (cur + 1) % matches.length);
              }
              if (e.key === 'Escape') {
                setFindOpen(false);
                setFindQuery('');
              }
            }}
            placeholder="Find in preview…"
            className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
          <span className="rk-nums min-w-[68px] text-xs text-[var(--text-muted)]" role="status" aria-live="polite">
            {hasSearch ? activeMatchLabel : 'Type to search'}
          </span>
          <button
            type="button"
            disabled={matches.length === 0}
            aria-label="Previous match"
            onClick={() => setActiveMatch((cur) => (cur - 1 + matches.length) % matches.length)}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={matches.length === 0}
            aria-label="Next match"
            onClick={() => setActiveMatch((cur) => (cur + 1) % matches.length)}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Clear preview search"
            onClick={() => { setFindQuery(''); findInputRef.current?.focus(); }}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {content ? (
        <RenderedMarkdown
          content={content}
          query={findQuery}
          activeMatch={currentMatch}
          wrapLines={wrapLines}
          containerRef={renderedRef}
          isFullscreen={isFullscreen}
        />
      ) : (
        <div className="flex min-h-[180px] flex-1 items-center justify-center p-6 text-center text-xs text-[var(--text-muted)]">
          No handoff content yet.
        </div>
      )}
    </div>
  );
}

export default function MarkdownPreview({
  title = 'HANDOFF.md',
  content = '',
  tokenCounter = estimateTokens,
  isExactTokens = false,
}) {
  const [mode, setMode] = useState('rendered');
  const [wrapLines, setWrapLines] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (fullscreen && !dialog.open) dialog.showModal();
    else if (!fullscreen && dialog.open) dialog.close();
  }, [fullscreen]);

  return (
    <>
      <PreviewBody
        title={title}
        content={content}
        mode={mode}
        setMode={setMode}
        wrapLines={wrapLines}
        setWrapLines={setWrapLines}
        tokenCounter={tokenCounter}
        isExactTokens={isExactTokens}
        isFullscreen={false}
        onToggleFullscreen={() => setFullscreen(true)}
      />
      <dialog
        ref={dialogRef}
        aria-label={`${title} fullscreen preview`}
        closedby="any"
        onClose={() => setFullscreen(false)}
        className="rk-handoff-fullscreen-dialog"
      >
        {fullscreen && (
          <PreviewBody
            title={title}
            content={content}
            mode={mode}
            setMode={setMode}
            wrapLines={wrapLines}
            setWrapLines={setWrapLines}
            tokenCounter={tokenCounter}
            isExactTokens={isExactTokens}
            isFullscreen
            showCopy
            onToggleFullscreen={() => setFullscreen(false)}
          />
        )}
      </dialog>
    </>
  );
}
