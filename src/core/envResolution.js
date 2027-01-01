import { isSensitiveKey } from './envMatrix.js';

export const stages = ['Development', 'Build', 'Production'];
export const frameworks = { vite: 'Vite', next: 'Next.js', node: 'Node.js' };
const prefixes = { vite: 'VITE_', next: 'NEXT_PUBLIC_' };

function closesQuote(text, quote) {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === quote) return true;
  }
  return false;
}

// Retain only source locations. Skip continuations so key-like lines inside quoted values stay private.
function definitions(text) {
  const entries = [];
  let quote = '';
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (quote) {
      if (closesQuote(line, quote)) quote = '';
      continue;
    }
    const match = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, key, rhs] = match;
    if (/^['"`]/.test(rhs) && !closesQuote(rhs.slice(1), rhs[0])) quote = rhs[0];
    entries.push({ key, line: index + 1, empty: /^(?:''|""|``)?\s*(?:#.*)?$/.test(rhs) });
  }
  return entries;
}

export function envSources(groups) {
  return Object.entries(groups).flatMap(([env, raw]) => {
    const files = typeof raw === 'string' ? [{ path: '.env.' + env, content: raw }] : raw;
    return files.map(({ path, content }) => {
      const parts = path.replaceAll('\\', '/').split('/'), name = parts.pop();
      return { name, folder: parts.join('/'), entries: definitions(content) };
    });
  });
}

// Files are listed in increasing priority. Node only loads explicitly supplied --env-file flags.
export function loadOrders(framework, mode = 'production', flags = [[], [], []]) {
  if (framework === 'node') return flags;
  return ['development', framework === 'vite' ? mode : 'production', 'production'].map((stage) => {
    const file = '.env.' + stage;
    return framework === 'next' ? ['.env', file, '.env.local', file + '.local'] : ['.env', '.env.local', file, file + '.local'];
  });
}

function locations(files, order) {
  const keys = new Map();
  for (const name of order) {
    for (const file of files) {
      if (file.name !== name) continue;
      for (const { key, line, empty } of file.entries) {
        if (!keys.has(key)) keys.set(key, []);
        keys.get(key).push({ file: name, line, empty });
      }
    }
  }
  return keys;
}

export function resolveEnvironment(files, { framework, mode, flags, targets }) {
  const orders = loadOrders(framework, mode, flags);
  const sources = orders.map((order) => locations(files, order));
  const uses = new Map((targets || []).filter((t) => t.kind === 'env' && t.uses > 0).map((t) => [t.label, t.uses]));
  const keys = new Set([...files.flatMap((file) => file.entries.map((d) => d.key)), ...uses.keys()]);
  const rows = [...keys].sort().map((key) => {
    const client = !!prefixes[framework] && key.startsWith(prefixes[framework]);
    // A deployed Vite bundle and Next.js public values are frozen at build time.
    const chains = sources.map((source, i) => (i === 2 && (client || framework === 'vite') ? sources[1] : source).get(key) || []);
    const loaded = chains.some((chain) => chain.length);
    const supplied = (framework !== 'node' && key === 'NODE_ENV') ||
      (framework === 'vite' && ['MODE', 'BASE_URL', 'DEV', 'PROD', 'SSR'].includes(key));
    const used = uses.get(key) || 0;
    return {
      key, chains, used, supplied, client: client && loaded, risk: client && loaded && isSensitiveKey(key),
      overridden: chains.some((chain) => chain.length > 1),
      missing: used > 0 && !supplied && chains.some((chain) => !chain.length || chain.at(-1).empty),
      unused: !!targets && !used && loaded && !supplied,
    };
  });
  return { framework, orders: framework === 'vite' ? [orders[0], orders[1], orders[1]] : orders, rows };
}
