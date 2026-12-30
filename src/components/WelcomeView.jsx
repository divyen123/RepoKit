import { ArrowLeft, ArrowRight, FolderInput, FolderSync, Info, Sparkles } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { SIDES } from '../core/suites.js';
import AboutModules from './AboutModules.jsx';
import SideChooser from './SideChooser.jsx';
import SuiteLauncher from './SuiteLauncher.jsx';

const SIDE_STEPS = SIDES.map((side) => side.id);
const ParticleRays = lazy(() => import('./ParticleRays.jsx'));
let introPlayed = false;

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function WelcomeView({
  onOpenFolder, onReturnToWorkspace, step, isDragging, onGetStarted, onOpenSide, onOpenSuite, onBack, onGoHome, onOpenHandoff,
  replayIntro = false, theme, hasLoadedRepo = false,
}) {
  const { state, openWritableFolder, canUseDirectoryPicker, loadSampleRepo } = useWorkspace();
  const [phase, setPhase] = useState(() => prefersReducedMotion() || (introPlayed && !replayIntro) ? 'ready' : 'intro');
  const [aboutOpen, setAboutOpen] = useState(false);
  const [exitingHero, setExitingHero] = useState(null);
  const brandSlotRef = useRef(null);
  const brandRef = useRef(null);
  const brandAnimRef = useRef(null);
  const pendingFlipRef = useRef(null);
  const heroRef = useRef(null);
  const aboutButtonRef = useRef(null);
  const aboutHeadingRef = useRef(null);
  const suitesHeadingRef = useRef(null);
  const uploadHeadingRef = useRef(null);
  const exitTimerRef = useRef(0);
  const focusReturnRef = useRef(false);

  const isAbout = step === 'home' && aboutOpen;
  const isSuites = step === 'suites' || SIDE_STEPS.includes(step);
  const isElevated = isAbout || isSuites;
  const activeExitingHero = step === 'home' ? exitingHero : null;

  useEffect(() => {
    if (step === 'upload') {
      window.clearTimeout(exitTimerRef.current);
      pendingFlipRef.current = null;
      brandAnimRef.current?.cancel();
      brandAnimRef.current = null;
    }
    if (step === 'upload') uploadHeadingRef.current?.focus();
    else if (step !== 'home') suitesHeadingRef.current?.focus({ preventScroll: true });
  }, [step]);

  useEffect(() => () => {
    window.clearTimeout(exitTimerRef.current);
    brandAnimRef.current?.cancel();
  }, []);

  const captureBrandRect = useCallback(() => {
    const rect = brandRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return rect;
  }, []);

  const openAbout = useCallback(() => {
    if (aboutOpen || phase !== 'ready') return;
    const brandRect = captureBrandRect();
    const heroRect = heroRef.current?.getBoundingClientRect();
    brandAnimRef.current?.cancel();
    brandAnimRef.current = null;
    pendingFlipRef.current = prefersReducedMotion() ? null : brandRect;
    window.clearTimeout(exitTimerRef.current);
    if (!prefersReducedMotion() && heroRect && heroRect.width > 0) {
      setExitingHero({
        top: heroRect.top,
        left: heroRect.left,
        width: heroRect.width,
      });
      exitTimerRef.current = window.setTimeout(() => setExitingHero(null), 360);
    } else {
      setExitingHero(null);
    }
    setAboutOpen(true);
  }, [aboutOpen, phase, captureBrandRect]);

  const closeAbout = useCallback((restoreFocus = true) => {
    if (!aboutOpen) return;
    const brandRect = captureBrandRect();
    brandAnimRef.current?.cancel();
    brandAnimRef.current = null;
    pendingFlipRef.current = prefersReducedMotion() ? null : brandRect;
    window.clearTimeout(exitTimerRef.current);
    setExitingHero(null);
    focusReturnRef.current = restoreFocus;
    setAboutOpen(false);
  }, [aboutOpen, captureBrandRect]);

  const handleGetStartedFromAbout = useCallback(() => {
    const brandRect = captureBrandRect();
    window.clearTimeout(exitTimerRef.current);
    brandAnimRef.current?.cancel();
    brandAnimRef.current = null;
    pendingFlipRef.current = prefersReducedMotion() ? null : brandRect;
    setExitingHero(null);
    setAboutOpen(false);
    onGetStarted();
  }, [onGetStarted, captureBrandRect]);

  const goHome = useCallback(() => {
    const brandRect = captureBrandRect();
    window.clearTimeout(exitTimerRef.current);
    brandAnimRef.current?.cancel();
    brandAnimRef.current = null;
    pendingFlipRef.current = prefersReducedMotion() ? null : brandRect;
    setExitingHero(null);
    setAboutOpen(false);
    onGoHome();
  }, [onGoHome, captureBrandRect]);

  useLayoutEffect(() => {
    const prev = pendingFlipRef.current;
    pendingFlipRef.current = null;
    const el = brandRef.current;
    if (!prev || !el || prefersReducedMotion() || typeof el.animate !== 'function') return;
    const next = el.getBoundingClientRect();
    if (next.width === 0 || next.height === 0) return;
    const dx = prev.left + prev.width / 2 - (next.left + next.width / 2);
    const dy = prev.top + prev.height / 2 - (next.top + next.height / 2);
    const ds = prev.width / next.width;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(ds - 1) < 0.01) return;
    brandAnimRef.current = el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${ds})` },
        { transform: 'translate(0px, 0px) scale(1)' },
      ],
      { duration: 720, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    brandAnimRef.current.onfinish = () => { brandAnimRef.current = null; };
    brandAnimRef.current.oncancel = () => { brandAnimRef.current = null; };
  }, [isElevated]);

  useEffect(() => {
    if (isAbout) {
      aboutHeadingRef.current?.focus({ preventScroll: true });
    } else if (focusReturnRef.current) {
      focusReturnRef.current = false;
      aboutButtonRef.current?.focus({ preventScroll: true });
    }
  }, [isAbout]);

  useEffect(() => {
    if (!isAbout) return;
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeAbout(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAbout, closeAbout]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event) => {
      if (event.matches) setPhase('ready');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useLayoutEffect(() => {
    if (phase !== 'intro') return;
    function positionBrand() {
      const slot = brandSlotRef.current?.getBoundingClientRect();
      const brand = brandRef.current;
      if (!slot || !brand) return;
      brand.style.setProperty('--brand-from-x', `${window.innerWidth / 2 - (slot.left + slot.width / 2)}px`);
      brand.style.setProperty('--brand-from-y', `${window.innerHeight / 2 - (slot.top + slot.height / 2)}px`);
    }
    positionBrand();
    window.addEventListener('resize', positionBrand);
    return () => window.removeEventListener('resize', positionBrand);
  }, [phase]);

  useEffect(() => {
    if (phase === 'ready') {
      introPlayed = true;
      return;
    }
    const timer = window.setTimeout(
      () => setPhase(phase === 'intro' ? 'moving' : 'ready'),
      phase === 'intro' ? 4000 : 950,
    );
    return () => window.clearTimeout(timer);
  }, [phase]);

  const ready = phase === 'ready';

  return (
    <main
      className="rk-welcome-bg rk-welcome"
      data-phase={phase}
      data-about={isAbout ? 'true' : 'false'}
      data-elevated={isElevated ? 'true' : 'false'}
    >
      <div className="rk-welcome-particles" aria-hidden="true">
        <Suspense fallback={null}>
          <ParticleRays
            color="#5f8bda"
            particleColor="#8caaff"
            lightMode={theme === 'light'}
            intensity={0.75}
            spread={1.4}
            length={0.7}
            particleCount={4500}
            particleSize={0.75}
            introDuration={0.8}
          />
        </Suspense>
      </div>

      {!ready && (
        <span className="rk-intro-progress" aria-hidden="true">
          <span />
        </span>
      )}

      <div
        className="rk-welcome-content"
        data-step={step}
        data-about={isAbout ? 'true' : 'false'}
        data-elevated={isElevated ? 'true' : 'false'}
      >
        <div ref={brandSlotRef} className="rk-welcome-brand-slot">
          <div ref={brandRef} className="rk-welcome-brand">
            {isElevated ? (
              <button
                type="button"
                onClick={() => (isAbout ? closeAbout(true) : goHome())}
                className="rk-welcome-wordmark rk-welcome-wordmark-btn"
                aria-label="RepoKit — back to home"
                title="Back to home"
              >
                RepoKit
              </button>
            ) : (
              <span className="rk-welcome-wordmark">RepoKit</span>
            )}
          </div>
        </div>

        <div className="rk-welcome-details" inert={!ready} aria-hidden={!ready}>
          {step === 'home' ? (
            <>
              {(!isAbout || activeExitingHero) && (
                <div
                  ref={activeExitingHero ? undefined : heroRef}
                  className={activeExitingHero ? 'rk-welcome-hero-exit' : 'rk-welcome-home-hero'}
                  style={activeExitingHero ? { top: `${activeExitingHero.top}px`, left: `${activeExitingHero.left}px`, width: `${activeExitingHero.width}px` } : undefined}
                  inert={Boolean(activeExitingHero)}
                  aria-hidden={Boolean(activeExitingHero)}
                >
                  <div className="rk-welcome-message">
                    <h1>Your developer workspace for code, secrets, schemas, and prompts.</h1>
                    <p>
                      Analyze codebases locally in Repository Hub, manage encrypted <code>.env</code> secrets, explore PostgreSQL and MongoDB schemas, and evaluate LLM prompts in one place.
                    </p>
                  </div>
                  <div className="rk-welcome-actions">
                    <button type="button" onClick={handleGetStartedFromAbout} className="rk-cta rk-transition rk-welcome-button">
                      Get Started <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      ref={activeExitingHero ? undefined : aboutButtonRef}
                      type="button"
                      onClick={openAbout}
                      aria-expanded={isAbout}
                      className="rk-transition rk-welcome-button rk-welcome-about-btn"
                    >
                      <Info className="h-4 w-4" aria-hidden="true" /> About
                    </button>
                  </div>
                </div>
              )}

              {isAbout && (
                <AboutModules
                  headingRef={aboutHeadingRef}
                  onBack={() => closeAbout(true)}
                  onGetStarted={handleGetStartedFromAbout}
                />
              )}
            </>
          ) : step === 'suites' ? (
            <SideChooser headingRef={suitesHeadingRef} onOpenSide={onOpenSide} onOpenSuite={onOpenSuite} onBack={goHome} />
          ) : isSuites ? (
            <SuiteLauncher
              key={step}
              side={step}
              headingRef={suitesHeadingRef}
              onOpenSuite={onOpenSuite}
              onBack={onBack}
              hasLoadedRepo={hasLoadedRepo}
            />
          ) : (
            <div className="rk-upload-view">
              <h1 ref={uploadHeadingRef} tabIndex={-1}>Open a project</h1>
              {state.impactTarget && (
                <p role="status" className="mb-4 text-center text-xs text-[var(--text-secondary)]">
                  Open the project that uses <strong className="[overflow-wrap:anywhere]">{state.impactTarget.name}</strong> to see its impact map.
                </p>
              )}
              <button
                type="button"
                onClick={onOpenFolder}
                className={`rk-upload-zone ${isDragging ? 'is-dragging' : ''}`}
              >
                <span className="rk-upload-icon"><FolderInput className="h-6 w-6" aria-hidden="true" /></span>
                <span className="rk-upload-label">Drop your project folder here</span>
                <span className="rk-upload-hint">or click to browse</span>
              </button>
              <div className="rk-welcome-actions">
                {canUseDirectoryPicker && (
                  <button type="button" onClick={openWritableFolder} className="rk-transition rk-welcome-button rk-welcome-secondary">
                    <FolderSync className="h-4 w-4" aria-hidden="true" /> Open Writable
                  </button>
                )}
                <button type="button" onClick={loadSampleRepo} className="rk-transition rk-welcome-button rk-welcome-quiet">
                  <Sparkles className="h-4 w-4" aria-hidden="true" /> Try Demo Project
                </button>
                  <button type="button" onClick={onOpenHandoff} className="rk-transition rk-welcome-button rk-welcome-secondary">
                    Create a handoff
                  </button>
                {onReturnToWorkspace && (
                  <button type="button" onClick={onReturnToWorkspace} className="rk-transition rk-welcome-button rk-welcome-secondary">
                    Return to Workspace
                  </button>
                )}
              </div>
              <button type="button" onClick={onBack} className="rk-upload-back">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to modules
              </button>
            </div>
          )}

        </div>
      </div>
    </main>
  );
}
