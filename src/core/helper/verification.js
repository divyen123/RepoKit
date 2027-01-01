import { MAX_FILE_BYTES } from '../ignoreRules.js';
import { cleanNote } from './report.js';

// Strip terminal colour sequences from the reporter before masking and displaying messages.
const colors = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g');
const clean = (text) => typeof text === 'string' ? cleanNote(text.slice(0, 3000).replace(colors, '')).slice(0, 250) : '';
const list = (value) => Array.isArray(value) ? value : [];
const allowed = ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'];
const failure = (status) => status === 'failed' || status === 'timedOut';

function failedStep(steps, parent = '') {
  for (const [i, step] of list(steps).entries()) {
    const position = parent + (i + 1);
    const deeper = failedStep(step?.steps, position + '.');
    if (deeper) return deeper;
    if (step?.error) return { position, name: clean(step.title), message: clean(step.error.message) };
  }
}

export function readTestResults(text) {
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw new Error('Use a Playwright JSON report up to 500 KB.');
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Enter valid JSON.'); }
  const rows = [];
  function visit(suites, parents = [], identity = []) {
    if (parents.length > 40) throw new Error('Too many nested test suites.');
    for (const suite of list(suites)) {
      const group = [...parents, clean(suite?.title)];
      const titles = [...identity, suite?.title];
      for (const spec of list(suite?.specs)) for (const entry of list(spec?.tests)) {
        if (typeof spec.title !== 'string' || !spec.title.trim() || !Array.isArray(entry?.results)) continue;
        const name = [...group, clean(spec.title), clean(entry.projectName)].filter(Boolean).join(' › ');
        // Compare the full identity locally. Redacted or shortened display names can collide.
        const key = JSON.stringify([spec.file, titles, spec.title, entry.projectId, entry.projectName]);
        const attempts = entry.results.map((item) => {
          const status = allowed.includes(item?.status) ? item.status : 'unknown';
          const step = failure(status) && failedStep(item.steps);
          const message = step?.message || clean(item?.error?.message || item?.errors?.[0]?.message);
          const detail = (pattern) => pattern.exec(message)?.[1]?.trim() || '';
          return { status, step: step?.name || '', position: step?.position || '', message,
            expected: detail(/^Expected(?: string| substring| pattern)?:\s*(.*)$/im),
            actual: detail(/^Received(?: string)?:\s*(.*)$/im), duration: Number.isFinite(item?.duration) ? item.duration : null };
        });
        const outcome = attempts.at(-1)?.status || 'unknown';
        const flaky = entry.status === 'flaky' || (outcome === 'passed' && attempts.some((item) => failure(item.status)));
        const invalid = !!list(data.errors).length || (entry.expectedStatus && entry.expectedStatus !== 'passed') ||
          (entry.status === 'unexpected' && outcome === 'passed');
        rows.push({ key, name, attempts, status: invalid ? 'review' : flaky ? 'flaky' : outcome });
      }
      visit(suite?.suites, group, titles);
    }
  }
  visit(data?.suites);
  if (!rows.length) throw new Error('No tests found. Export results with Playwright’s JSON reporter.');
  const counts = new Map();
  for (const row of rows) counts.set(row.key, (counts.get(row.key) || 0) + 1);
  for (const row of rows) if (counts.get(row.key) > 1) row.status = 'review';
  return rows;
}

export function verification(before, after, fixed) {
  if (before && after && before.key !== after.key) return 'Different tests';
  if (before?.status === 'failed' && after?.status === 'passed' && after.attempts.length === 1) return 'Verified';
  if (after?.status === 'failed') return before?.status === 'failed' ? 'Still failing' : 'Failed';
  if (after) return 'Review';
  if (fixed) return 'Fixed · awaiting test';
  if (before?.status === 'failed') return 'Reproduced';
  return before ? 'Review' : 'Reported';
}

export function verificationReport(before, after, fixed) {
  const summary = (row) => row && ({ name: row.name, status: row.status,
    attempts: row.attempts.map(({ status, position, duration }) => ({ status, position, duration })) });
  return { status: verification(before, after, fixed), before: summary(before), after: summary(after) };
}
