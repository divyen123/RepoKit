export const DEFAULT_SUITE_ID = 'hub';

export const SUITES = [
  {
    id: 'hub',
    title: 'Repository Hub',
    shortLabel: 'Repository Hub',
    badge: 'Local',
    tone: 'explore',
    icon: 'folder-git',
    description:
      'Browser-only tools on one shared repo analysis: Needs Attention, Repository DNA, Change Impact, AI Readiness, Context Packer, Smart Context, AGENTS.md Studio, MCP Studio, and Agent Handoff.',
  },
  {
    id: 'prompts',
    title: 'LLM Prompt Manager',
    shortLabel: 'Prompt Manager',
    badge: 'Prompt & Eval',
    tone: 'prompts',
    icon: 'flask',
    description:
      'Version prompts, run test-case matrices across models side by side, validate JSON schemas or regexes, cache responses, and track latency, tokens, and estimated cost.',
  },
  {
    id: 'env',
    title: 'Team .env',
    shortLabel: 'Team .env',
    badge: 'Vault & Sync',
    tone: 'agents',
    icon: 'shield-key',
    description:
      'Compare environment keys across dev, staging, and prod without exposing raw values, enforce RBAC, create expiring one-time links, audit access, and sync via CLI.',
  },
  {
    id: 'schema',
    title: 'Visual Database Schema',
    shortLabel: 'DB Schema',
    badge: 'PostgreSQL',
    tone: 'context',
    icon: 'database',
    description:
      'Explore PostgreSQL tables and foreign keys on an interactive React Flow ER canvas paired with a CodeMirror 6 SQL editor, read-only queries, and inline column notes.',
  },
  {
    id: 'outage',
    title: 'Outage Lab',
    shortLabel: 'Outage Lab',
    badge: 'Failure Map',
    tone: 'explore',
    icon: 'unplug',
    description:
      'Switch off the database, a service or the whole server on a live map of your app, and see which screens tell the user and which ones hide the failure.',
  },
  {
    id: 'rehearsal',
    title: 'Migration Rehearsal',
    shortLabel: 'Migration Rehearsal',
    badge: 'SQL Film',
    tone: 'prompts',
    icon: 'clapperboard',
    description:
      'Play your SQL migrations like a film. The tables change step by step, screens that still use an old column turn red, and you can try a change before you write it.',
  },
  {
    id: 'growth',
    title: 'Growth Lab',
    shortLabel: 'Growth Lab',
    badge: 'Row Counts',
    tone: 'context',
    icon: 'sprout',
    description:
      'Drag a slider from 100 rows to a million and see which routes get heavy, such as lists without a limit and lookups without an index. Switch a fix on to see how much it saves.',
  },
];

/** The tools inside Repository Hub, in the order the sidebar lists them. */
export const HUB_TABS = [
  { id: 'overview', label: 'Needs Attention', group: 'Project' },
  { id: 'dna', label: 'Repository DNA', group: 'Explore' },
  { id: 'impact', label: 'Change Impact', group: 'Explore' },
  { id: 'audit', label: 'AI Readiness', group: 'Explore' },
  { id: 'packer', label: 'Context Packer', group: 'Context' },
  { id: 'smart', label: 'Smart Context', group: 'Context' },
  { id: 'agents', label: 'AGENTS.md Studio', group: 'Agents' },
  { id: 'mcp', label: 'MCP Studio', group: 'Agents' },
  { id: 'handoff', label: 'Agent Handoff', group: 'Agents' },
];
export const DEFAULT_HUB_TAB = 'overview';

export const SUITE_IDS = SUITES.map((suite) => suite.id);

export function getSuiteById(id) {
  return SUITES.find((suite) => suite.id === id) ?? SUITES[0];
}
