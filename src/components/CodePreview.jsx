import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ListOrdered,
  Search,
  WrapText,
  X,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { copyToClipboard } from '../core/download.js';
import { findPreviewMatches } from '../core/previewSearch.js';
import { estimateTokens, formatTokenCount } from '../core/tokenEstimator.js';

function renderLineSegments(line, lineIndex, matches, activeMatch) {
  const lineMatches = matches.get(lineIndex) || [];
  if (lineMatches.length === 0) return line;

  const segments = [];
  let cursor = 0;
  for (const match of lineMatches) {
    if (match.start > cursor) segments.push(line.slice(cursor, match.start));
    segments.push(
      <mark
        key={`match-${match.matchIndex}`}
        data-match-index={match.matchIndex}
        className={
          match.matchIndex === activeMatch
            ? 'rounded-sm bg-[var(--warn-solid-bg)] text-[var(--warn-solid-text)]'
            : 'rounded-sm bg-[var(--accent-soft)] text-[var(--accent-text)]'
        }
      >
        {line.slice(match.start, match.end)}
      </mark>,
    );
    cursor = match.end;
  }
  if (cursor < line.length) segments.push(line.slice(cursor));
  return segments;
}

function renderSearchResults(content, lines, matches, activeMatch) {
  const offsets = [];
  let offset = 0;
  for (const line of lines) {
    offsets.push(offset);
    offset += line.length + 1;
  }

  const parts = [];
  let cursor = 0;
  matches.forEach((match, index) => {
    const start = offsets[match.lineIndex] + match.start;
    const end = offsets[match.lineIndex] + match.end;
    parts.push(content.slice(cursor, start));
    parts.push(
      <mark
        key={`match-${index}`}
        data-match-index={index}
        className={index === activeMatch
          ? 'rounded-sm bg-[var(--warn-solid-bg)] text-[var(--warn-solid-text)]'
          : 'rounded-sm bg-[var(--accent-soft)] text-[var(--accent-text)]'}
      >
        {content.slice(start, end)}
      </mark>,
    );
    cursor = end;
  });
  parts.push(content.slice(cursor));
  return parts;
}

