import { emptyHandoff, makeDecision, makeEvidence, makeTask, validateHandoff } from './model.js';

export const IMPORT_LIMIT = 1_000_000;

export function parseHandoffJson(text) {
  if (text.length > IMPORT_LIMIT) return { error: 'Import exceeds the 1 million character limit.' };
  try { return validateHandoff(JSON.parse(text)); }
  catch { return { error: 'The JSON could not be read.' }; }
}

// Recognize a small set of report conventions. Every extracted item remains a claim.
export function parseAgentReport(text) {
  if (text.length > IMPORT_LIMIT) return { error: 'Import exceeds the 1 million character limit.' };
  const model = emptyHandoff();
  let section = '', index = 0;
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const heading = raw.match(/^#{1,6}\s+(.+?)\s*$/) ||
      raw.match(/^\s*((?:completed|pending|blocked|in.progress|next|development|architecture|implementation|test|tests|build|lint|verification|browser)[\w -]*)\s*:\s*$/i);
    if (heading) { section = heading[1].toLowerCase(); continue; }
    const summary = raw.match(/^\s*(build|tests?|lint|browser)\s*:\s*(.+)$/i);
    if (summary) section = summary[1].toLowerCase();
    const bullet = raw.match(/^\s*(?:[-*]|\d+\.)\s+(?:\[([ xX])\]\s*)?(.+?)\s*$/) ||
      (summary ? [summary[0], undefined, summary[2]] : null);
    if (!bullet) continue;
    const value = bullet[2].slice(0, 2000);
    if (/decision|architecture/.test(section)) {
      model.decisions.push({ ...makeDecision('import-' + index++), title: value, source: 'agent-claim' });
    } else if (/build|test|lint|verification|browser/.test(section)) {
      const status = /\b(fail|failed|failure)\b/i.test(value) ? 'Failed'
        : /\b(not|never|no)\b.{0,24}\b(run|pass|passed|success|successful)\b/i.test(value) ? 'Unknown'
        : /\b(pass|passed|success|successful)\b/i.test(value) ? 'Passed' : 'Unknown';
      const kind = /lint/.test(section) ? 'Lint' : /build/.test(section) ? 'Build'
        : /browser/.test(section) ? 'Browser' : 'Tests';
      model.evidence.push({ ...makeEvidence('import-' + index++), kind, status, detail: value, origin: 'Imported report',
        source: 'agent-claim', confirmed: false });
    } else if (/task|progress|completed|pending|blocked|implementation|next/.test(section) || bullet[1] !== undefined) {
      const status = bullet[1]?.toLowerCase() === 'x' || /completed|done/.test(section) ? 'Completed'
        : /blocked/.test(section) ? 'Blocked' : /in.progress/.test(section) ? 'In progress' : 'Pending';
      model.tasks.push({ ...makeTask('import-' + index++), title: value, status, source: 'agent-claim' });
    }
  }
  if (!model.tasks.length && !model.decisions.length && !model.evidence.length && text.trim()) {
    model.project.issues = text.trim().slice(0, 100000);
    model.provenance['project.issues'] = 'agent-claim';
  }
  model.tasks = model.tasks.slice(0, 300);
  model.decisions = model.decisions.slice(0, 300);
  model.evidence = model.evidence.slice(0, 300);
  const files = [...new Set(text.match(/\b[\w.-]+(?:\/[\w.-]+)+\.[a-zA-Z0-9]+\b/g) || [])].slice(0, 100);
  if (files.length) {
    model.next.files = files.join('\n');
    model.provenance['next.files'] = 'agent-claim';
  }
  return { model, extractedFiles: files.length };
}
