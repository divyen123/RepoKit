import { LoaderCircle } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';

/** Most projects open faster than this, and a loading screen that only flashes is worse than none. */
const SHOW_AFTER_MS = 300;

const ParticleRays = lazy(() => import('./ParticleRays.jsx'));

export default function ProjectLoadingStatus({
  active,
  mode = 'workspace',
  detail = 'Preparing project files…',
  progress = null,
  onCancel,
  theme = 'dark',
}) {
  const isWorkspaceLoad = active && mode === 'workspace';
  const [renderState, setRenderState] = useState('closed');

  if (!isWorkspaceLoad && renderState === 'open') setRenderState('closing');

  useEffect(() => {
    if (!isWorkspaceLoad) return undefined;
    const timer = window.setTimeout(() => setRenderState('open'), SHOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [isWorkspaceLoad]);

  useEffect(() => {
    if (renderState !== 'closing') return undefined;
    const timer = window.setTimeout(() => setRenderState('closed'), 340);
    return () => window.clearTimeout(timer);
  }, [renderState]);

  if (active && mode === 'rescan') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-4 py-3 text-sm font-medium text-[var(--text-primary)] shadow-lg"
      >
        <LoaderCircle className="h-4 w-4 text-[var(--accent-text)] motion-safe:animate-spin" aria-hidden="true" />
        <span>{detail || 'Updating workspace files…'}</span>
      </div>
    );
  }

  if (renderState === 'closed') return null;

  const isClosing = renderState === 'closing';

  return (
    <div
      aria-busy={!isClosing}
      data-state={renderState}
      className="rk-workspace-loader"
    >
      <div className="rk-workspace-loader-bg" aria-hidden="true">
        <Suspense fallback={null}>
          <ParticleRays
            color="#5f8bda"
            particleColor="#8caaff"
            lightMode={theme === 'light'}
            intensity={0.78}
            spread={1.35}
            length={0.72}
            particleCount={3600}
            particleSize={0.75}
            introDuration={0.35}
          />
        </Suspense>
      </div>

      <div className="rk-workspace-loader-card">
        <p role="status" className="rk-workspace-loader-title">Loading workspace</p>
        <div
          role="progressbar"
          aria-label="Files read"
          aria-valuenow={progress === null ? undefined : Math.round(progress * 100)}
          className="rk-workspace-loader-track"
        >
          <span style={progress === null ? undefined : { width: `${progress * 100}%` }} />
        </div>
        <p className="rk-workspace-loader-detail">{detail}</p>
        <button type="button" onClick={onCancel} disabled={isClosing} className="rk-dna-button rk-handoff-btn-sm cursor-pointer">Cancel</button>
      </div>
    </div>
  );
}
