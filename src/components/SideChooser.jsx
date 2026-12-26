import { ArrowLeft, ArrowRight } from 'lucide-react';
import { SIDES, suitesOf } from '../core/suites.js';
import { SUITE_ICONS } from './suiteIcons.js';

/** Backend or Frontend. Every module is also listed here, so opening one takes no extra click. */
export default function SideChooser({ headingRef, onOpenSide, onOpenSuite, onBack }) {
  return (
    <section className="rk-suites-view" aria-labelledby="rk-suites-heading">
      <h1 ref={headingRef} id="rk-suites-heading" tabIndex={-1} className="rk-suites-heading">What are you working on?</h1>

      <ul className="rk-suites-grid rk-sides-grid" aria-label="RepoKit sides">
        {SIDES.map((side) => {
          const Icon = SUITE_ICONS[side.icon];
          return (
            <li key={side.id} className="flex list-none">
              <article data-tone={side.tone} className="rk-glass-card rk-suite-card rk-side-card w-full">
                <button type="button" onClick={() => onOpenSide(side.id)} className="rk-side-open">
                  <span className="rk-glass-icon" data-tone={side.tone} aria-hidden="true"><Icon className="h-[22px] w-[22px]" strokeWidth={1.8} /></span>
                  <span className="rk-glass-title">{side.title}</span>
                  <span className="rk-glass-desc">{side.description}</span>
                </button>
                <ul className="rk-side-modules" aria-label={`${side.title} modules`}>
                  {suitesOf(side.id).map((suite) => {
                    const SuiteIcon = SUITE_ICONS[suite.icon];
                    return (
                      <li key={suite.id}>
                        <button type="button" onClick={() => onOpenSuite(suite.id)}>
                          <SuiteIcon className="h-3.5 w-3.5" aria-hidden="true" /> {suite.title}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <span className="rk-suite-card-cta" aria-hidden="true">Open {side.title} <ArrowRight className="h-3.5 w-3.5" /></span>
              </article>
            </li>
          );
        })}
      </ul>

      <div className="rk-about-actions">
        <button type="button" onClick={onBack} className="rk-transition rk-welcome-button rk-welcome-about-btn">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to home
        </button>
      </div>
    </section>
  );
}
