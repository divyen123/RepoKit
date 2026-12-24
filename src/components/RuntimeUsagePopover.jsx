import { Activity } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes } from '../core/tokenEstimator.js';

function readHeap() {
  const mem = typeof performance !== 'undefined' ? performance.memory : null;
  if (!mem || !Number.isFinite(mem.usedJSHeapSize) || !Number.isFinite(mem.jsHeapSizeLimit) || mem.jsHeapSizeLimit <= 0) {
    return null;
  }
  const usedMb = mem.usedJSHeapSize / (1024 * 1024);
  const limitMb = mem.jsHeapSizeLimit / (1024 * 1024);
  const percent = Math.min(100, Math.round((mem.usedJSHeapSize / mem.jsHeapSizeLimit) * 100));
  return { usedMb, limitMb, percent };
}

function formatMb(mb) {
  return mb >= 100 ? `${Math.round(mb).toLocaleString()} MB` : `${mb.toFixed(1)} MB`;
}

function heapBarColor(percent) {
  if (percent >= 85) return 'var(--budget-red)';
  if (percent >= 60) return 'var(--budget-yellow)';
  return 'var(--budget-green)';
}

export default function RuntimeUsagePopover({
  open,
  onToggle,
  onClose,
  files,
  analysis,
  exactTokenizerStatus,
  containerRef,
  buttonRef,
}) {
  const [snapshot, setSnapshot] = useState({ heap: null, lagMs: null, longTasks: null });
  const lagTimerRef = useRef(0);

  const repoFootprint = useMemo(() => {
    const entries = Object.values(files || {});
    let bytes = 0;
    for (const file of entries) {
      bytes += typeof file.size === 'number' && Number.isFinite(file.size)
        ? file.size
        : (file.content?.length || 0);
    }
    return { count: entries.length, bytes };
  }, [files]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    let longTasks = null;
    let observer = null;

    if (typeof PerformanceObserver !== 'undefined') {
      const supported = PerformanceObserver.supportedEntryTypes || [];
      if (supported.includes('longtask')) {
        longTasks = 0;
        try {
          observer = new PerformanceObserver((list) => {
            longTasks += list.getEntries().length;
          });
          observer.observe({ type: 'longtask', buffered: false });
        } catch {
          longTasks = null;
          observer = null;
        }
      }
    }

    function measure() {
      const scheduledAt = performance.now();
      window.clearTimeout(lagTimerRef.current);
      lagTimerRef.current = window.setTimeout(() => {
        if (cancelled) return;
        const lagMs = Math.max(0, Math.round(performance.now() - scheduledAt));
        setSnapshot({
          heap: readHeap(),
          lagMs,
          longTasks,
        });
      }, 0);
    }

    measure();
    const interval = window.setInterval(measure, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.clearTimeout(lagTimerRef.current);
      observer?.disconnect();
    };
  }, [open]);

  const analyzing = analysis?.status === 'loading';
  const analysisText = analyzing
    ? `Analyzing ${analysis.done || 0}/${analysis.total || 0}`
    : analysis?.status === 'ready'
      ? (typeof analysis.durationMs === 'number' ? `Idle · ${analysis.durationMs} ms` : 'Idle')
      : analysis?.status === 'error'
        ? 'Error'
        : 'Idle';

  const heap = snapshot.heap;

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label="Runtime performance"
        aria-expanded={open}
        aria-controls="runtime-usage"
        title="Performance"
        onClick={onToggle}
        className="rk-ws-icon-btn relative"
      >
        <Activity className="h-3.5 w-3.5" aria-hidden="true" />
        {analyzing && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--accent-text)]"
          />
        )}
      </button>

      {open && (
        <div
          id="runtime-usage"
          role="region"
          aria-label="Runtime performance"
          className="rk-header-popover rk-header-popover-panel right-0 w-64"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--text-primary)]">Performance</p>
            <span className="rounded bg-[var(--ok-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ok-text)]">
              Local
            </span>
          </div>

          <dl className="mt-2.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-secondary)]">Repo memory</dt>
              <dd className="rk-nums font-mono-code text-[var(--text-primary)]">
                {repoFootprint.count > 0 ? formatBytes(repoFootprint.bytes) : '0 B'}
              </dd>
            </div>

            {exactTokenizerStatus === 'ready' && (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">Tokenizer</dt>
                <dd className="rk-nums text-[var(--text-muted)]">cl100k_base loaded</dd>
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[var(--text-secondary)]">JS heap</dt>
                <dd className="rk-nums font-mono-code text-[var(--text-primary)]">
                  {heap ? `${formatMb(heap.usedMb)} / ${formatMb(heap.limitMb)}` : 'Unavailable'}
                </dd>
              </div>
              {heap && (
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--progress-bar-track)]"
                  role="meter"
                  aria-label="JS heap usage"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={heap.percent}
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{ width: `${Math.max(2, heap.percent)}%`, backgroundColor: heapBarColor(heap.percent) }}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-secondary)]">Workers</dt>
              <dd className="rk-nums text-[var(--text-primary)]">{analysisText}</dd>
            </div>

            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-secondary)]">Main thread</dt>
              <dd className="rk-nums font-mono-code text-[var(--text-primary)]">
                {snapshot.lagMs === null
                  ? 'Sampling…'
                  : snapshot.longTasks !== null && snapshot.longTasks > 0
                    ? `${snapshot.lagMs} ms · ${snapshot.longTasks} long`
                    : `${snapshot.lagMs} ms lag`}
              </dd>
            </div>
          </dl>

          <div className="mt-2.5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--text-muted)]">
            <span>OS CPU % isn&apos;t exposed by browsers.</span>
            <button
              type="button"
              onClick={onClose}
              className="sr-only"
            >
              Close performance popup
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
