import { isSensitiveKey } from './envMatrix.js';
import { scanTextForSecrets } from './secretLinter.js';

export const ENV_TYPES = ['string', 'boolean', 'integer', 'number', 'port', 'url'];
const KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/;
const tokens = (text) => [...new Set(text.split(',').map((value) => value.trim()).filter(Boolean))];

export function envRule(draft) {
  const key = draft.key.trim(), scope = draft.scope || '', type = draft.type;
  const requires = tokens(draft.requires || ''), allowed = tokens(draft.allowed || '');
  if (!KEY.test(key)) throw new Error('Enter a key starting with a letter or underscore.');
  if (!ENV_TYPES.includes(type) || (scope && !/^[a-zA-Z0-9_-]+$/.test(scope))) throw new Error('Choose a valid type and environment.');
  if (requires.some((name) => !KEY.test(name) || name === key)) throw new Error('List other key names as dependencies.');
  if (allowed.length && isSensitiveKey(key)) throw new Error('Secret keys cannot have a public list of allowed values.');
  if (allowed.some((value) => !/^[\w.-]{1,48}$/.test(value) || scanTextForSecrets(key + '=' + value, 'policy.txt').length)) {
    throw new Error('Use short public labels made of letters, digits, dots, dashes or underscores.');
  }
  return { key, type, scope, required: !!draft.required, allowed, requires };
}

// This function is also the standalone CI check. Keep it self-contained and never put values in messages.
export function validateEnvironment(rules, environment, entries) {
  const present = (key) => Object.hasOwn(entries, key) && typeof entries[key] === 'string' && !!entries[key].trim();
  function fits(type, value) {
    if (type === 'boolean') return /^(true|false)$/i.test(value);
    if (type === 'integer') return /^[+-]?\d+$/.test(value) && Number.isSafeInteger(Number(value));
    if (type === 'number') return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value));
    if (type === 'port') return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535;
    if (type === 'url') {
      try { return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !!new URL(value).hostname; } catch { return false; }
    }
    return type === 'string';
  }
  const issues = [];
  for (const { key, scope, type, required, allowed, requires } of rules) {
    if (scope && scope !== environment) continue;
    const issue = (reason) => issues.push({ key, reason });
    if (!present(key)) {
      if (required) issue('Missing or empty');
      continue;
    }
    if (!fits(type, entries[key])) issue(type === 'port' ? 'Expected a port from 1 to 65535' : 'Expected ' + type);
    if (allowed.length && !allowed.includes(entries[key])) issue('Outside the allowed list');
    for (const dependency of requires) if (!present(dependency)) issue('Requires ' + dependency);
  }
  return issues;
}

export function matrixIssues(matrix, rules) {
  return matrix.environments.map((name) => {
    const entries = Object.fromEntries(matrix.rows.map(({ key, cells }) => [key, cells[name].value]));
    const checked = rules.filter(({ scope }) => !scope || scope === name).length;
    return { name, checked, issues: validateEnvironment(rules, name, entries) };
  });
}

export function validationScript(rules, environments) {
  // Rebuild the public schema so unrelated fields can never get into a download.
  const schema = rules.map((rule) => envRule({ ...rule, allowed: rule.allowed.join(','), requires: rule.requires.join(',') }));
  return `// Run after loading the environment, e.g. node validate-env.mjs production
const rules = ${JSON.stringify(schema, null, 2)};
const environments = ${JSON.stringify(environments)};
const validate = (${validateEnvironment.toString()});
const name = process.argv[2];
if (!environments.includes(name) || !rules.some(rule => !rule.scope || rule.scope === name)) {
  console.error('Choose an environment with validation rules.');
  process.exitCode = 2;
} else {
  const issues = validate(rules, name, process.env);
  for (const issue of issues) console.error(issue.key + ' — ' + issue.reason);
  if (issues.length) process.exitCode = 1;
  else console.log('Environment validation passed.');
}
`;
}
