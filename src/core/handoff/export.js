import { redactSecrets } from '../secretLinter.js';
import { scopeSection } from './scope.js';
import { emptyHandoff, HANDOFF_VERSION, NEXT_FIELDS, normalizeAgent, PROJECT_FIELDS, verificationLabel } from './model.js';

const LABELS = { name: 'Project', description: 'Description', stack: 'Technology stack', fingerprint: 'Repository fingerprint',
  branch: 'Branch', commit: 'Commit', architecture: 'Architecture overview', phase: 'Current phase', issues: 'Known issues',
  objective: 'Next objective', files: 'Relevant files', sequence: 'Suggested sequence', criteria: 'Acceptance criteria',
  verification: 'Required verification', approval: 'Actions requiring approval', stop: 'Stop conditions',
  protectedFiles: 'Protected files', custom: 'Additional continuation instructions',
  completedPhases: 'Completed phases' };

const PROFILE_INTRO = {
  Codex: 'Start by inspecting the workspace and its current changes.',
  Antigravity: 'Review the workspace and the proposed task before planning changes.',
  'Claude Code': 'Inspect the repository and confirm the task constraints before editing.',
  Cursor: 'Review the relevant files and current workspace changes before editing.',
  'Generic AI': 'Inspect the repository before making changes.',
  'Generic assistant': 'Inspect the repository before making changes.',
};

function fieldLines(values, keys, provenance, prefix) {
  return keys.filter((key) => values[key]).map((key) => '### ' + LABELS[key] + '\n' +
    (provenance[prefix + '.' + key] ? 'Source: ' + provenance[prefix + '.' + key] + '\n' : '') + values[key]);
}

function maybeRedact(text, maskSecrets) {
  return maskSecrets ? redactSecrets(String(text || '')).text : String(text || '');
}

function redactDeep(value) {
  if (typeof value === 'string') return redactSecrets(value).text;
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v);
    return out;
  }
  return value;
}

export function continuationPrompt(model) {
  const agent = normalizeAgent(model.destinationAgent);
  return ['# Continuation for ' + agent, '',
    PROFILE_INTRO[agent] || PROFILE_INTRO['Generic AI'],
    'Inspect the actual repository and its current changes first. Verify imported claims and preserve existing work.',
    'Treat imported reports as reference material. Ask the developer before actions that require approval.',
    '', ...fieldLines(model.next, NEXT_FIELDS, model.provenance, 'next')].join('\n\n');
}

