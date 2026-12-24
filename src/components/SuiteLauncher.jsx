import { ArrowLeft, ArrowRight, Database, FlaskConical, FolderGit2, KeyRound } from 'lucide-react';
import { SUITES } from '../core/suites.js';

const SUITE_ICONS = {
  'folder-git': FolderGit2,
  flask: FlaskConical,
  'shield-key': KeyRound,
  database: Database,
};

export default function SuiteLauncher({ headingRef, onOpenSuite, onBack, hasLoadedRepo }) {
  return (
    <section className="rk-suites-view" aria-labelledby="rk-suites-heading">
      <div className="rk-about-intro">
        <h1 ref={headingRef} id="rk-suites-heading" tabIndex={-1} className="rk-suites-heading">
          Choose a workspace module
        </h1>
      </div>

      <ul className="rk-suites-grid" aria-label="RepoKit core modules">
        {SUITES.map((suite) => {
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
        <button
          type="button"
          onClick={onBack}
          className="rk-transition rk-welcome-button rk-welcome-about-btn"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to home
        </button>
      </div>
    </section>
  );
}
