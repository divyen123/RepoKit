import { findEnvPaths, inferEnvName, parseEnvFile } from './envMatrix.js';
import { describeChange, SCOPE_LEVELS } from './handoff/scope.js';
import { isEnvTemplateFilename } from './ignoreRules.js';

// Set by the platform, the build tool or the shell, so no .env file is expected to hold them.
const PLATFORM_KEYS = /^(?:NODE_ENV|MODE|DEV|PROD|SSR|BASE_URL|CI|HOME|PATH|PWD|USER|SHELL|TERM|TZ|LANG|TMPDIR|TEMP|TMP|APPDATA|LOCALAPPDATA|USERPROFILE|HOSTNAME|DEBUG|NO_COLOR|FORCE_COLOR|VERCEL(?:_.*)?|NETLIFY|GITHUB_.*|npm_.*|NEXT_RUNTIME)$/;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);

function secretGroup(files) {
  const items = [];
  let kept = 0;
  for (const file of Object.values(files)) {
    if (file.isSecretFile) { kept += 1; continue; }
    if (!file.secrets?.length) continue;
    const [first] = file.secrets, isHigh = file.secrets.some((s) => s.severity === 'high');
    const more = file.secrets.length > 1 ? ` And ${file.secrets.length - 1} more.` : '';
    items.push({ label: file.path, detail: `Line ${first.line}: ${first.message}${more}`, level: isHigh ? 'problem' : 'risk', go: { type: 'file', path: file.path } });
  }
  items.sort((a, b) => a.level.localeCompare(b.level) || a.label.localeCompare(b.label));
  return { items, kept };
}

/** Keys that one .env file has and another does not. */
function envGaps(files, paths) {
  const groups = new Map();
  for (const path of paths) {
    const isTemplate = isEnvTemplateFilename(path), folder = path.slice(0, path.lastIndexOf('/') + 1), id = folder + (isTemplate ? 'example' : inferEnvName(path));
    const group = groups.get(id) || { folder, names: [], keys: new Set(), isTemplate };
    groups.set(id, group);
    group.names.push(path);
    // A template holds names without values. Anywhere else, an empty value counts as missing.
    for (const [key, value] of Object.entries(parseEnvFile(files[path].content).entries)) if (isTemplate || value !== '') group.keys.add(key);
  }
  const items = [];
  // Only files in one folder belong together: two apps in a monorepo need different keys.
  for (const folder of new Set([...groups.values()].map((g) => g.folder))) {
    const together = [...groups.values()].filter((g) => g.folder === folder);
    for (const key of [...new Set(together.flatMap((g) => [...g.keys]))].sort()) {
      const missing = together.filter((g) => !g.keys.has(key));
      if (missing.length) items.push({ label: key, detail: `Not set in ${listed(missing.map((g) => g.names.join(' or ')))}.`, level: 'risk', go: { type: 'env', key } });
    }
  }
  return items;
}

/**
 * Everything RepoKit already knows that may need the user, in one list. `checks` holds what other tools
 * found: `targets` from the impact map (null while it reads), `prompt` from Database Check, `scope` from Scope Check.
 */
export function buildAttention({ files, repoName = 'this project', targets = null, prompt = null, scope = null }) {
  const groups = [], clear = [], waiting = [];
  const add = (group) => { if (group.items.length) groups.push(group); };

  if (scope) {
    const off = scope.changes.filter((c) => c.level === 'protected' || c.level === 'outside');
    add({ id: 'scope', title: 'Changed outside the agent’s plan', open: { type: 'scope' }, action: 'Open Scope Check',
      items: off.map((c) => ({ label: c.path, detail: `${SCOPE_LEVELS.find((l) => l.id === c.level).label}. ${describeChange(c)}.`, level: c.level === 'protected' ? 'problem' : 'risk', go: { type: 'footprint', path: c.path } })) });
    if (!off.length) clear.push('No agent change is outside the plan');
  } else waiting.push('Agent changes: save a starting point in Agent Handoff before an agent starts, then open the project again when it’s done.');

  const { items: secrets, kept } = secretGroup(files);
  add({ id: 'secrets', title: 'Possible secrets in files', items: secrets });
  if (!secrets.length) clear.push(`No secrets found in the text of ${plural(Object.keys(files).length - kept, 'file')}`);
  if (kept) clear.push(`${plural(kept, 'secret file')}, such as .env, ${kept === 1 ? 'is' : 'are'} left out of exports unless you tick ${kept === 1 ? 'it' : 'them'}`);

  const paths = findEnvPaths(files);
  if (!paths.length) waiting.push(`Env keys: ${repoName} has no .env or .env.example file to compare with the code.`);
  else {
    const gaps = envGaps(files, paths);
    const unset = (targets || []).filter((t) => t.kind === 'env' && !t.defined && t.uses && !PLATFORM_KEYS.test(t.label))
      .map((t) => ({ label: t.label, detail: `Read in ${plural(t.uses, 'file')}, but no .env file sets it.`, level: 'risk', go: { type: 'impact', target: { kind: 'env', name: t.label, key: t.label } } }));
    add({ id: 'env', title: 'Missing env keys', open: { type: 'env' }, action: 'Open Team .env', items: [...unset, ...gaps] });
    if (!targets) waiting.push('Env keys used in code: still reading your files.');
    else if (!unset.length && !gaps.length) clear.push('Every env key is set wherever it’s expected');
  }

  if (prompt?.rows.length) {
    add({ id: 'prompt', title: `Answers ${prompt.table} can’t always store`, open: { type: 'prompts' }, action: 'Open Database Check',
      items: prompt.rows.map((row) => ({ label: row.field, detail: row.text, level: row.level, go: { type: 'prompts' } })) });
  } else if (prompt) clear.push(`${prompt.table} can store every answer your prompt’s JSON Schema allows`);
  else waiting.push('Prompt answers: put your prompt’s JSON Schema in Prompt Manager to compare it with a table.');

  const isUrgent = (group) => group.items.some((item) => item.level === 'problem');
  groups.sort((a, b) => isUrgent(b) - isUrgent(a));
  return { groups, clear, waiting, total: groups.reduce((n, group) => n + group.items.length, 0), urgent: groups.some(isUrgent) };
}
