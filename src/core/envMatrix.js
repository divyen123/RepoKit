import { maskSecretPreview, scanTextForSecrets } from './secretLinter.js';

const SENSITIVE_KEY_RE = /(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|AUTH|DATABASE_URL|REDIS_URL|CREDENTIAL|SIGNING)/i;
const ENV_LINE_RE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/;
const ENV_PATH_RE = /(?:^|\/)\.env(?:\.[^/]+)?$/i;

export const DEMO_ENV_FILES = {
  development: [
    'NODE_ENV=development',
    'PORT=3000',
    'DATABASE_URL=postgresql://dev_user:dev_pass@localhost:5432/repokit_dev',
    'SESSION_SECRET=dev-session-placeholder-local-only',
    'OPENAI_API_KEY=sk-dev-placeholder-0000000000000001',
    'FEATURE_EVAL_RUNNER=true',
  ].join('\n'),
  staging: [
    'NODE_ENV=staging',
    'PORT=3000',
    'DATABASE_URL=postgresql://stg_user:stg_pass@db.staging.internal:5432/repokit_stg',
    'SESSION_SECRET=stg-session-placeholder-not-prod',
    'OPENAI_API_KEY=sk-stg-placeholder-0000000000000002',
    'ALLOWED_ORIGIN=https://staging.repokit.example',
    'PORT=8080', // Intentional duplicate to demonstrate which line the preview uses.
  ].join('\n'),
  production: [
    'NODE_ENV=production',
    'PORT=8080',
    'DATABASE_URL=postgresql://prod_ro:prod_pass@db.prod.internal:5432/repokit_prod',
    'SESSION_SECRET=prod-session-placeholder-rotate-me',
    'ALLOWED_ORIGIN=https://app.repokit.example',
    'MASTER_KEK_ID=kms-key-prod-v1',
  ].join('\n'),
};

export function inferEnvName(filename = '') {
  const base = String(filename || '').split(/[\\/]/).pop().toLowerCase();
  if (base.includes('prod')) return 'production';
  if (base.includes('stag')) return 'staging';
  if (base.includes('test')) return 'test';
  if (base.includes('local') || base.includes('dev')) return 'development';
  if (base === '.env' || base === 'env') return 'development';
  const cleaned = base.replace(/^\.env\.?/, '').replace(/[^a-z0-9_-]/g, '');
  return cleaned || 'default';
}

export function findEnvPaths(files) {
  return Object.keys(files || {}).filter((path) => ENV_PATH_RE.test(path)).sort();
}

/** Keep file boundaries so every line number refers to the original file. Last definition wins in the preview. */
export function groupEnvFiles(sources) {
  const groups = new Map();
  for (const source of sources) {
    const env = inferEnvName(source.path);
    if (!groups.has(env)) groups.set(env, []);
    groups.get(env).push(source);
  }
  return Object.fromEntries(groups);
}

export function envFilesFromRepo(files) {
  return groupEnvFiles(findEnvPaths(files).map((path) => ({ path, content: files[path]?.content || '' })));
}

export function isSensitiveKey(key = '') {
  return SENSITIVE_KEY_RE.test(String(key));
}

export function parseEnvFile(rawText = '', onDefinition) {
  const entries = new Map();
  const duplicates = [];
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const match = rawLine.match(ENV_LINE_RE);
    if (!match) return;
    const key = match[1];
    let value = match[2].trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2)
      || (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      const hashIdx = value.indexOf(' #');
      if (hashIdx !== -1) value = value.slice(0, hashIdx).trim();
    }

    if (entries.has(key)) {
      duplicates.push({ key, line: index + 1 });
    }
    entries.set(key, value);
    onDefinition?.(key, index + 1);
  });

  return { entries: Object.fromEntries(entries), duplicates };
}

function parseEnvironment(raw, env) {
  const locations = new Map(), duplicates = new Set();
  const files = typeof raw === 'string' ? [{ path: '.env.' + env, content: raw }] : raw;
  if (!Array.isArray(files)) return { entries: files, locations, duplicates };
  const entries = Object.create(null);
  for (const { path, content } of files) {
    const parsed = parseEnvFile(content, (key, line) => {
      if (!locations.has(key)) locations.set(key, []);
      locations.get(key).push({ path, line });
    });
    for (const { key } of parsed.duplicates) duplicates.add(key);
    Object.assign(entries, parsed.entries);
  }
  return { entries, locations, duplicates };
}

export function buildEnvMatrix(envRawMap = {}) {
  const environments = Object.keys(envRawMap);
  const parsedByEnv = Object.create(null);
  const allKeys = new Set();

  for (const env of environments) {
    const raw = envRawMap[env] || '';
    const parsed = parseEnvironment(raw, env);
    parsedByEnv[env] = parsed;
    for (const key of Object.keys(parsed.entries)) allKeys.add(key);
  }

  const rows = Array.from(allKeys).sort((a, b) => a.localeCompare(b)).map((key) => {
    const sensitive = isSensitiveKey(key);
    const cells = Object.create(null);
    const nonEmptyValues = new Set();
    let missingCount = 0;
    let riskCount = 0;

    for (const env of environments) {
      const hasKey = Object.hasOwn(parsedByEnv[env].entries, key);
      const value = hasKey ? parsedByEnv[env].entries[key] : '';
      const present = hasKey && value !== '';
      if (!present) missingCount += 1;
      else nonEmptyValues.add(value);

      const findings = present
        ? scanTextForSecrets(`${key}=${value}`, `.env.${env}`).filter((f) => f.rule !== 'sensitive-file')
        : [];
      if (findings.length > 0) riskCount += findings.length;

      const locations = parsedByEnv[env].locations.get(key) || [];
      cells[env] = {
        present,
        value,
        masked: !present ? '' : sensitive ? maskSecretPreview(value) : value,
        findings,
        duplicateInFile: parsedByEnv[env].duplicates.has(key),
        definitions: locations.length > 1 ? locations : [],
      };
    }

    const hasDifferentValues = nonEmptyValues.size > 1;
    return {
      key,
      sensitive,
      cells,
      missingCount,
      hasMissing: missingCount > 0,
      hasDuplicates: environments.some((env) => cells[env].definitions.length > 0),
      hasDifferentValues,
      riskCount,
    };
  });

  const summary = {
    totalKeys: rows.length,
    missingRows: rows.filter((r) => r.hasMissing).length,
    duplicateRows: rows.filter((r) => r.hasDuplicates).length,
    differentRows: rows.filter((r) => r.hasDifferentValues).length,
    riskRows: rows.filter((r) => r.riskCount > 0).length,
  };

  return { environments, rows, summary };
}

export function buildEnvExample(rows = []) {
  const lines = [
    '# Generated by RepoKit Team .env (sanitized — no raw values)',
    '',
  ];
  for (const row of rows) {
    lines.push(`${row.key}=`);
  }
  return lines.join('\n');
}

export function diffEnvs(leftEntries = {}, rightEntries = {}) {
  const keys = Array.from(new Set([...Object.keys(leftEntries), ...Object.keys(rightEntries)])).sort();
  const added = [];
  const removed = [];
  const changed = [];
  const unchanged = [];

  for (const key of keys) {
    const inLeft = Object.hasOwn(leftEntries, key);
    const inRight = Object.hasOwn(rightEntries, key);
    if (!inLeft && inRight) added.push(key);
    else if (inLeft && !inRight) removed.push(key);
    else if (leftEntries[key] !== rightEntries[key]) changed.push(key);
    else unchanged.push(key);
  }
  return { added, removed, changed, unchanged };
}