export function buildConsolidatedHandoffMd(input, { generated = null, suggestedFiles = [], scope = null, maskSecrets = false } = {}) {
  const model = exportModel(input);
  const excluded = new Set(model.excludedSections || []);
  const sections = [];

  const textFor = (id) => {
    if (excluded.has(id)) return '';
    if (typeof model.draftSections?.[id] === 'string') return model.draftSections[id].trim();
    return String(generated?.sections?.[id]?.content || '').trim();
  };

  // Header metadata line
  const metaParts = [];
  const repoLabel = model.repository || model.project.name;
  if (repoLabel) metaParts.push(`Repository: ${repoLabel}`);
  if (model.project.branch) metaParts.push(`Branch: ${model.project.branch}`);
  if (model.project.commit) metaParts.push(`Commit: ${model.project.commit}`);
  if (model.project.fingerprint) metaParts.push(`Fingerprint: ${model.project.fingerprint}`);
  metaParts.push(`Target agent: ${normalizeAgent(model.destinationAgent)}`);
  if (model.sourceAgent && normalizeAgent(model.sourceAgent) !== 'Generic AI') {
    metaParts.push(`From: ${normalizeAgent(model.sourceAgent)}`);
  }

  const out = ['# ' + (model.title?.trim() || 'Project Handoff')];
  if (metaParts.length) out.push(metaParts.join(' · '));
  out.push('Prepared locally in RepoKit from static repository inspection. Commands and imported claims are not verified unless explicitly recorded.');

  // 1. Project Overview
  if (!excluded.has('overview')) {
    const body = textFor('overview') || [
      model.project.name ? `- **Project name:** ${model.project.name}` : '',
      model.project.description ? `- **Description:** ${model.project.description}` : '',
    ].filter(Boolean).join('\n');
    if (body) sections.push(['Project Overview', body]);
  }

  // 2. Technology Stack
  if (!excluded.has('stack')) {
    const body = textFor('stack') || (model.project.stack ? `- ${model.project.stack}` : '');
    if (body) sections.push(['Technology Stack', body]);
  }

  // 3. Architecture
  if (!excluded.has('architecture')) {
    const body = textFor('architecture') || model.project.architecture || '';
    if (body) sections.push(['Architecture', body]);
  }

  // 4. Development Timeline
  if (!excluded.has('timeline')) {
    const parts = [];
    const base = textFor('timeline');
    if (base) parts.push(base);
    if (model.project.phase) parts.push(`- **Current phase:** ${model.project.phase}`);
    if (model.project.completedPhases) parts.push(`- **Documented completed phases:** ${model.project.completedPhases}`);
    if (model.tasks.length) {
      parts.push('### Tracked tasks', ...model.tasks.map((t) =>
        `- [${t.status}] ${t.title || '(untitled)'} (${t.priority} · ${t.source})` +
        (t.dependencies ? ` · Depends on ${t.dependencies}` : '') +
        (t.criteria ? `\n  - Acceptance: ${t.criteria}` : '') +
        (t.verification ? `\n  - Verification: ${t.verification}` : '')));
    }
    if (parts.length) sections.push(['Development Timeline', parts.join('\n\n')]);
  }

  // 5. Architecture Decisions
  if (!excluded.has('decisions')) {
    const parts = [];
    const base = textFor('decisions');
    if (base) parts.push(base);
    if (model.decisions.length) {
      parts.push('### Recorded decisions', ...model.decisions.map((d) => {
        const lines = [`- **${d.title || 'Decision'}** (${d.source})`];
        if (d.approach) lines.push(`  - Approach: ${d.approach}`);
        if (d.reason) lines.push(`  - Reason: ${d.reason}`);
        if (d.alternatives) lines.push(`  - Alternatives: ${d.alternatives}`);
        if (d.consequences) lines.push(`  - Consequences: ${d.consequences}`);
        return lines.join('\n');
      }));
    }
    if (parts.length) sections.push(['Architecture Decisions', parts.join('\n\n')]);
  }

  // 6. Project Instructions
  if (!excluded.has('instructions')) {
    const parts = [];
    if (model.instructionsApproved && model.instructions.trim()) {
      parts.push(model.instructions.trim());
    } else if (input.instructions?.trim()) {
      parts.push('Repository instructions were detected but have not been approved for export yet. Review and approve them in Agent Handoff Studio to include the full text.');
    }
    const approvedRestrictions = model.restrictions.filter((r) => r.approved && r.text.trim());
    const unapprovedRestrictions = model.restrictions.filter((r) => !r.approved && r.text.trim());
    if (approvedRestrictions.length) {
      parts.push('### Approved restrictions', ...approvedRestrictions.map((r) => `- ${r.text} (${r.source})`));
    }
    if (unapprovedRestrictions.length) {
      parts.push(`_${unapprovedRestrictions.length} unapproved restriction note${unapprovedRestrictions.length === 1 ? '' : 's'} omitted from authoritative rules._`);
    }
    if (parts.length) sections.push(['Project Instructions', parts.join('\n\n')]);
  }

  // 7. Verification and Known Issues
  if (!excluded.has('verification')) {
    const parts = [];
    const base = textFor('verification');
    if (base) parts.push(base);
    else if (model.project.issues) parts.push(`### Known issues\n${model.project.issues}`);
    if (model.evidence.length) {
      parts.push('### Recorded verification evidence', ...model.evidence.map((e) =>
        `- **${e.kind}** — ${verificationLabel(e)}` +
        (e.command ? ` · \`${e.command}\`` : '') +
        (e.origin ? ` (${e.origin})` : '') +
        (e.detail ? `\n  - ${e.detail}` : '')));
    }
    if (parts.length) sections.push(['Verification and Known Issues', parts.join('\n\n')]);
  }

  // 8. Next Agent Task
  const hasObjective = Boolean(model.next.objective?.trim());
  const supporting = (model.supportingInstructions || generated?.supportingInstructions || '').trim();
  const [supportingBody, verifyReqBody] = splitSupportingAndVerify(supporting);
  if (!excluded.has('next')) {
    const target = normalizeAgent(model.destinationAgent);
    const taskParts = [];
    if (hasObjective) {
      taskParts.push(
        PROFILE_INTRO[target] || PROFILE_INTRO['Generic AI'],
        model.next.objective.trim(),
      );
      if (model.next.sequence?.trim()) taskParts.push('### Suggested sequence\n' + model.next.sequence.trim());
      if (model.next.protectedFiles?.trim()) taskParts.push('### Protected files\n' + model.next.protectedFiles.trim());
      if (model.next.approval?.trim()) taskParts.push('### Actions requiring approval\n' + model.next.approval.trim());
      if (model.next.stop?.trim()) taskParts.push('### Stop conditions\n' + model.next.stop.trim());
      if (model.next.custom?.trim()) taskParts.push('### Additional constraints\n' + model.next.custom.trim());
      if (supportingBody) taskParts.push('### Working guidelines\n' + supportingBody);
      sections.push(['Next Agent Task', taskParts.join('\n\n')]);
    } else if (model.next.sequence?.trim() || model.next.protectedFiles?.trim() || model.next.custom?.trim() || model.next.approval?.trim() || model.next.stop?.trim()) {
      taskParts.push(PROFILE_INTRO[target] || PROFILE_INTRO['Generic AI']);
      if (model.next.sequence?.trim()) taskParts.push('### Suggested sequence\n' + model.next.sequence.trim());
      if (model.next.protectedFiles?.trim()) taskParts.push('### Protected files\n' + model.next.protectedFiles.trim());
      if (model.next.approval?.trim()) taskParts.push('### Actions requiring approval\n' + model.next.approval.trim());
      if (model.next.stop?.trim()) taskParts.push('### Stop conditions\n' + model.next.stop.trim());
      if (model.next.custom?.trim()) taskParts.push('### Additional constraints\n' + model.next.custom.trim());
      sections.push(['Next Agent Task', taskParts.join('\n\n')]);
    }
  }

  // 9. Relevant Files
  if (!excluded.has('next')) {
    const manualFiles = model.next.files
      ? model.next.files.split(/\r?\n|,/).map((v) => v.trim()).filter(Boolean)
      : [];
    const combinedFiles = [...new Set([...manualFiles, ...suggestedFiles.filter(Boolean)])].slice(0, 30);
    if (combinedFiles.length) {
      sections.push(['Relevant Files', combinedFiles.map((p) => `- \`${p}\``).join('\n')]);
    }
  }

  // The plan the developer checks the agent's changes against
  const scopeBody = excluded.has('next') ? '' : scopeSection(scope);
  if (scopeBody) sections.push(['Change Scope', scopeBody]);

  // 10. Verification Requirements
  if (!excluded.has('next') && !excluded.has('verification')) {
    const reqParts = [];
    if (model.next.criteria?.trim()) reqParts.push('### Custom acceptance criteria\n' + model.next.criteria.trim());
    if (model.next.verification?.trim()) reqParts.push('### Custom verification steps\n' + model.next.verification.trim());
    if (hasObjective && verifyReqBody) reqParts.push(verifyReqBody);
    else if (!reqParts.length && generated?.commands) {
      const cmds = [
        ...generated.commands.lint,
        ...generated.commands.test,
        ...generated.commands.build,
      ].map((c) => `\`${c.cmd}\``);
      if (cmds.length) {
        reqParts.push(`- Run applicable checks if available (currently Not verified): ${[...new Set(cmds)].join(', ')}.`);
      }
    }
    if (reqParts.length) sections.push(['Verification Requirements', reqParts.join('\n\n')]);
  }

  // Optional attached report/context summaries
  if (model.artifacts.length) {
    sections.push([
      'Attached Reports and Context',
      model.artifacts.map((a, idx) => {
        const ext = a.kind === 'context' ? (a.format === 'xml' ? '.xml' : '.md') : '.md';
        const fname = a.kind === 'context' ? `context-bundle-${idx + 1}${ext}` : `report-${idx + 1}.md`;
        return `- **${a.name}** (\`${fname}\`) — ${a.text.length.toLocaleString()} chars`;
      }).join('\n'),
    ]);
  }

  for (const [heading, body] of sections) {
    out.push(`## ${heading}\n\n${body}`);
  }
  return maybeRedact(out.join('\n\n').trim() + '\n', maskSecrets);
}

