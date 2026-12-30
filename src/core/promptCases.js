export const MAX_CASES = 50;

export function promptRecord(version) {
  return {
    slug: version.id.toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
    version: Number(version.id.replace(/\D/g, '')) || 1,
    label: version.label,
    systemPrompt: version.systemPrompt || '',
    userTemplate: version.userTemplate,
  };
}

export function matchingPrompt(saved, version) {
  const fields = Object.entries(promptRecord(version));
  return saved.find((record) => record.id && fields.every(([key, value]) => record[key] === value));
}

// Only variables referenced by this version should leave the browser in a live run.
export function inputsFor(input, names) {
  return Object.fromEntries(names.map((name) => [name, Object.hasOwn(input, name) ? input[name] : '']));
}

export function caseProblem({ input, expected }, names, evaluator) {
  const missing = names.filter((name) => !Object.hasOwn(input, name) || !String(input[name] ?? '').trim());
  if (missing.length) return `Enter a value for ${missing.join(', ')}.`;
  if (['contains', 'exact'].includes(evaluator.type) && !expected.trim()) return 'Enter the expected answer.';
  if (evaluator.type === 'regex') {
    const pattern = (evaluator.pattern || expected).trim();
    if (!pattern) return 'Enter a regular expression.';
    try { new RegExp(pattern, 'i'); } catch { return 'Check the regular expression.'; }
  }
  return '';
}

export function liveCases(cases, names, evaluator) {
  if (!cases.length || cases.length > MAX_CASES) return { problem: `Use between 1 and ${MAX_CASES} test cases.` };
  for (const [i, item] of cases.entries()) {
    const issue = caseProblem(item, names, evaluator);
    if (issue) return { problem: `Case ${i + 1} · ${issue}` };
  }
  return { cases: cases.map(({ id, input, expected }) => ({ id, variables: inputsFor(input, names), expected })) };
}

export function recordAnswer(item, version, modelId, cell) {
  const key = `${version.id}|${modelId}`;
  return { ...item, outputs: { ...item.outputs, [key]: cell ? { ...cell, version } : null } };
}

export function applyLiveResults(cases, submitted, version, modelId, results) {
  return cases.map((item) => {
    const result = results.find((row) => row.caseId === item.id);
    if (!result || !submitted.includes(item)) return item;
    const { actual, latencyMs, inputTokens, outputTokens, cached } = result;
    return recordAnswer(item, version, modelId, { text: actual, latencyMs, inputTokens, outputTokens, source: cached ? 'Cached' : 'Live' });
  });
}

export function compareAnswers(before, after) {
  if (!before.tested || !after.tested) return null;
  return {
    outcome: before.pass === after.pass ? (after.pass ? 'Both pass' : 'Both fail') : after.pass ? 'Improved' : 'Regressed',
    costDelta: after.costUsd - before.costUsd,
  };
}
