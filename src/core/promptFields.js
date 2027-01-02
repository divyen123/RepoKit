import { MODEL_CATALOG, recordedAnswer } from './promptEval.js';

export const fieldRules = [
  { path: 'category', type: 'exact', setting: '', weight: '3' },
  { path: 'priority', type: 'allowed', setting: '["low","medium","high"]', weight: '1' },
  { path: 'summary', type: 'ignore', setting: '', weight: '1' },
];
export const ruleTypes = { exact: 'Exact match', number: 'Numeric tolerance', allowed: 'Allowed values', ignore: 'Ignore' };

function parse(text) {
  try { return JSON.parse(text); } catch { return undefined; }
}

function read(value, segments) {
  for (const key of segments) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

function compile(rules) {
  const paths = new Set(), active = [];
  for (const [i, rule] of rules.entries()) {
    const path = rule.path.trim(), prefix = 'Rule ' + (i + 1) + ' · ';
    if (!path || path.split('.').some((s) => !s.trim())) return { error: prefix + 'Enter a field path such as result.score.' };
    if (paths.has(path)) return { error: prefix + 'Use each path once.' };
    paths.add(path);
    if (!Object.hasOwn(ruleTypes, rule.type)) return { error: prefix + 'Select a rule.' };
    if (rule.type === 'ignore') continue;
    const weight = Number(rule.weight);
    if (!Number.isFinite(weight) || weight <= 0 || weight > 1000) return { error: prefix + 'Use a positive weight up to 1000.' };
    const option = parse(rule.setting);
    if (rule.type === 'number' && (!Number.isFinite(option) || option < 0)) return { error: prefix + 'Enter a non-negative tolerance.' };
    if (rule.type === 'allowed' && (!Array.isArray(option) || !option.length || option.some((v) => v !== null && typeof v === 'object'))) {
      return { error: prefix + 'Provide a JSON array of allowed values, such as ["low","high"].' };
    }
    active.push({ path, type: rule.type, weight, option, segments: path.split('.') });
  }
  return active.length ? { active } : { error: 'Add at least one scored field.' };
}

function evaluate(rule, actual, expected) {
  if (actual === undefined) return 'Invalid JSON';
  const value = read(actual, rule.segments);
  if (value === undefined) return 'Missing field';
  if (rule.type === 'allowed') return rule.option.includes(value) ? 'Pass' : 'Not allowed';
  const target = expected && typeof expected === 'object' ? read(expected, rule.segments) : expected;
  if (target === undefined) return 'Missing expectation';
  if (rule.type === 'number') {
    if (!Number.isFinite(target) || !Number.isFinite(value)) return 'Number required';
    const difference = Math.abs(value - target);
    return difference <= rule.option || (rule.option > 0 && difference - rule.option <= Number.EPSILON * Math.max(Math.abs(target), Math.abs(value))) ? 'Pass' : 'Outside tolerance';
  }
  if (target !== null && typeof target === 'object') return 'Use a leaf path';
  return target === value ? 'Pass' : 'Mismatch';
}

const percentage = (a, b) => b ? Math.round(a / b * 1000) / 10 : null;

// Use only recordings that still match the prompt. Keep prompt text and answers out of the report.
export function evaluateFields(rules, cases, versions, models = MODEL_CATALOG) {
  const { active, error } = compile(rules);
  if (error) return { error };
  const weight = active.reduce((total, r) => total + r.weight, 0);
  const prepared = cases.map((item) => {
    const text = String(item.expected ?? '').trim();
    const parsed = parse(text);
    return { item, expected: parsed === undefined && text && !/^[{[]/.test(text) ? text : parsed };
  });
  const comparisons = versions.filter(Boolean).flatMap((version) => models.map((model) => {
    const fields = active.map(({ path, type, weight }) => ({ path, type, weight, passed: 0 }));
    const results = [];
    let total = 0;
    for (const [i, { item, expected }] of prepared.entries()) {
      const cell = recordedAnswer(item, version, model.id);
      if (!cell) continue;
      const actual = parse(cell.text);
      let points = 0;
      const checks = active.map((rule, index) => {
        const status = evaluate(rule, actual, expected);
        if (status === 'Pass') {
          fields[index].passed++;
          points += rule.weight;
        }
        return status;
      });
      total += points;
      results.push({ case: i + 1, score: percentage(points, weight), checks });
    }
    const tested = results.length;
    return { version: version.id, model: model.id, tested, score: percentage(total, weight * tested),
      fields: fields.map((field) => ({ ...field, accuracy: percentage(field.passed, tested) })), results };
  }));
  return { cases: cases.length, comparisons };
}
