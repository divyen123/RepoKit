export const HANDOFF_VERSION = 1;
export const AGENTS = ['Codex', 'Antigravity', 'Claude Code', 'Cursor', 'Generic AI'];
const AGENT_ALIASES = { 'Generic assistant': 'Generic AI' };
export const SOURCES = ['detected', 'user', 'agent-claim', 'recorded', 'assumption'];
export const TASK_STATES = ['Completed', 'In progress', 'Pending', 'Blocked'];
export const PRIORITIES = ['High', 'Medium', 'Low'];
export const VERIFICATION_STATES = ['Not run', 'Passed', 'Failed', 'Partial', 'Unknown'];
export const SECTIONS = ['project', 'progress', 'decisions', 'restrictions', 'verification', 'next', 'context', 'reports', 'instructions'];
export const DOCUMENT_SECTIONS = ['overview', 'stack', 'architecture', 'timeline', 'decisions', 'instructions', 'verification', 'next'];
export const PROJECT_FIELDS = ['name', 'description', 'stack', 'fingerprint', 'branch', 'commit', 'architecture', 'phase', 'completedPhases', 'issues'];
export const NEXT_FIELDS = ['objective', 'files', 'sequence', 'criteria', 'verification', 'approval', 'stop', 'custom', 'protectedFiles'];

export const SECTION_META = [
  { id: 'overview', title: 'Project Overview', description: 'Purpose, description, and detected features' },
  { id: 'stack', title: 'Technology Stack', description: 'Languages, frameworks, tools, and dependencies' },
  { id: 'architecture', title: 'Architecture', description: 'Structure, entry points, modules, and links' },
  { id: 'timeline', title: 'Development Timeline', description: 'Documented progress or detected functionality' },
  { id: 'decisions', title: 'Architecture Decisions', description: 'Documented decisions or observed choices' },
  { id: 'instructions', title: 'Project Instructions', description: 'AGENTS.md and approved conventions' },
  { id: 'verification', title: 'Verification & Known Issues', description: 'Commands, tests, issues, and reports' },
  { id: 'next', title: 'Next Agent Task', description: 'Destination agent and next task' },
];

export function normalizeAgent(value) {
  if (typeof value !== 'string') return 'Generic AI';
  const mapped = AGENT_ALIASES[value] || value;
  return AGENTS.includes(mapped) ? mapped : 'Generic AI';
}

export function emptyHandoff() {
  return {
    version: HANDOFF_VERSION,
    title: 'Project Handoff',
    sourceAgent: 'Generic AI',
    destinationAgent: 'Generic AI',
    repository: '',
    project: Object.fromEntries(PROJECT_FIELDS.map((k) => [k, ''])),
    provenance: {},
    reportedProvenance: {},
    tasks: [],
    decisions: [],
    restrictions: [],
    evidence: [],
    next: Object.fromEntries(NEXT_FIELDS.map((k) => [k, ''])),
    artifacts: [],
    instructions: '',
    instructionsApproved: false,
    included: [...SECTIONS],
    draftSections: {},
    excludedSections: [],
    supportingInstructions: '',
  };
}

export function makeTask(id) {
  return { id, title: '', status: 'Pending', priority: 'Medium', dependencies: '', criteria: '',
    verification: '', source: 'user' };
}

export function makeDecision(id) {
  return { id, title: '', approach: '', reason: '', alternatives: '', consequences: '', source: 'user' };
}

export function makeRestriction(id) {
  return { id, text: '', source: 'user', approved: false };
}

export function makeEvidence(id) {
  return { id, kind: 'Tests', status: 'Not run', command: '', detail: '', origin: '', source: 'user', confirmed: false };
}

