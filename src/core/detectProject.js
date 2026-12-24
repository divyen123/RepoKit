import { normalizeRelPath } from './ignoreRules.js';

const DEP_TO_STACK = [
  { pkg: 'react', id: 'react' },
  { pkg: 'next', id: 'nextjs' },
  { pkg: 'vue', id: 'vue' },
  { pkg: 'svelte', id: 'svelte' },
  { pkg: 'vite', id: 'vite' },
  { pkg: 'typescript', id: 'typescript' },
  { pkg: 'tailwindcss', id: 'tailwindcss' },
  { pkg: 'express', id: 'express' },
  { pkg: 'fastify', id: 'fastify' },
  { pkg: 'vitest', id: 'vitest' },
  { pkg: 'jest', id: 'jest' },
  { pkg: '@playwright/test', id: 'playwright' },
  { pkg: 'eslint', id: 'eslint' },
  { pkg: 'oxlint', id: 'oxlint' },
  { pkg: 'prettier', id: 'prettier' },
  { pkg: 'prisma', id: 'prisma' },
  { pkg: '@prisma/client', id: 'prisma' },
  { pkg: 'drizzle-orm', id: 'drizzle' },
];

const MCP_CANDIDATES = ['mcp.json', '.cursor/mcp.json', '.vscode/mcp.json'];

function formatScriptCommand(name, packageManager = 'npm') {
  if (packageManager === 'pnpm') return `pnpm ${name}`;
  if (packageManager === 'yarn') return `yarn ${name}`;
  if (packageManager === 'bun') return `bun run ${name}`;
  if (name === 'test' || name === 'start') return `npm ${name}`;
  return `npm run ${name}`;
}

export function detectProjectMeta(filesRecord) {
  const paths = Object.keys(filesRecord || {}).map(normalizeRelPath);
  const pathSet = new Set(paths);
  const lowerMap = new Map();
  for (const p of paths) {
    lowerMap.set(p.toLowerCase(), p);
  }

  const stacks = new Set();
  const scripts = [];
  const configFiles = [];
  let packageJsonError = null;

  const findContent = (target) => {
    const actual = lowerMap.get(target.toLowerCase());
    if (!actual) return { path: null, content: null };
    return { path: actual, content: filesRecord[actual]?.content ?? null };
  };

  // Parse root package.json
  const pkgFile = findContent('package.json');
  if (pkgFile.content) {
    configFiles.push('package.json');
    try {
      const pkg = JSON.parse(pkgFile.content);
      const allDeps = {
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {}),
        ...(pkg.peerDependencies || {}),
      };

      for (const { pkg: depName, id } of DEP_TO_STACK) {
        if (Object.hasOwn(allDeps, depName)) {
          stacks.add(id);
        }
      }

      const pmRaw = String(pkg.packageManager || '');
      const pm = pmRaw.startsWith('pnpm')
        ? 'pnpm'
        : pmRaw.startsWith('yarn')
          ? 'yarn'
          : pmRaw.startsWith('bun')
            ? 'bun'
            : 'npm';

      if (pkg.scripts && typeof pkg.scripts === 'object') {
        for (const [name, raw] of Object.entries(pkg.scripts)) {
          scripts.push({
            name,
            cmd: formatScriptCommand(name, pm),
            raw: String(raw),
          });
        }
      }
    } catch (err) {
      packageJsonError = `Could not parse package.json: ${err?.message || 'invalid JSON'}`;
    }
  }

  // Config-file hints
  for (const p of paths) {
    const lower = p.toLowerCase();
    if (lower === 'tsconfig.json') {
      stacks.add('typescript');
      configFiles.push(p);
    } else if (/^vite\.config\.(?:js|ts|mjs|cjs)$/.test(lower)) {
      stacks.add('vite');
      configFiles.push(p);
    } else if (/^eslint\.config\.(?:js|ts|mjs|cjs)$/.test(lower) || lower === '.eslintrc.json') {
      stacks.add('eslint');
      configFiles.push(p);
    } else if (lower === '.oxlintrc.json') {
      stacks.add('oxlint');
      configFiles.push(p);
    } else if (lower === 'requirements.txt' || lower === 'pyproject.toml') {
      stacks.add('python');
      configFiles.push(p);
      const txt = String(filesRecord[p]?.content || '').toLowerCase();
      if (txt.includes('fastapi')) stacks.add('fastapi');
      if (txt.includes('django')) stacks.add('django');
      if (txt.includes('pytest')) stacks.add('pytest');
    } else if (lower === 'cargo.toml') {
      stacks.add('rust');
      configFiles.push(p);
    } else if (lower === 'go.mod') {
      stacks.add('go');
      configFiles.push(p);
    } else if (lower === 'dockerfile' || lower === 'docker-compose.yml' || lower === 'compose.yaml') {
      stacks.add('docker');
      configFiles.push(p);
    }
  }

  // Detect unique top-level folders (as ./folder)
  const folderSet = new Set();
  for (const p of paths) {
    const slash = p.indexOf('/');
    if (slash > 0) {
      const top = p.slice(0, slash);
      if (!top.startsWith('.')) {
        folderSet.add(`./${top}`);
      }
    }
  }
  const topFolders = Array.from(folderSet).sort((a, b) => a.localeCompare(b));

  // Existing AGENTS.md
  const agentsFile = findContent('AGENTS.md');

  // Existing MCP config
  let existingMcpPath = null;
  let existingMcpRaw = null;
  for (const candidate of MCP_CANDIDATES) {
    if (pathSet.has(candidate) || lowerMap.has(candidate.toLowerCase())) {
      const found = findContent(candidate);
      existingMcpPath = found.path;
      existingMcpRaw = found.content;
      break;
    }
  }

  return {
    stacks: Array.from(stacks),
    scripts,
    topFolders,
    configFiles: Array.from(new Set(configFiles)),
    packageJsonError,
    existingAgentsMd: agentsFile.content,
    existingAgentsPath: agentsFile.path,
    existingMcpPath,
    existingMcpRaw,
  };
}
