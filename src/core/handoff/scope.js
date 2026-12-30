import { matchesIgnorePattern, normalizeRelPath, shouldIgnorePath } from '../ignoreRules.js';
import { analyzeImpact, SCENARIOS } from '../impact/engine.js';

export const SCOPE_FILE = 'repokit-scope.json';
const KIND = 'repokit-scope';
export const SCOPE_LIMIT = 20_000_000;
/** The handoff itself, saved in the project for the agent to read. */
const OWN_FILES = /^(?:repokit-handoff\/.+|HANDOFF\.md|handoff(?:-manifest)?\.json|repokit-scope\.json)$/;
/** Enough to notice a change, too short to test guesses of a secret against. */
const SHORT = 4;

/** Worst first. The order the results are listed in. */
export const SCOPE_LEVELS = [
  { id: 'protected', label: 'Protected', hint: 'You asked for these to stay as they were.' },
  { id: 'outside', label: 'Outside the plan', hint: 'Nothing in the plan leads to these files.' },
  { id: 'linked', label: 'Not planned, but linked', hint: 'These connect directly to a file the plan covers.' },
  { id: 'predicted', label: 'Predicted', hint: 'These depend on the files you planned to change.' },
  { id: 'planned', label: 'Planned', hint: 'You listed these as files to change.' },
];

