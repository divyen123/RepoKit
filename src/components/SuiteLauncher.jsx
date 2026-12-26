import { ArrowLeft, ArrowRight, FolderGit2 } from 'lucide-react';
import { getSide, suitesOf } from '../core/suites.js';
import { SUITE_ICONS } from './suiteIcons.js';

/** The modules of one side, as cards. */
export default function SuiteLauncher({ side, headingRef, onOpenSuite, onBack, hasLoadedRepo }) {
  const { title } = getSide(side);
  return (
    <section className="rk-suites-view" aria-labelledby="rk-suites-heading">
      <h1 ref={headingRef} id="rk-suites-heading" tabIndex={-1} className="rk-suites-heading">{title} modules</h1>

      <ul className="rk-suites-grid" aria-label={`${title} modules`}>
        {suitesOf(side).map((suite) => {
          const Icon = SUITE_ICONS[suite.icon] || FolderGit2;
          const isActiveRepo = suite.id === 'hub' && hasLoadedRepo;
          return (
            <li key={suite.id} className="flex list-none">
              <button
                type="button"
                data-tone={suite.tone}
                onClick={() => onOpenSuite(suite.id)}
                className="rk-glass-card rk-suite-card w-full"
              >
                <div className="rk-suite-card-head">
                  <span className="rk-glass-icon" data-tone={suite.tone} aria-hidden="true">
                    <Icon className="h-[20px] w-[20px]" strokeWidth={1.9} />
                  </span>
                </div>
                <span className="rk-glass-title">{suite.title}</span>
                <span className="rk-glass-desc">{suite.description}</span>
                <span className="rk-suite-card-cta">
                  {isActiveRepo ? 'Return to Repository Hub' : `Open ${suite.shortLabel}`}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="rk-about-actions">
        <button type="button" onClick={onBack} className="rk-transition rk-welcome-button rk-welcome-about-btn">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Backend or Frontend
        </button>
      </div>
    </section>
  );
}