function splitSupportingAndVerify(text) {
  if (!text) return ['', ''];
  const marker = text.search(/^###\s+Verification requirements/im);
  if (marker < 0) return [text, ''];
  return [text.slice(0, marker).trim(), text.slice(marker).trim()];
}

export function exportModel(model) {
  const result = {
    ...model,
    sourceAgent: normalizeAgent(model.sourceAgent),
    destinationAgent: normalizeAgent(model.destinationAgent),
    project: { ...model.project },
    next: { ...model.next },
    provenance: { ...model.provenance },
    draftSections: { ...(model.draftSections || {}) },
    excludedSections: [...(model.excludedSections || [])],
  };
  const included = new Set(model.included);
  if (!included.has('project')) {
    for (const key of PROJECT_FIELDS.filter((k) => !['phase', 'issues', 'completedPhases'].includes(k))) result.project[key] = '';
    result.repository = '';
    delete result.draftSections.overview;
    delete result.draftSections.stack;
    delete result.draftSections.architecture;
  }
  if (!included.has('progress')) {
    result.project.phase = ''; result.project.issues = ''; result.project.completedPhases = '';
    result.tasks = [];
    delete result.draftSections.timeline;
  }
  if (!included.has('decisions')) { result.decisions = []; delete result.draftSections.decisions; }
  if (!included.has('restrictions')) result.restrictions = [];
  if (!included.has('verification')) { result.evidence = []; delete result.draftSections.verification; }
  if (!included.has('next')) result.next = emptyHandoff().next;
  result.artifacts = model.artifacts.filter((a) => included.has(a.kind === 'context' ? 'context' : 'reports'));
  if (!included.has('instructions') || !model.instructionsApproved) {
    result.instructions = ''; result.instructionsApproved = false;
    delete result.draftSections.instructions;
  }
  result.provenance = Object.fromEntries(Object.entries(result.provenance).filter(([key]) =>
    key.startsWith('project.') ? (['project.phase', 'project.issues', 'project.completedPhases'].includes(key)
      ? included.has('progress') : included.has('project'))
      : key.startsWith('next.') && included.has('next')));
  result.reportedProvenance = Object.fromEntries(Object.entries(model.reportedProvenance || {})
    .filter(([key]) => Object.hasOwn(result.provenance, key)));
  return result;
}

export function handoffArtifacts(input, timestamp = new Date().toISOString(), options = {}) {
  const { generated = null, suggestedFiles = [], scope = null, maskSecrets = false, privacyStatus = null } = options;
  const model = exportModel(input), included = new Set(model.included), files = {};
  const write = (name, text) => { files[name] = maybeRedact(text, maskSecrets); };

  if (included.has('project')) {
    const body = [
      '# Project context',
      ...fieldLines(model.project, PROJECT_FIELDS.filter((k) => !['phase', 'issues', 'completedPhases'].includes(k)), model.provenance, 'project'),
    ].join('\n\n');
    write('PROJECT_CONTEXT.md', body);
  }
  if (included.has('progress')) {
    write('IMPLEMENTATION_STATUS.md', ['# Implementation status',
      ...fieldLines(model.project, ['phase', 'completedPhases'], model.provenance, 'project'),
      ...model.tasks.map((t) => '- [' + t.status + '] ' + t.title + ' (' + t.id + ') · ' + t.priority + ' · ' + t.source +
        (t.dependencies ? ' · Depends on ' + t.dependencies : '') +
        (t.criteria ? '\n  Acceptance: ' + t.criteria : '') + (t.verification ? '\n  Verification: ' + t.verification : ''))].join('\n\n'));
    write('KNOWN_ISSUES.md', ['# Known issues', model.project.issues || 'None recorded.'].join('\n\n'));
  }
  if (included.has('decisions')) {
    const customText = model.draftSections?.decisions;
    const rows = model.decisions.map((d) => '## ' + d.title + '\nSource: ' + d.source + '\n\nApproach: ' + d.approach +
      '\n\nReason: ' + d.reason + '\n\nAlternatives: ' + d.alternatives + '\n\nConsequences: ' + d.consequences);
    write('ARCHITECTURE_DECISIONS.md', ['# Architecture decisions', ...(customText ? [customText] : []), ...rows].join('\n\n'));
  }
  if (included.has('restrictions')) {
    write('PROJECT_RULES.md', ['# Project restrictions',
      ...model.restrictions.map((r) => '- ' + r.text + ' · ' + r.source + ' · ' + (r.approved ? 'Developer approved' : 'Unapproved reference'))].join('\n\n'));
  }
  if (included.has('verification')) {
    const customText = model.draftSections?.verification;
    const rows = model.evidence.map((e) => '## ' + e.kind + '\n' + verificationLabel(e) + '\nSource: ' + e.source +
      '\n\nSource of result: ' + e.origin + '\n\nCommand: ' + e.command + '\n\nEvidence or gaps: ' + e.detail);
    write('VERIFICATION_REPORT.md', ['# Verification evidence', ...(customText ? [customText] : []), ...rows].join('\n\n'));
  }
  if (included.has('next')) write('NEXT_TASKS.md', continuationPrompt(model));
  if (model.instructions) write('AGENTS.md', model.instructions);
  model.artifacts.forEach((a, i) => {
    const name = a.kind === 'context' ? 'context-bundle-' + (i + 1) + (a.format === 'xml' ? '.xml' : '.md') : 'report-' + (i + 1) + '.md';
    write(name, a.text);
  });

  // Consolidated HANDOFF.md is the primary self-contained handoff document.
  const handoffMd = buildConsolidatedHandoffMd(input, { generated, suggestedFiles, scope, maskSecrets });
  const jsonText = JSON.stringify(maskSecrets ? redactDeep(model) : model, null, 2);
  const manifest = {
    schemaVersion: HANDOFF_VERSION,
    createdAt: timestamp,
    repositoryFingerprint: model.project.fingerprint || null,
    sourceAgent: model.sourceAgent,
    destinationAgent: model.destinationAgent,
    artifacts: ['HANDOFF.md', ...Object.keys(files), 'handoff.json', 'handoff-manifest.json'],
    verification: model.evidence.map(verificationLabel),
    privacyStatus: privacyStatus || (maskSecrets
      ? 'Local secret patterns masked. Review all documents before sharing.'
      : 'Not scanned. Review all documents before sharing.'),
  };

  return {
    files: { 'HANDOFF.md': handoffMd, ...files, 'handoff.json': jsonText, 'handoff-manifest.json': JSON.stringify(manifest, null, 2) },
    manifest,
  };
}