/** A 64-bit fingerprint for noticing changes. Line endings do not count. */
export function fingerprint(text) {
  const body = String(text).replace(/\r\n/g, '\n');
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < body.length; i += 1) {
    const code = body.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [b, a].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Paths, folders or patterns typed one per line, as a plain list, a Markdown list or in backticks. */
export function readPaths(text) {
  return [...new Set(String(text || '').split(/\r?\n|,/)
    .map((line) => normalizeRelPath(line.trim().replace(/^[-*]\s+/, '').replace(/^`|`$/g, '').trim()).replace(/\/+$/, ''))
    .filter(Boolean))];
}

/** A planned folder covers only itself, so `src` never excuses a change in `apps/server/src`. */
export const covers = (entry, path) => (/[*?]/.test(entry) ? matchesIgnorePattern(path, entry) : path === entry || path.startsWith(`${entry}/`));
/** Protection is wider: a name guards every file or folder called that. */
const guards = (entry, path) => matchesIgnorePattern(path, entry);

/** Turns a Change Impact result into a plan: where the change is made, and what depends on it. */
export function scopeFromImpact(impact, checklist) {
  const files = impact.findings.filter((f) => !f.virtual);
  const starts = (f) => f.relationship === 'target' || f.relationship === 'definition';
  const scenario = SCENARIOS.find((s) => s.id === impact.scenario);
  const steps = checklist && [
    `Complete the ${scenario?.label.toLowerCase() || 'change'} for ${impact.targets.slice(0, 4).join(', ')}${impact.symbol ? ' · ' + impact.symbol : ''}.`,
    checklist.guidance,
    ...checklist.tests.slice(0, 5).map((path) => `Review and run ${path}.`),
    ...checklist.commands.slice(0, 5).map(({ command, manifest }) => `Verify with ${command} in the directory of ${manifest}.`),
    'Report the checks you ran and any remaining risks.',
  ].filter(Boolean);
  return {
    ...(steps && { steps }),
    label: impact.targets.length > 1 ? `${impact.targets[0]} and ${impact.targets.length - 1} more` : impact.targets[0] || '',
    planned: files.filter(starts).map((f) => f.path),
    predicted: files.filter((f) => !starts(f)).map((f) => ({ path: f.path, reason: f.evidence || '' })),
  };
}

/**
 * The files an agent is expected to change. `paths` are the project's files, `typed` is what the user
 * entered, and `sent` is a plan from Change Impact. `preview` is only for the screen.
 */
export function buildScopePlan({ analysis = null, paths = [], typed = '', protectedText = '', sent = null }) {
  const entries = readPaths(typed), guarded = readPaths(protectedText);
  const found = new Map(entries.map((entry) => [entry, paths.filter((path) => covers(entry, path))]));
  const typedFiles = [...new Set([...found.values()].flat())];
  const plannedFiles = new Set([...(sent?.planned || []), ...typedFiles]);
  const predicted = new Map((sent?.predicted || []).map((item) => [item.path, item.reason]));
  if (analysis && typedFiles.length) {
    for (const f of analyzeImpact(analysis, { targets: typedFiles, depth: 3, limit: 1000 }).findings) {
      if (!predicted.has(f.path)) predicted.set(f.path, f.evidence);
    }
  }
  for (const path of plannedFiles) predicted.delete(path);
  const isGuarded = (path) => guarded.some((entry) => guards(entry, path));
  return {
    label: sent?.label || '',
    ...(sent?.steps && { steps: sent.steps }),
    planned: [...new Set([...(sent?.planned || []), ...entries])],
    predicted: [...predicted].map(([path, reason]) => ({ path, reason })),
    protected: guarded,
    preview: {
      files: plannedFiles.size,
      fresh: entries.filter((entry) => !found.get(entry).length),
      guardedFiles: paths.filter(isGuarded).length,
      unmatched: guarded.filter((entry) => !paths.some((path) => guards(entry, path))),
      conflicts: [...plannedFiles, ...predicted.keys()].filter(isGuarded),
    },
  };
}

/** Records every file as it is now. Contents are never kept. `unread` lists `[path, size]` of skipped files. */
export function saveStartingPoint({ repository = '', files, unread = [], ignore = [], plan, readAt = Date.now() }) {
  const { label, planned, predicted, protected: guarded } = plan;
  return {
    repository,
    readAt: new Date(readAt).toISOString(),
    ignore,
    plan: { label, planned, predicted, protected: guarded, ...(plan.steps && { steps: plan.steps }) },
    files: new Map(Object.values(files).map((file) => {
      const print = fingerprint(file.content);
      return [file.path, file.isSecretFile || file.secrets?.length ? print.slice(0, SHORT) : print];
    })),
    unread: new Map(unread),
  };
}

export function writeScopeFile(start) {
  const { repository, readAt, ignore, plan } = start;
  return JSON.stringify({ kind: KIND, version: 1, repository, readAt, ignore, plan,
    files: Object.fromEntries(start.files), unread: Object.fromEntries(start.unread) }, null, 1);
}

export function readScopeFile(text) {
  if (text.length > SCOPE_LIMIT) return { error: 'This scope file is larger than 20 MB.' };
  let data;
  try { data = JSON.parse(text); } catch { return { error: 'This file is not valid JSON.' }; }
  if (data?.kind !== KIND) return { error: 'This is not a RepoKit scope file.' };
  if (data.version !== 1) return { error: 'This scope file comes from a different version of RepoKit.' };
  const words = (list) => (Array.isArray(list) ? list.filter((item) => typeof item === 'string' && item) : []);
  const files = new Map(Object.entries(data.files || {})), unread = new Map(Object.entries(data.unread || {}));
  const planned = words(data.plan?.planned);
  // A damaged fingerprint would report a file as changed or hide a change, so nothing is guessed.
  if (!files.size || !planned.length || Number.isNaN(Date.parse(data.readAt))
    || ![...files.values()].every((print) => /^(?:[\da-f]{4}|[\da-f]{16})$/.test(print))
    || ![...unread.values()].every(Number.isFinite)) return { error: 'This scope file is damaged.' };
  return { start: {
    repository: String(data.repository || ''),
    readAt: data.readAt,
    ignore: words(data.ignore),
    plan: {
      label: String(data.plan.label || ''),
      ...(Array.isArray(data.plan.steps) && { steps: words(data.plan.steps).slice(0, 13) }),
      planned,
      predicted: (Array.isArray(data.plan.predicted) ? data.plan.predicted : [])
        .filter((item) => typeof item?.path === 'string').map((item) => ({ path: item.path, reason: String(item.reason || '') })),
      protected: words(data.plan.protected),
    },
    files,
    unread,
  } };
}

/** What differs between the starting point and the project now, before the plan is considered. */
function findChanges(start, { files, unread, ignore }) {
  const now = new Map(Object.values(files).map((file) => [file.path, fingerprint(file.content)]));
  const nowUnread = new Map(unread), changes = [];
  let ignored = 0, unreadable = 0;
  for (const path of new Set([...start.files.keys(), ...start.unread.keys(), ...now.keys(), ...nowUnread.keys()])) {
    const was = start.files.get(path), is = now.get(path), wasSize = start.unread.get(path), isSize = nowUnread.get(path);
    const existed = was !== undefined || wasSize !== undefined, exists = is !== undefined || isSize !== undefined;
    if (wasSize < 0 || isSize < 0) unreadable += 1;
    else if (existed && exists) {
      if (was !== undefined && is !== undefined) { if (!is.startsWith(was)) changes.push({ path, change: 'edited' }); }
      else if (wasSize !== isSize) changes.push({ path, change: 'edited', bySize: true });
    } else if (shouldIgnorePath(path, existed ? ignore : start.ignore)) ignored += 1;
    else changes.push({ path, change: existed ? 'deleted' : 'added' });
  }
  // The same content under a new name is a move, unless the file is empty.
  const empty = fingerprint('');
  for (const gone of changes.filter((c) => c.change === 'deleted')) {
    const print = start.files.get(gone.path);
    if (!print || print.length === SHORT || print === empty) continue;
    const moved = changes.find((c) => c.change === 'added' && now.get(c.path) === print);
    if (moved) { Object.assign(moved, { change: 'moved', from: gone.path }); changes.splice(changes.indexOf(gone), 1); }
  }
  return { changes, ignored, unreadable };
}

/** How a changed file is tied to a planned or predicted file that changed too. */
function findLink(path, expected, byPath) {
  const file = byPath.get(path);
  const user = file?.incoming.find((p) => expected.has(p));
  if (user) return `Imported by ${user}.`;
  const tested = [...expected].find((p) => byPath.get(p)?.relatedTests?.includes(path));
  if (tested) return `Test for ${tested}.`;
  const used = file?.outgoing.find((p) => expected.has(p));
  return used ? `Imports ${used}.` : '';
}

/** Sorts every changed file into planned, predicted, linked, outside the plan, or protected. */
export function compareScope(start, { files, unread = [], ignore = [], analysis = null }) {
  const { plan } = start, { changes, ignored, unreadable } = findChanges(start, { files, unread, ignore });
  const predicted = new Map(plan.predicted.map((item) => [item.path, item.reason]));
  const touched = new Set(changes.flatMap((c) => [c.path, c.from]).filter(Boolean));
  for (const item of changes) {
    const names = [item.path, item.from].filter(Boolean);
    const planned = names.some((path) => plan.planned.some((entry) => covers(entry, path)));
    const guard = plan.protected.find((entry) => names.some((path) => guards(entry, path)));
    const expected = names.find((path) => predicted.has(path));
    if (guard) Object.assign(item, { level: 'protected', reason: `You protected ${guard}.${planned || expected ? ' The plan includes this file too.' : ''}` });
    else if (planned) Object.assign(item, { level: 'planned', reason: '' });
    else if (expected) Object.assign(item, { level: 'predicted', reason: predicted.get(expected) });
    else if (OWN_FILES.test(item.path)) Object.assign(item, { level: 'planned', reason: 'A handoff file from RepoKit.' });
  }
  const expected = new Set(changes.filter((c) => c.level === 'planned' || c.level === 'predicted').map((c) => c.path));
  const byPath = new Map((analysis?.files || []).map((file) => [file.path, file]));
  for (const item of changes.filter((c) => !c.level)) {
    const link = findLink(item.path, expected, byPath);
    Object.assign(item, link ? { level: 'linked', reason: link } : { level: 'outside', reason: '' });
  }
  const order = SCOPE_LEVELS.map((level) => level.id);
  changes.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || a.path.localeCompare(b.path));
  return {
    changes,
    counts: Object.fromEntries(order.map((id) => [id, changes.filter((c) => c.level === id).length])),
    untouched: plan.planned.filter((entry) => ![...touched].some((path) => covers(entry, path))),
    unchangedPredictions: plan.predicted.filter((item) => !touched.has(item.path)).length,
    ignored,
    unreadable,
  };
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function scopeSummary({ changes, counts }) {
  if (!changes.length) return 'No files changed since the starting point.';
  const total = `${plural(changes.length, 'file')} changed`;
  const flagged = [counts.protected && plural(counts.protected, 'protected file'), counts.outside && `${plural(counts.outside, 'file')} outside the plan`].filter(Boolean);
  const linked = counts.linked && `${plural(counts.linked, 'file')} not in the plan but linked to it`;
  if (!flagged.length && !linked) return `${total}, all within the plan.`;
  return `${total}, including ${[...flagged, linked].filter(Boolean).join(', ').replace(/, (?=[^,]*$)/, ' and ')}.`;
}

export const describeChange = (item) => [
  item.from ? `Moved from ${item.from}` : item.change[0].toUpperCase() + item.change.slice(1),
  item.bySize && 'compared by size',
].filter(Boolean).join(', ');

export function scopeReport(start, result) {
  const lines = ['# Scope check', '', `Project: ${start.repository || 'Unnamed'}`, `Starting point: ${start.readAt}`,
    ...(start.plan.label ? [`Planned change: ${start.plan.label}`] : []), '', scopeSummary(result)];
  for (const { id, label } of SCOPE_LEVELS) {
    const items = result.changes.filter((c) => c.level === id);
    if (items.length) lines.push('', `## ${label} (${items.length})`, '', ...items.map((c) => `- \`${c.path}\`: ${describeChange(c)}.${c.reason ? ` ${c.reason}` : ''}`));
  }
  if (result.untouched.length) lines.push('', `## Planned but not changed (${result.untouched.length})`, '', ...result.untouched.map((path) => `- \`${path}\``));
  lines.push('', 'Predictions come from static analysis and can miss links. Ignored files are not compared.');
  return lines.join('\n') + '\n';
}

/** The plan as the agent reads it in HANDOFF.md. */
export function scopeSection(plan, limit = 40) {
  if (!plan?.planned.length) return '';
  const list = (paths) => [...paths.slice(0, limit).map((path) => `- \`${path}\``), ...(paths.length > limit ? [`- and ${paths.length - limit} more`] : [])].join('\n');
  return [
    ...(plan.steps?.length ? ['Change and verification', plan.steps.map((line) => '- ' + line).join('\n')] : []),
    `Change only these files${plan.predicted.length ? ' and, where needed, the ones that depend on them' : ''}:`,
    list(plan.planned),
    ...(plan.predicted.length ? ['These depend on them and may need changes too:', list(plan.predicted.map((item) => item.path))] : []),
    'The developer compares the project with this list afterwards. If you have to change anything else, name the file and the reason in your report.',
  ].join('\n\n');
}