export default function CodePreview({
  title = 'Output Preview',
  content = '',
  emptyMessage = 'Nothing to preview yet.',
  showCopy = true,
  tokenCounter = estimateTokens,
  isExactTokens = false,
  wrapLines: defaultWrapLines = false,
  leadingControls = null,
  trailingControls = null,
  className = '',
}) {
  const [copied, setCopied] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [activeMatch, setActiveMatch] = useState(0);
  const [lineNumbers, setLineNumbers] = useState(false);
  const [wrapLines, setWrapLines] = useState(defaultWrapLines);
  const findId = useId();
  const findInputRef = useRef(null);
  const previewRef = useRef(null);

  const lines = useMemo(() => (content ? content.split('\n') : []), [content]);
  const matches = useMemo(() => findPreviewMatches(lines, findQuery), [lines, findQuery]);
  const currentMatch = Math.min(activeMatch, Math.max(0, matches.length - 1));
  const matchesByLine = useMemo(() => {
    const grouped = new Map();
    matches.forEach((match, matchIndex) => {
      const current = grouped.get(match.lineIndex) || [];
      current.push({ ...match, matchIndex });
      grouped.set(match.lineIndex, current);
    });
    return grouped;
  }, [matches]);
  const lineCount = lines.length;
  const charCount = content.length;
  const tokenCount = useMemo(() => tokenCounter(content), [tokenCounter, content]);

  useEffect(() => {
    if (findOpen) findInputRef.current?.focus();
  }, [findOpen]);

  useEffect(() => {
    if (matches.length > 0) {
      previewRef.current?.querySelector(`[data-match-index="${currentMatch}"]`)
        ?.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  }, [currentMatch, matches]);

  function handleFindKeyDown(event) {
    if (event.key === 'Enter' && matches.length > 0) {
      event.preventDefault();
      setActiveMatch((current) =>
        event.shiftKey
          ? (current - 1 + matches.length) % matches.length
          : (current + 1) % matches.length,
      );
    }
    if (event.key === 'Escape') {
      setFindOpen(false);
      setFindQuery('');
      previewRef.current?.focus();
    }
  }

  async function handleCopy() {
    if (!content) return;
    const res = await copyToClipboard(content);
    if (res.ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  function renderPreviewLines() {
    return lines.map((line, lineIndex) => {
      const lineMatches = matchesByLine.get(lineIndex) || [];
      const hasLineMatch = lineMatches.length > 0;
      const rendered = hasLineMatch
        ? renderLineSegments(line, lineIndex, matchesByLine, currentMatch)
        : line;

      return (
        <span
          key={`line-${lineIndex}`}
          className={`block min-h-[1.5em] ${wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}
        >
          {lineNumbers && (
            <span
              aria-hidden="true"
              className="mr-4 inline-block w-10 select-none text-right text-[var(--text-muted)]"
            >
              {lineIndex + 1}
            </span>
          )}
          {rendered}
        </span>
      );
    });
  }

  const hasSearch = findQuery.trim().length > 0;
  const activeMatchLabel = matches.length >= 2000
    ? `${currentMatch + 1} of 2,000 (limit)`
    : matches.length > 0 ? `${currentMatch + 1} of ${matches.length}` : '0 matches';

  return (
    <div
      className={`flex min-h-[260px] flex-1 flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-code)] ${className}`}
    >
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2">
        <div className="flex shrink-0 items-center gap-2">
          {leadingControls}
          <span className="whitespace-nowrap text-xs font-medium text-[var(--text-primary)]">{title}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <div className="rk-nums flex shrink-0 items-center gap-1.5 text-[11px] whitespace-nowrap text-[var(--text-muted)]">
            <span>{lineCount.toLocaleString()} lines</span>
            <span className="hidden 2xl:inline" aria-hidden="true">·</span>
            <span className="hidden 2xl:inline">{charCount.toLocaleString()} chars</span>
            <span aria-hidden="true">·</span>
            <span
              className="font-medium text-[var(--text-primary)]"
              aria-label={`${isExactTokens ? 'Exact' : 'Estimated'} token count: ${formatTokenCount(tokenCount)}`}
            >
              {isExactTokens ? '' : '~'}{formatTokenCount(tokenCount)} tok
            </span>
          </div>
          <div className="flex shrink-0 flex-nowrap items-center gap-1">
            <button
              type="button"
              aria-label={findOpen ? 'Close find in preview' : 'Find in preview'}
              aria-pressed={findOpen}
              title="Find in preview"
              onClick={() => {
                setFindOpen((open) => !open);
                if (findOpen) setFindQuery('');
              }}
              className="rk-transition inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-1 text-[11px] whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Search className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Find</span>
            </button>
            <button
              type="button"
              aria-pressed={wrapLines}
              aria-label={wrapLines ? 'Disable line wrapping' : 'Wrap long lines'}
              title={wrapLines ? 'Disable line wrapping' : 'Wrap long lines'}
              onClick={() => setWrapLines((value) => !value)}
              className="rk-transition inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-1 text-[11px] whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <WrapText className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Wrap</span>
            </button>
            <button
              type="button"
              aria-pressed={lineNumbers}
              aria-label={lineNumbers ? 'Hide line numbers' : 'Show line numbers'}
              title={lineNumbers ? 'Hide line numbers' : 'Show line numbers'}
              onClick={() => setLineNumbers((value) => !value)}
              className="rk-transition inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1.5 py-1 text-[11px] whitespace-nowrap text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ListOrdered className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Lines</span>
            </button>
            {trailingControls}
            {showCopy && (
              <button
                type="button"
                onClick={handleCopy}
                disabled={!content}
                aria-live="polite"
                className="rk-transition inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] px-1.5 py-1 text-[11px] font-medium whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 shrink-0 text-[var(--ok-text)]" aria-hidden="true" />
                    <span className="text-[var(--ok-text)]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            )}
          </div>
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
            onChange={(event) => {
              setFindQuery(event.target.value);
              setActiveMatch(0);
            }}
            onKeyDown={handleFindKeyDown}
            placeholder="Find in output…"
            className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
          <span className="rk-nums min-w-[72px] text-xs text-[var(--text-muted)]" role="status" aria-live="polite">
            {hasSearch ? activeMatchLabel : 'Type to search'}
          </span>
          <button
            type="button"
            disabled={matches.length === 0}
            aria-label="Previous match"
            title="Previous match (Shift+Enter)"
            onClick={() => setActiveMatch((current) => (current - 1 + matches.length) % matches.length)}
            className="rk-transition rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={matches.length === 0}
            aria-label="Next match"
            title="Next match (Enter)"
            onClick={() => setActiveMatch((current) => (current + 1) % matches.length)}
            className="rk-transition rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Clear preview search"
            title="Clear search"
            onClick={() => {
              setFindQuery('');
              findInputRef.current?.focus();
            }}
            className="rk-transition rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {content ? (
        <pre
          ref={previewRef}
          tabIndex={0}
          aria-label={`${title} source text`}
          className={`rk-scroll font-mono-code min-h-0 flex-1 overflow-auto bg-[var(--bg-code)] p-4 text-xs leading-relaxed text-[var(--text-secondary)] ${
            wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
          }`}
        >
          {lineNumbers
            ? renderPreviewLines()
            : matches.length > 0
              ? renderSearchResults(content, lines, matches, currentMatch)
              : content}
        </pre>
      ) : (
        <div className="flex min-h-[180px] flex-1 items-center justify-center bg-[var(--bg-code)] p-6 text-center text-xs text-[var(--text-muted)]">
          {emptyMessage}
        </div>
      )}
    </div>
  );
}
