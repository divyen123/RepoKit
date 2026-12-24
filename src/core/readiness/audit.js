import { redactSecrets } from '../secretLinter.js';
import { CATEGORIES, ENGINE_VERSION, evaluateRules } from './rules.js';

export const METHODOLOGY = 'Category weights are 15/20/20/20/15/10. Applicable rule weights are normalized within each category. Pass earns full credit, warning earns half, and fail earns zero. Not assessed rules reduce coverage and are excluded from the score denominator. Not applicable rules are excluded. Scores below 85% coverage are provisional; below 30% coverage no score is shown. These are product-defined heuristics.';

const CREDIT = { pass: 1, warning: 0.5, fail: 0 };
const round = (n) => Math.round(n * 10) / 10;

export function classifyScore(score) {
  if (score === null) return 'Insufficient assessment';
  if (score >= 90) return 'Excellent preparedness';
  if (score >= 75) return 'Well prepared';
  if (score >= 60) return 'Needs improvement';
  if (score >= 40) return 'Limited preparedness';
  return 'Significant preparation needed';
}

export function scoreRules(rules) {
  let earned = 0, assessed = 0, applicable = 0;
  const categories = CATEGORIES.map((category) => {
    const group = rules.filter((r) => r.category === category.id);
    const relevant = group.filter((r) => r.status !== 'not applicable');
    const totalWeight = relevant.reduce((n, r) => n + r.weight, 0);
    const checked = relevant.filter((r) => Object.hasOwn(CREDIT, r.status));
    const checkedWeight = checked.reduce((n, r) => n + r.weight, 0);
    const points = totalWeight ? category.weight * checked.reduce((n, r) => n + r.weight * CREDIT[r.status], 0) / totalWeight : 0;
    const capacity = totalWeight ? category.weight * checkedWeight / totalWeight : 0;
    earned += points;
    assessed += capacity;
    if (totalWeight) applicable += category.weight;
    return { ...category, earned: round(points), assessed: round(capacity), available: totalWeight ? category.weight : 0,
      percentage: capacity ? round(100 * points / capacity) : null,
      findings: group.filter((r) => r.status === 'warning' || r.status === 'fail').length, rules: group };
  });
  const coverage = applicable ? round(100 * assessed / applicable) : 0;
  const score = assessed && coverage >= 30 ? round(100 * earned / assessed) : null;
  const counts = Object.fromEntries(['pass', 'warning', 'fail', 'not applicable', 'not assessed'].map((s) =>
    [s, rules.filter((r) => r.status === s).length]));
  return { score, coverage, provisional: coverage < 85, classification: classifyScore(score),
    earned: round(earned), assessed: round(assessed), available: applicable, categories, counts };
}

export function improvementPlan(rules) {
  const actual = scoreRules(rules);
  return rules.filter((r) => ['warning', 'fail'].includes(r.status) && r.remediation).map((r) => {
    const proposed = scoreRules(rules.map((item) => item.id === r.id ? { ...item, status: 'pass' } : item));
    const impact = actual.score === null || proposed.score === null
      ? Math.max(0, proposed.earned - actual.earned) : Math.max(0, proposed.score - actual.score);
    const confidence = { high: 1, medium: 0.75, low: 0.4 }[r.confidence] || 0.4;
    const effort = { Small: 1, Medium: 2, Large: 3 }[r.effort] || 2;
    const priority = r.status === 'fail' && r.confidence === 'high' && impact >= 2 ? 'Critical improvements'
      : effort === 1 && confidence >= 0.75 ? 'Quick wins'
        : confidence >= 0.75 ? 'Recommended improvements' : 'Optional enhancements';
    return { id: r.id, title: r.title, category: r.category, remediation: r.remediation, effort: r.effort,
      confidence: r.confidence, paths: r.paths, priority, impact: round(impact), rank: impact * confidence / effort };
  }).sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id));
}

export function simulateScore(rules, selectedIds) {
  const selected = new Set(selectedIds);
  return scoreRules(rules.map((r) => selected.has(r.id) && ['warning', 'fail'].includes(r.status)
    ? { ...r, status: 'pass' } : r));
}

export function runAudit({ name, analysis, files, patterns = [], timestamp = new Date().toISOString() }) {
  const rules = evaluateRules(analysis, files, patterns);
  return { repository: name || 'local-repo', timestamp, version: ENGINE_VERSION, methodology: METHODOLOGY,
    fingerprint: analysis.fingerprint, ...scoreRules(rules), rules, improvements: improvementPlan(rules),
    limitations: [
      'This is a heuristic preparedness assessment. It does not establish code correctness, test results or AI accuracy.',
      'Static analysis covers supported languages and conventions. Documentation checks use text patterns.',
      'Security and privacy checks are not assessed. The score is provisional.',
      'No repository code or scripts were executed.',
    ] };
}

