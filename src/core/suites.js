export const DEFAULT_SUITE_ID = 'hub';

/** The two parents above the modules. Their ids are also the pages that list them. */
export const SIDES = [
  { id: 'backend', title: 'Backend', tone: 'explore', icon: 'server', description: 'Code, secrets, databases and prompts: what your app does behind the screen.' },
  { id: 'frontend', title: 'Frontend', tone: 'context', icon: 'app-window', description: 'Design, layout and speed: what people see and use.' },
];

export const SUITES = [
  {
    id: 'hub',
    title: 'Repository Hub',
    shortLabel: 'Repository Hub',
    side: 'backend',
    tone: 'explore',
    icon: 'folder-git',
    description:
      'Browser-only tools on one shared repo analysis: Needs Attention, Repository DNA, Change Impact, AI Readiness, Context Packer, Smart Context, AGENTS.md Studio, MCP Studio, and Agent Handoff.',
  },
  {
    id: 'prompts',
    title: 'LLM Prompt Manager',
    shortLabel: 'Prompt Manager',
    side: 'backend',
    tone: 'prompts',
    icon: 'flask',
    description:
      'Version prompts, run test-case matrices across models side by side, validate JSON schemas or regexes, cache responses, and track latency, tokens, and estimated cost.',
  },
  {
    id: 'env',
    title: 'Team .env',
    shortLabel: 'Team .env',
    side: 'backend',
    tone: 'agents',
    icon: 'shield-key',
    description:
      'Compare environment keys across dev, staging, and prod without exposing raw values, enforce RBAC, create expiring one-time links, audit access, and sync via CLI.',
  },
  {
    id: 'schema',
    title: 'Visual Database Schema',
    shortLabel: 'DB Schema',
    side: 'backend',
    tone: 'context',
    icon: 'database',
    description:
      'Explore PostgreSQL tables and foreign keys, run read-only SQL and add notes. Query live MongoDB collections or local samples and preview migrations in your browser.',
  },
  {
    id: 'outage',
    title: 'Outage Lab',
    shortLabel: 'Outage Lab',
    side: 'backend',
    tone: 'explore',
    icon: 'unplug',
    description:
      'Switch off the database, a service or the whole server on a live map of your app, and see which screens tell the user and which ones hide the failure.',
  },
  {
    id: 'rehearsal',
    title: 'Migration Rehearsal',
    shortLabel: 'Migration Rehearsal',
    side: 'backend',
    tone: 'prompts',
    icon: 'clapperboard',
    description:
      'Play your SQL migrations like a film. The tables change step by step, screens that still use an old column turn red, and you can try a change before you write it.',
  },
  {
    id: 'growth',
    title: 'Growth Lab',
    shortLabel: 'Growth Lab',
    side: 'backend',
    tone: 'context',
    icon: 'sprout',
    description:
      'Drag a slider from 100 rows to a million and see which routes get heavy, such as lists without a limit and lookups without an index. Switch a fix on to see how much it saves.',
  },
  {
    id: 'ui-check',
    title: 'UI Check',
    shortLabel: 'UI Check',
    side: 'frontend',
    showsPages: true,
    tone: 'context',
    icon: 'ruler',
    description:
      'Open a page of your app and see what is wrong and what is right: things that almost line up, words that get cut off, screens where it breaks. Fix it on the page and save it to your code.',
  },
  {
    id: 'page-builder',
    title: 'Page Builder',
    shortLabel: 'Page Builder',
    side: 'frontend',
    showsPages: true,
    tone: 'agents',
    icon: 'layout',
    description:
      'Build a new page by dragging in the buttons, fields and cards your app already has, or a form made from a database table. It is checked while you build and saved as a new file.',
  },
  {
    id: 'layout-debugger',
    title: 'Layout Debugger',
    shortLabel: 'Layout Debugger',
    side: 'frontend',
    showsPages: true,
    tone: 'prompts',
    icon: 'why',
    description:
      'See why sticky, z-index, a class or an anchor does not work. It marks the box around it that is the reason, tries a fix on a copy, and shows the code before and after.',
  },
  {
    id: 'overflow-scanner',
    title: 'Overflow Scanner',
    shortLabel: 'Overflow Scanner',
    side: 'frontend',
    showsPages: true,
    tone: 'explore',
    icon: 'screens',
    description:
      'See your page on a phone, a foldable, a tablet and a desktop at once. It marks what sticks out, cut-off words, bars that overlap and buttons too small to tap.',
  },
  {
    id: 'network-chaos',
    title: 'Network Chaos',
    shortLabel: 'Network Chaos',
    side: 'frontend',
    tone: 'agents',
    icon: 'chaos',
    description:
      'Hold, swap, slow down and break the answers your app gets from its server. It tells you when the app shows an old answer, says nothing about an error, or jumps.',
  },
  {
    id: 'bug-reporter',
    title: 'Bug Reporter',
    shortLabel: 'Bug Reporter',
    side: 'frontend',
    tone: 'context',
    icon: 'bug',
    description:
      'Click what is broken in your app and drag a red box over it. You get one prompt with the file and line, the sizes, the classes, the console errors and the failed requests.',
  },
  {
    id: 'asset-workbench',
    title: 'Asset Workbench',
    shortLabel: 'Asset Workbench',
    side: 'frontend',
    tone: 'explore',
    icon: 'assets',
    description:
        'Build and export UI components, test them across screen sizes and insert them in Page Builder. Match design tokens and themes to your project. Save presets in My Library. Design motion, shaders and 3D scenes. Tune shadows, glass, borders, backgrounds, curves and gradients. Compare and optimise pictures, SVG files and 3D models.'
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

export const suitesOf = (side) => SUITES.filter((suite) => suite.side === side);
export const getSide = (id) => SIDES.find((side) => side.id === id) ?? SIDES[0];

export function getSuiteById(id) {
  return SUITES.find((suite) => suite.id === id) ?? SUITES[0];
}
