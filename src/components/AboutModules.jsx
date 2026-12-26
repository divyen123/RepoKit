import {
  ArrowLeft,
  ArrowRight,
  ClipboardCheck,
  FileCode2,
  FolderGit2,
  GitBranch,
  Handshake,
  Package,
  Plug,
  Sparkles,
  Workflow,
} from 'lucide-react';
import { SIDES, suitesOf } from '../core/suites.js';
import { SUITE_ICONS } from './suiteIcons.js';

const HUB_MODULES = [
  {
    id: 'dna',
    title: 'Repository DNA',
    tone: 'explore',
    icon: GitBranch,
    description: 'Interactive folder and dependency graph with auto-detected stack, blast-radius heatmap, import cycle isolation, and Mermaid export.',
  },
  {
    id: 'impact',
    title: 'Change Impact',
    tone: 'explore',
    icon: Workflow,
    description: 'Select any file to trace upstream and downstream dependents, related tests, dependency depth, and potential impact before editing.',
  },
  {
    id: 'audit',
    title: 'AI Readiness',
    tone: 'explore',
    icon: ClipboardCheck,
    description: 'Automated local audit with animated score dial, prioritized improvements, one-click fix packages, and in-memory re-audit deltas.',
  },
  {
    id: 'packer',
    title: 'Context Packer',
    tone: 'context',
    icon: Package,
    description: 'Searchable file tree with ignore rules, skeleton mode, cache-friendly ordering, redaction diff preview, and token-counted bundles.',
  },
  {
    id: 'smart',
    title: 'Smart Context',
    tone: 'context',
    icon: Sparkles,
    description: 'Describe a development task to rank relevant files, toggle full or signature-only excerpts per file, and fit your token budget.',
  },
  {
    id: 'agents',
    title: 'AGENTS.md Studio',
    tone: 'agents',
    icon: FileCode2,
    description: 'Generate and refine AGENTS.md rules with source evidence tags, token-weight gauge, interactive diff vs existing file, and live preview.',
  },
  {
    id: 'mcp',
    title: 'MCP Studio',
    tone: 'agents',
    icon: Plug,
    description: 'Template-first MCP config builder with permission footprint pills, least-privilege autofix, validation, and JSON or Codex TOML export.',
  },
  {
    id: 'handoff',
    title: 'Agent Handoff',
    tone: 'agents',
    icon: Handshake,
    description: 'Auto-draft a consolidated HANDOFF.md with architecture, project instructions, redaction diff preview, and next-agent task details.',
  },
];

export default function AboutModules({ headingRef, onBack, onGetStarted }) {
  return (
    <section className="rk-about-view" aria-labelledby="rk-about-heading">
      <h1 ref={headingRef} id="rk-about-heading" tabIndex={-1} className="sr-only">About RepoKit</h1>
      {SIDES.map((side) => (
        <div key={side.id} className="rk-about-section">
          <h2 className="rk-about-section-label">{side.title}</h2>
          <div className="rk-about-suites-grid" role="list" aria-label={`${side.title} modules`}>
            {suitesOf(side.id).map((suite) => {
              const Icon = SUITE_ICONS[suite.icon] || FolderGit2;
              return (
                <article
                  key={suite.id}
                  role="listitem"
                  data-tone={suite.tone}
                  className="rk-glass-card"
                >
                  <div className="rk-glass-card-head">
                    <span className="rk-glass-icon" data-tone={suite.tone} aria-hidden="true">
                      <Icon className="h-[20px] w-[20px]" strokeWidth={1.9} />
                    </span>
                  </div>
                  <h3 className="rk-glass-title">{suite.title}</h3>
                  <p className="rk-glass-desc">{suite.description}</p>
                </article>
              );
            })}
          </div>
        </div>
      ))}

      <div className="rk-about-section">
        <h2 className="rk-about-section-label">Inside Repository Hub (Local &amp; Browser-Only)</h2>
        <div className="rk-about-grid" role="list" aria-label="Repository Hub tools">
          {HUB_MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <article
                key={mod.id}
                role="listitem"
                data-tone={mod.tone}
                className="rk-glass-card"
              >
                <div className="rk-glass-card-head">
                  <span className="rk-glass-icon" data-tone={mod.tone} aria-hidden="true">
                    <Icon className="h-[19px] w-[19px]" strokeWidth={1.9} />
                  </span>
                </div>
                <h3 className="rk-glass-title">{mod.title}</h3>
                <p className="rk-glass-desc">{mod.description}</p>
              </article>
            );
          })}
        </div>
      </div>

      <div className="rk-about-actions">
        <button
          type="button"
          onClick={onBack}
          className="rk-transition rk-welcome-button rk-welcome-about-btn"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
        </button>
        <button
          type="button"
          onClick={onGetStarted}
          className="rk-cta rk-transition rk-welcome-button"
        >
          Get Started <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