// Reports contain rule-generated evidence only. Source excerpts are never copied.
export function reportJson(audit) {
  return JSON.stringify(audit, null, 2);
}

export function reportMarkdown(audit) {
  const lines = ['# AI readiness audit', '', 'Repository: ' + audit.repository, 'Timestamp: ' + audit.timestamp,
    'Engine: ' + audit.version, '', '## Results',
    'Readiness: ' + (audit.score === null ? 'Not available' : audit.score + '/100') + (audit.provisional ? ' (provisional)' : ''),
    'Classification: ' + audit.classification, 'Assessment coverage: ' + audit.coverage + '%', '',
    '## Methodology', audit.methodology, '', '## Categories'];
  for (const c of audit.categories) lines.push('- ' + c.title + ' · ' + c.earned + ' / ' + c.available +
    ' points · ' + (c.percentage === null ? 'unassessed' : c.percentage + '% of assessed points'));
  lines.push('', '## Checks');
  for (const r of audit.rules) {
    lines.push('### ' + r.id + ' · ' + r.title, 'Status: ' + r.status + ' · Confidence: ' + r.confidence,
      r.evidence, ...(r.paths.length ? ['Files: ' + r.paths.map((p) => '`' + p.replace(/[`\r\n]/g, '_') + '`').join(', ')] : []),
      ...(r.remediation ? ['Suggestion: ' + r.remediation] : []), '');
  }
  lines.push('## Improvement plan');
  for (const item of audit.improvements) lines.push('- ' + item.id + ' · ' + item.remediation + ' · Effort estimate ' + item.effort);
  lines.push('', '## Limitations', ...audit.limitations.map((l) => '- ' + l));
  return lines.join('\n');
}

export function remediationPrompt(audit, ids = audit.improvements.map((i) => i.id)) {
  const selected = new Set(ids);
  return ['Review the following repository preparedness suggestions. Verify each against the project before making changes.',
    ...audit.improvements.filter((i) => selected.has(i.id)).map((i) =>
      '- ' + i.id + ' · ' + i.title + ' · ' + i.remediation + (i.paths.length ? ' Files: ' + i.paths.join(', ') : '')),
    'Run the project’s documented verification steps after any changes.'].join('\n');
}

export function diffAudits(previous, current) {
  if (!previous || !current) return null;
  const prevMap = new Map((previous.rules || []).map((r) => [r.id, r]));
  const resolved = [];
  const regressed = [];

  for (const rule of current.rules || []) {
    const prev = prevMap.get(rule.id);
    if (!prev) continue;
    const wasBad = prev.status === 'fail' || prev.status === 'warning';
    const isGood = rule.status === 'pass';
    const wasGood = prev.status === 'pass';
    const isBad = rule.status === 'fail' || rule.status === 'warning';
    if (wasBad && isGood) resolved.push({ id: rule.id, title: rule.title, from: prev.status, to: rule.status });
    else if (wasGood && isBad) regressed.push({ id: rule.id, title: rule.title, from: prev.status, to: rule.status });
  }

  const scoreDelta = previous.score !== null && current.score !== null
    ? round(current.score - previous.score)
    : null;
  const coverageDelta = round((current.coverage || 0) - (previous.coverage || 0));

  return {
    previousScore: previous.score,
    currentScore: current.score,
    scoreDelta,
    coverageDelta,
    resolved,
    regressed,
  };
}

export function buildFixPackage({ rule, audit, files = {}, agentsMdText = '' }) {
  if (!rule) return '';
  const lines = [
    `# Readiness Fix Package: ${rule.title}`,
    '',
    `- **Repository:** ${audit?.repository || 'local-repo'}`,
    `- **Rule:** ${rule.id} (${rule.status}, ${rule.confidence} confidence)`,
    `- **Suggested fix:** ${rule.remediation || 'Review rule evidence and address accordingly.'}`,
    `- **Evidence:** ${rule.evidence || 'See referenced files below.'}`,
    '',
  ];

  const instructions = String(agentsMdText || '').trim();
  if (instructions) {
    lines.push('## Project Instructions (AGENTS.md)', '', redactSecrets(instructions).text, '');
  }

  const refPaths = Array.from(new Set(rule.paths || [])).filter((p) => files[p]).slice(0, 6);
  if (refPaths.length > 0) {
    lines.push('## Referenced Files (Secrets Redacted)', '');
    for (const p of refPaths) {
      // Redact before cutting, so a secret split by the limit is still recognised.
      const content = redactSecrets(String(files[p].content || '')).text.slice(0, 6000);
      lines.push(`### \`${p}\``, '', '```', content, '```', '');
    }
  }

  lines.push(
    '## Verification',
    '- Fix only the scoped issue above and preserve unrelated behavior.',
    '- Run the project lint, test, and build commands and report actual results.',
  );
  return lines.join('\n');
}