export function moveTask(tasks, id, offset) {
  const index = tasks.findIndex((t) => t.id === id), target = index + offset;
  if (index < 0 || target < 0 || target >= tasks.length) return tasks;
  const next = [...tasks];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function setTaskStatus(tasks, id, status) {
  if (!TASK_STATES.includes(status)) return tasks;
  return tasks.map((task) => task.id === id ? { ...task, status } : task);
}

export function verificationLabel(evidence) {
  if (evidence.confirmed && evidence.source === 'recorded') return 'User-recorded evidence · ' + evidence.status;
  if (evidence.source === 'agent-claim') return 'Imported claim · ' + evidence.status;
  return 'Unverified · ' + evidence.status;
}

export function repositoryFields(analysis, name) {
  if (!analysis) return {};
  const stack = [...new Set([...analysis.languages.filter((l) => l.sourceLines > 0).map((l) => l.language),
    ...analysis.frameworks])].join(', ');
  const entries = analysis.files.filter((f) => f.entry).map((f) => f.path).slice(0, 20);
  return { name: name || analysis.name, stack, fingerprint: analysis.fingerprint,
    architecture: analysis.metrics.folders + ' folders, ' + analysis.metrics.internal + ' internal links. Entry points: ' +
      (entries.join(', ') || 'none detected') };
}

export function applyRepositoryFields(model, analysis, name) {
  const fields = repositoryFields(analysis, name), provenance = { ...model.provenance };
  const reportedProvenance = { ...model.reportedProvenance };
  for (const key of Object.keys(fields)) {
    provenance['project.' + key] = 'detected'; delete reportedProvenance['project.' + key];
  }
  return { ...model, repository: name || '', project: { ...model.project, ...fields }, provenance, reportedProvenance };
}

export function createDraftState(repoName = '') {
  const model = emptyHandoff();
  model.repository = repoName || '';
  model.project.name = repoName || '';
  if (repoName) model.provenance['project.name'] = 'detected';
  return {
    model,
    generated: null,
    edits: {},
    excluded: {},
    supportingEdit: null,
    supportingBase: null,
    supportingOutdated: false,
    excludedSuggested: [],
    repoKey: repoName || '',
    fingerprint: '',
  };
}

export function syncModelWithDraft(draft) {
  const draftSections = {};
  for (const id of DOCUMENT_SECTIONS) {
    if (id === 'next') continue;
    if (draft.edits[id]) draftSections[id] = draft.edits[id].text;
  }
  const excludedSections = DOCUMENT_SECTIONS.filter((id) => Boolean(draft.excluded[id]));
  const instructionsText = draft.edits.instructions
    ? draft.edits.instructions.text
    : draft.generated?.sections?.instructions?.content ?? draft.model.instructions;
  return {
    ...draft.model,
    instructions: instructionsText || '',
    draftSections,
    excludedSections,
    supportingInstructions: draft.supportingEdit !== null
      ? draft.supportingEdit
      : draft.generated?.supportingInstructions ?? draft.model.supportingInstructions ?? '',
  };
}

export function applyGeneratedDraft(draft, generated, { repoKey = '', expectedRepoKey = null, forceReset = false } = {}) {
  // Ignore stale analysis outputs from a different repository request.
  if (expectedRepoKey !== null && repoKey !== expectedRepoKey) return draft;
  if (!generated) return draft;

  const baseModel = forceReset ? {
    ...emptyHandoff(),
    sourceAgent: draft.model.sourceAgent,
    destinationAgent: draft.model.destinationAgent,
  } : {
    ...draft.model,
    project: { ...draft.model.project },
    provenance: { ...draft.model.provenance },
    reportedProvenance: { ...draft.model.reportedProvenance },
  };

  const nextEdits = forceReset ? {} : { ...draft.edits };
  const nextExcluded = forceReset ? {} : { ...draft.excluded };
  let supportingEdit = forceReset ? null : draft.supportingEdit;
  let supportingBase = forceReset ? generated.supportingInstructions : draft.supportingBase;
  let supportingOutdated = false;

  if (!forceReset) {
    for (const id of Object.keys(nextEdits)) {
      const edit = nextEdits[id];
      const freshContent = generated.sections[id]?.content ?? '';
      if (edit.baseContent !== null && edit.baseContent !== undefined && edit.baseContent !== freshContent) {
        nextEdits[id] = { ...edit, outdated: true };
      } else if (edit.baseContent === freshContent) {
        nextEdits[id] = { ...edit, outdated: false };
      }
    }
    if (supportingEdit !== null && supportingBase !== null && supportingBase !== generated.supportingInstructions) {
      supportingOutdated = true;
    }
  }

  // Only update detected metadata fields that the user hasn't manually edited.
  const detectedFields = generated.projectFields || {};
  for (const [key, value] of Object.entries(detectedFields)) {
    if (!PROJECT_FIELDS.includes(key)) continue;
    if (forceReset || baseModel.provenance['project.' + key] !== 'user') {
      baseModel.project[key] = value;
      baseModel.provenance['project.' + key] = 'detected';
      delete baseModel.reportedProvenance['project.' + key];
    }
  }
  baseModel.repository = generated.repoName || repoKey || baseModel.repository;
  if (!nextEdits.instructions) {
    const nextInstructions = generated.sections.instructions?.content || '';
    if (forceReset || nextInstructions !== baseModel.instructions) {
      baseModel.instructions = nextInstructions;
      baseModel.instructionsApproved = false;
    }
  }

  const nextDraft = {
    ...draft,
    model: baseModel,
    generated,
    edits: nextEdits,
    excluded: nextExcluded,
    supportingEdit,
    supportingBase: supportingEdit !== null ? supportingBase : generated.supportingInstructions,
    supportingOutdated,
    excludedSuggested: forceReset ? [] : draft.excludedSuggested,
    repoKey: repoKey || generated.repoName || '',
    fingerprint: generated.fingerprint || '',
  };
  nextDraft.model = syncModelWithDraft(nextDraft);
  return nextDraft;
}

export function editSection(draft, id, text) {
  if (!DOCUMENT_SECTIONS.includes(id)) return draft;
  const generatedText = draft.generated?.sections?.[id]?.content ?? '';
  const prev = draft.edits[id];
  const baseContent = prev ? prev.baseContent : generatedText;
  const nextEdits = {
    ...draft.edits,
    [id]: { text, baseContent, outdated: prev?.outdated ?? false, imported: prev?.imported ?? false },
  };
  const nextModel = { ...draft.model };
  if (id === 'instructions') {
    nextModel.instructions = text;
    nextModel.instructionsApproved = false;
  }
  const nextDraft = { ...draft, model: nextModel, edits: nextEdits };
  nextDraft.model = syncModelWithDraft(nextDraft);
  return nextDraft;
}

export function resetSection(draft, id) {
  if (!DOCUMENT_SECTIONS.includes(id)) return draft;
  const nextEdits = { ...draft.edits };
  delete nextEdits[id];
  const nextModel = { ...draft.model };
  if (id === 'instructions') {
    nextModel.instructions = draft.generated?.sections?.instructions?.content ?? '';
    nextModel.instructionsApproved = false;
  }
  const nextDraft = { ...draft, model: nextModel, edits: nextEdits };
  nextDraft.model = syncModelWithDraft(nextDraft);
  return nextDraft;
}

export function refreshSection(draft, id) {
  return resetSection(draft, id);
}

export function toggleSectionIncluded(draft, id, included) {
  if (!DOCUMENT_SECTIONS.includes(id)) return draft;
  const nextExcluded = { ...draft.excluded };
  if (included) delete nextExcluded[id];
  else nextExcluded[id] = true;
  const nextDraft = { ...draft, excluded: nextExcluded };
  nextDraft.model = syncModelWithDraft(nextDraft);
  return nextDraft;
}

export function getSectionView(draft, id) {
  const isIncluded = !draft.excluded[id];
  const generated = draft.generated?.sections?.[id];
  const edit = draft.edits[id];
  if (id === 'next') {
    const hasTask = Boolean(draft.model.next.objective?.trim());
    const isSupportingEdited = draft.supportingEdit !== null;
    const status = !isIncluded ? 'excluded'
      : draft.supportingOutdated ? 'outdated'
      : hasTask || isSupportingEdited ? 'edited'
      : draft.generated?.supportingInstructions ? 'auto'
      : 'empty';
    return {
      id,
      text: draft.model.next.objective || '',
      status,
      sourceNote: hasTask ? 'Task entered by developer' : 'Optional — export works without a task',
      hasGenerated: Boolean(draft.generated?.supportingInstructions),
      isEdited: hasTask || isSupportingEdited,
      isOutdated: Boolean(draft.supportingOutdated),
      isIncluded,
      needsApproval: false,
    };
  }
  const text = edit ? edit.text : (generated?.content ?? '');
  const needsApproval = id === 'instructions' && Boolean(text.trim()) && !draft.model.instructionsApproved;
  const status = !isIncluded ? 'excluded'
    : edit?.outdated ? 'outdated'
    : edit ? 'edited'
    : needsApproval ? 'review'
    : generated?.status || (text.trim() ? 'auto' : 'empty');
  return {
    id,
    text,
    status,
    sourceNote: edit?.imported
      ? 'Imported reference (unverified)'
      : edit
        ? (edit.outdated ? 'Edited · repository data changed' : 'Edited manually')
        : (generated?.sourceNote || 'No repository data detected'),
    hasGenerated: Boolean(generated?.content),
    isEdited: Boolean(edit),
    isOutdated: Boolean(edit?.outdated),
    isIncluded,
    needsApproval,
  };
}

export function hasDraftUserChanges(draft) {
  if (!draft) return false;
  if (Object.keys(draft.edits || {}).length > 0) return true;
  if (draft.supportingEdit !== null) return true;
  if (Object.keys(draft.excluded || {}).length > 0) return true;
  const m = draft.model;
  if (m.next.objective?.trim()) return true;
  if (NEXT_FIELDS.some((k) => k !== 'objective' && Boolean(m.next[k]?.trim()))) return true;
  if (m.tasks.length || m.decisions.length || m.restrictions.length || m.evidence.length || m.artifacts.length) return true;
  if (m.instructionsApproved) return true;
  return Object.values(m.provenance || {}).some((src) => src === 'user' || src === 'agent-claim' || src === 'recorded');
}

export function mergeHandoff(current, incoming, makeId) {
  const next = { ...current, project: { ...current.project }, next: { ...current.next },
    provenance: { ...current.provenance }, reportedProvenance: { ...current.reportedProvenance },
    draftSections: { ...(current.draftSections || {}) } };
  for (const [group, fields] of [['project', PROJECT_FIELDS], ['next', NEXT_FIELDS]]) {
    for (const key of fields) if (!next[group][key] && incoming[group][key]) {
      next[group][key] = incoming[group][key];
      next.provenance[group + '.' + key] = 'agent-claim';
      if (incoming.reportedProvenance?.[group + '.' + key])
        next.reportedProvenance[group + '.' + key] = incoming.reportedProvenance[group + '.' + key];
    }
  }
  for (const [sec, text] of Object.entries(incoming.draftSections || {})) {
    if (!next.draftSections[sec] && text) next.draftSections[sec] = text;
  }
  const taskIds = new Map(incoming.tasks.map((t) => [t.id, makeId()]));
  next.tasks = [...current.tasks, ...incoming.tasks.map((t) => ({ ...t, id: taskIds.get(t.id), source: 'agent-claim',
    dependencies: t.dependencies.split(',').map((id) => taskIds.get(id.trim())).filter(Boolean).join(', ') }))];
  for (const group of ['decisions', 'restrictions', 'evidence', 'artifacts']) {
    next[group] = [...current[group], ...incoming[group].map((row) => ({ ...row, id: makeId(), source: 'agent-claim',
      ...(group === 'restrictions' ? { approved: false } : {}),
      ...(group === 'evidence' ? { confirmed: false } : {}) }))];
  }
  return next;
}

const LIST_FIELDS = {
  tasks: ['id', 'title', 'status', 'priority', 'dependencies', 'criteria', 'verification', 'source'],
  decisions: ['id', 'title', 'approach', 'reason', 'alternatives', 'consequences', 'source'],
  restrictions: ['id', 'text', 'source'],
  evidence: ['id', 'kind', 'status', 'command', 'detail', 'origin', 'source'],
  artifacts: ['id', 'name', 'text', 'kind', 'format', 'source'],
};

export function validateHandoff(input, { imported = true } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Expected a handoff object.' };
  if (input.version !== HANDOFF_VERSION) return { error: 'Unsupported handoff schema version.' };
  const out = emptyHandoff();
  const read = (value) => typeof value === 'string' ? value.slice(0, 1000000) : '';
  for (const key of ['title', 'repository', 'instructions', 'supportingInstructions']) out[key] = read(input[key]);
  for (const key of ['sourceAgent', 'destinationAgent']) {
    if (typeof input[key] === 'string' && (AGENTS.includes(input[key]) || Object.hasOwn(AGENT_ALIASES, input[key]))) {
      out[key] = normalizeAgent(input[key]);
    }
  }
  for (const key of PROJECT_FIELDS) out.project[key] = read(input.project?.[key]);
  for (const key of NEXT_FIELDS) out.next[key] = read(input.next?.[key]);
  if (input.draftSections && typeof input.draftSections === 'object' && !Array.isArray(input.draftSections)) {
    for (const id of DOCUMENT_SECTIONS) {
      if (id !== 'next' && typeof input.draftSections[id] === 'string') {
        out.draftSections[id] = read(input.draftSections[id]);
      }
    }
  }
  if (Array.isArray(input.excludedSections)) {
    out.excludedSections = DOCUMENT_SECTIONS.filter((id) => input.excludedSections.includes(id));
  }
  for (const [key, value] of Object.entries(input.provenance || {}).slice(0, 100)) {
    if ((key.startsWith('project.') && PROJECT_FIELDS.includes(key.slice(8)) ||
      key.startsWith('next.') && NEXT_FIELDS.includes(key.slice(5))) && SOURCES.includes(value)) {
      out.provenance[key] = imported ? 'agent-claim' : value;
      const reported = input.reportedProvenance?.[key];
      if (imported) out.reportedProvenance[key] = SOURCES.includes(reported) ? reported : value;
      else if (SOURCES.includes(reported)) out.reportedProvenance[key] = reported;
    }
  }
  for (const [group, fields] of Object.entries(LIST_FIELDS)) {
    if (input[group] !== undefined && !Array.isArray(input[group])) return { error: 'Invalid ' + group + ' list.' };
    if ((input[group]?.length || 0) > 300) return { error: 'Too many ' + group + ' entries.' };
    out[group] = (input[group] || []).filter((v) => v && typeof v === 'object').map((item, index) => {
      const row = Object.fromEntries(fields.map((key) => [key, read(item[key])]));
      row.id = group + '-' + index;
      row.source = imported ? 'agent-claim' : SOURCES.includes(row.source) ? row.source : 'assumption';
      if (imported) row.reportedSource = SOURCES.includes(item.reportedSource) ? item.reportedSource :
        SOURCES.includes(item.source) ? item.source : 'assumption';
      else if (typeof item.reportedSource === 'string') row.reportedSource = read(item.reportedSource);
      if (group === 'tasks') {
        if (!TASK_STATES.includes(row.status)) row.status = 'Pending';
        if (!PRIORITIES.includes(row.priority)) row.priority = 'Medium';
      }
      if (group === 'evidence') {
        if (!VERIFICATION_STATES.includes(row.status)) row.status = 'Unknown';
        row.confirmed = !imported && item.confirmed === true && row.source === 'recorded';
      }
      if (group === 'restrictions') row.approved = !imported && item.approved === true;
      return row;
    });
    if (group === 'tasks') {
      const ids = new Map((input.tasks || []).map((t, i) => [t?.id, 'tasks-' + i]));
      out.tasks = out.tasks.map((t) => ({ ...t, dependencies: t.dependencies.split(',').map((id) => ids.get(id.trim())).filter(Boolean).join(', ') }));
    }
  }
  out.instructionsApproved = !imported && input.instructionsApproved === true;
  if (Array.isArray(input.included)) out.included = SECTIONS.filter((s) => input.included.includes(s));
  return { model: out };
}
