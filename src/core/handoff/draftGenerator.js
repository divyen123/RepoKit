import { isBinaryExtension, isSensitiveFilename, MAX_FILE_BYTES, normalizeRelPath, shouldIgnorePath } from '../ignoreRules.js';
import { redactSecrets } from '../secretLinter.js';

const MAX_EXCERPT = 2200;
const MAX_ITEMS = 12;

const TOOL_RULES = [
  { dep: 'vite', label: 'Vite', kind: 'build' },
  { dep: 'webpack', label: 'Webpack', kind: 'build' },
  { dep: 'rollup', label: 'Rollup', kind: 'build' },
  { dep: 'esbuild', label: 'esbuild', kind: 'build' },
  { dep: 'parcel', label: 'Parcel', kind: 'build' },
  { dep: 'turbo', label: 'Turborepo', kind: 'build' },
  { dep: 'tsup', label: 'tsup', kind: 'build' },
  { dep: 'typescript', label: 'TypeScript', kind: 'build' },
  { dep: 'tailwindcss', label: 'Tailwind CSS', kind: 'framework' },
  { dep: '@tailwindcss/vite', label: 'Tailwind CSS (Vite)', kind: 'build' },
  { dep: 'react-dom', label: 'React DOM', kind: 'framework' },
  { dep: 'react', label: 'React', kind: 'framework' },
  { dep: 'next', label: 'Next.js', kind: 'framework' },
  { dep: 'vue', label: 'Vue', kind: 'framework' },
  { dep: 'nuxt', label: 'Nuxt', kind: 'framework' },
  { dep: 'svelte', label: 'Svelte', kind: 'framework' },
  { dep: '@sveltejs/kit', label: 'SvelteKit', kind: 'framework' },
  { dep: '@angular/core', label: 'Angular', kind: 'framework' },
  { dep: 'astro', label: 'Astro', kind: 'framework' },
  { dep: 'express', label: 'Express', kind: 'framework' },
  { dep: 'fastify', label: 'Fastify', kind: 'framework' },
  { dep: '@nestjs/core', label: 'NestJS', kind: 'framework' },
  { dep: 'hono', label: 'Hono', kind: 'framework' },
  { dep: 'koa', label: 'Koa', kind: 'framework' },
  { dep: 'vitest', label: 'Vitest', kind: 'test' },
  { dep: 'jest', label: 'Jest', kind: 'test' },
  { dep: 'mocha', label: 'Mocha', kind: 'test' },
  { dep: 'playwright', label: 'Playwright', kind: 'test' },
  { dep: 'playwright-core', label: 'Playwright Core', kind: 'test' },
  { dep: '@playwright/test', label: 'Playwright Test', kind: 'test' },
  { dep: 'cypress', label: 'Cypress', kind: 'test' },
  { dep: '@testing-library/react', label: 'Testing Library (React)', kind: 'test' },
  { dep: 'eslint', label: 'ESLint', kind: 'lint' },
  { dep: 'oxlint', label: 'Oxlint', kind: 'lint' },
  { dep: '@biomejs/biome', label: 'Biome', kind: 'lint' },
  { dep: 'prettier', label: 'Prettier', kind: 'lint' },
  { dep: 'prisma', label: 'Prisma CLI', kind: 'database' },
  { dep: '@prisma/client', label: 'Prisma ORM', kind: 'database' },
  { dep: 'drizzle-orm', label: 'Drizzle ORM', kind: 'database' },
  { dep: 'mongoose', label: 'Mongoose (MongoDB)', kind: 'database' },
  { dep: 'mongodb', label: 'MongoDB Driver', kind: 'database' },
  { dep: 'sequelize', label: 'Sequelize', kind: 'database' },
  { dep: 'typeorm', label: 'TypeORM', kind: 'database' },
  { dep: 'pg', label: 'PostgreSQL (pg)', kind: 'database' },
  { dep: 'postgres', label: 'PostgreSQL', kind: 'database' },
  { dep: 'mysql2', label: 'MySQL (mysql2)', kind: 'database' },
  { dep: 'better-sqlite3', label: 'SQLite (better-sqlite3)', kind: 'database' },
  { dep: 'sqlite3', label: 'SQLite', kind: 'database' },
  { dep: 'redis', label: 'Redis', kind: 'database' },
  { dep: 'ioredis', label: 'Redis (ioredis)', kind: 'database' },
  { dep: '@supabase/supabase-js', label: 'Supabase', kind: 'database' },
];

const FRAMEWORK_KEYS = new Set(['react', 'react-dom', 'next', 'vue', 'nuxt', 'svelte', '@sveltejs/kit', '@angular/core', 'astro', 'express', 'fastify', '@nestjs/core', 'hono', 'koa', 'tailwindcss']);
const TOOL_DEP_NAMES = new Set(TOOL_RULES.map((r) => r.dep));

function safeText(raw, limit = MAX_EXCERPT) {
  const cleaned = redactSecrets(String(raw || '')).text.replace(/\r\n/g, '\n').trim();
  if (cleaned.length <= limit) return cleaned;
  const slice = cleaned.slice(0, limit).replace(/\s+\S*$/, '');
  const isSingleLine = !slice.includes('\n');
  let result = isSingleLine ? slice + '…' : slice + '\n…';
  const fences = (result.match(/^```/gm) || []).length;
  if (fences % 2 === 1) result = slice + '\n```\n…';
  return result;
}

function getEligibleFiles(files, ignorePatterns = []) {
  const out = [];
  for (const [rawPath, entry] of Object.entries(files || {})) {
    const path = normalizeRelPath(entry?.path || rawPath);
    if (!path || path.split('/').includes('..')) continue;
    if (shouldIgnorePath(path, ignorePatterns) || isBinaryExtension(path)) continue;
    if (isSensitiveFilename(path)) continue;
    if (entry?.isSecretFile) continue;
    if (typeof entry?.size === 'number' && entry.size > MAX_FILE_BYTES) continue;
    if (typeof entry?.content !== 'string') continue;
    out.push({ path, content: entry.content, size: entry.size ?? entry.content.length });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

function findFile(eligible, predicate) {
  return eligible.find((f) => predicate(f.path, f.path.toLowerCase())) || null;
}

function findFiles(eligible, predicate) {
  return eligible.filter((f) => predicate(f.path, f.path.toLowerCase()));
}

function parseMarkdownSections(content) {
  const sections = [];
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  let current = { heading: '', level: 0, lines: [] };
  let inFence = false;
  for (const line of lines) {
    if (/^```/.test(line.trim())) inFence = !inFence;
    const match = !inFence ? line.match(/^(#{1,6})\s+(.+?)\s*$/) : null;
    if (match) {
      if (current.heading || current.lines.some((l) => l.trim())) sections.push(current);
      current = { heading: match[2].trim(), level: match[1].length, lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.heading || current.lines.some((l) => l.trim())) sections.push(current);
  return sections.map((s) => ({ ...s, body: s.lines.join('\n').trim() }));
}

function firstParagraph(text, maxChars = 420) {
  const blocks = String(text || '').replace(/\r\n/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    if (/^(#|```|>|\||!\[|<|\s*[-*]\s|\s*\d+\.\s)/.test(trimmed)) continue;
    const single = trimmed.replace(/\s+/g, ' ');
    if (single.length < 16) continue;
    return single.length > maxChars ? single.slice(0, maxChars).replace(/\s+\S*$/, '') + '…' : single;
  }
  return '';
}

function extractBullets(text, max = 8) {
  const bullets = [];
  let inFence = false;
  for (const raw of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
    if (/^```/.test(raw.trim())) { inFence = !inFence; continue; }
    if (inFence) continue;
    const m = raw.match(/^\s*(?:[-*]|\d+\.)\s+(.+?)\s*$/);
    if (!m) continue;
    const value = m[1].trim();
    if (value && value.length > 2) bullets.push(value.length > 220 ? value.slice(0, 217) + '…' : value);
    if (bullets.length >= max) break;
  }
  return bullets;
}

function parsePackageJson(eligible) {
  const pkgFile = findFile(eligible, (_, lower) => lower === 'package.json');
  if (!pkgFile) return { file: null, data: null };
  try {
    const data = JSON.parse(pkgFile.content);
    return { file: pkgFile, data: data && typeof data === 'object' ? data : null };
  } catch {
    return { file: pkgFile, data: null };
  }
}

function parseOtherManifests(eligible) {
  const manifests = [];
  const pyProject = findFile(eligible, (_, lower) => lower === 'pyproject.toml');
  if (pyProject) {
    const nameMatch = pyProject.content.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
    const descMatch = pyProject.content.match(/^\s*description\s*=\s*["']([^"']+)["']/m);
    const pyVer = pyProject.content.match(/^\s*requires-python\s*=\s*["']([^"']+)["']/m);
    manifests.push({
      path: pyProject.path,
      kind: 'Python',
      name: nameMatch?.[1] || '',
      description: descMatch?.[1] || '',
      runtime: pyVer ? `Python ${pyVer[1]}` : 'Python',
      raw: pyProject.content.toLowerCase(),
    });
  }
  const reqTxt = findFile(eligible, (_, lower) => lower === 'requirements.txt');
  if (reqTxt) {
    manifests.push({
      path: reqTxt.path,
      kind: 'Python',
      name: '',
      description: '',
      runtime: 'Python',
      raw: reqTxt.content.toLowerCase(),
    });
  }
  const cargo = findFile(eligible, (_, lower) => lower === 'cargo.toml');
  if (cargo) {
    const nameMatch = cargo.content.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
    const descMatch = cargo.content.match(/^\s*description\s*=\s*["']([^"']+)["']/m);
    const edition = cargo.content.match(/^\s*edition\s*=\s*["']([^"']+)["']/m);
    manifests.push({
      path: cargo.path,
      kind: 'Rust',
      name: nameMatch?.[1] || '',
      description: descMatch?.[1] || '',
      runtime: edition ? `Rust (edition ${edition[1]})` : 'Rust',
      raw: cargo.content.toLowerCase(),
    });
  }
  const goMod = findFile(eligible, (_, lower) => lower === 'go.mod');
  if (goMod) {
    const modMatch = goMod.content.match(/^\s*module\s+(\S+)/m);
    const verMatch = goMod.content.match(/^\s*go\s+(\S+)/m);
    manifests.push({
      path: goMod.path,
      kind: 'Go',
      name: modMatch?.[1] || '',
      description: '',
      runtime: verMatch ? `Go ${verMatch[1]}` : 'Go',
      raw: goMod.content.toLowerCase(),
    });
  }
  return manifests;
}

function detectPackageManager(pkgData) {
  const pmRaw = String(pkgData?.packageManager || '');
  if (pmRaw.startsWith('pnpm')) return 'pnpm';
  if (pmRaw.startsWith('yarn')) return 'yarn';
  if (pmRaw.startsWith('bun')) return 'bun';
  return 'npm';
}

function formatCmd(name, pm = 'npm') {
  if (pm === 'pnpm') return `pnpm ${name}`;
  if (pm === 'yarn') return `yarn ${name}`;
  if (pm === 'bun') return `bun run ${name}`;
  if (name === 'test' || name === 'start') return `npm ${name}`;
  return `npm run ${name}`;
}

function detectCommands(pkgData, detectedMeta, readmeSections, agentsContent, otherManifests) {
  const pm = detectPackageManager(pkgData);
  const scripts = [];
  if (pkgData?.scripts && typeof pkgData.scripts === 'object') {
    for (const [name, raw] of Object.entries(pkgData.scripts)) {
      scripts.push({ name, cmd: formatCmd(name, pm), raw: String(raw), source: 'package.json' });
    }
  } else if (Array.isArray(detectedMeta?.scripts)) {
    for (const s of detectedMeta.scripts) {
      scripts.push({ ...s, source: 'package.json' });
    }
  }

  const pick = (re) => scripts.filter((s) => re.test(s.name));
  const build = pick(/^build(?::|$)|^compile$/i);
  const lint = pick(/^lint(?::|$)|^check$|^typecheck$|^format:check$/i);
  const test = pick(/^test(?::|$)|^spec$/i);
  const dev = pick(/^dev$|^start$/i);

  // Detect documented CLI test commands (e.g. `node --test`, `pytest`, `cargo test`, `go test`)
  const combinedDocs = [
    ...readmeSections.filter((s) => /test|check|develop|verify|getting started|run/i.test(s.heading)).map((s) => s.body),
    agentsContent || '',
  ].join('\n');
  if (/\bnode\s+--test\b/.test(combinedDocs) && !test.some((t) => t.cmd === 'node --test')) {
    test.unshift({ name: 'node --test', cmd: 'node --test', raw: 'Documented in repository docs', source: 'docs' });
  }
  if (!test.length) {
    if (otherManifests.some((m) => m.kind === 'Rust')) {
      test.push({ name: 'cargo test', cmd: 'cargo test', raw: 'Standard Rust command', source: 'Cargo.toml' });
    } else if (otherManifests.some((m) => m.kind === 'Go')) {
      test.push({ name: 'go test ./...', cmd: 'go test ./...', raw: 'Standard Go command', source: 'go.mod' });
    } else if (otherManifests.some((m) => m.kind === 'Python' && m.raw.includes('pytest'))) {
      test.push({ name: 'pytest', cmd: 'pytest', raw: 'pytest declared in manifest', source: 'Python manifest' });
    }
  }
  if (!build.length) {
    if (otherManifests.some((m) => m.kind === 'Rust')) {
      build.push({ name: 'cargo build', cmd: 'cargo build', raw: 'Standard Rust command', source: 'Cargo.toml' });
    } else if (otherManifests.some((m) => m.kind === 'Go')) {
      build.push({ name: 'go build ./...', cmd: 'go build ./...', raw: 'Standard Go command', source: 'go.mod' });
    }
  }
  return { scripts, build, lint, test, dev };
}

function buildOverviewSection({ repoName, pkg, readme, readmeSections, analysis, otherManifests }) {
  const sources = [];
  const lines = [];
  const projectName = pkg.data?.name || otherManifests.find((m) => m.name)?.name || repoName || '';
  if (projectName) lines.push(`- **Project name:** ${projectName}`);
  if (pkg.file) sources.push(pkg.file.path);
  for (const m of otherManifests) if (!sources.includes(m.path)) sources.push(m.path);
  if (pkg.data?.version) lines.push(`- **Version:** ${pkg.data.version}`);

  const manifestDesc = typeof pkg.data?.description === 'string' ? pkg.data.description.trim()
    : otherManifests.find((m) => m.description)?.description || '';

  let readmeIntro = '';
  if (readme) {
    sources.push(readme.path);
    const introSection = readmeSections.find((s) => s.level === 1) || readmeSections[0];
    readmeIntro = firstParagraph(introSection?.body || readme.content);
    const overviewSection = readmeSections.find((s) => /^(overview|about|summary|introduction)$/i.test(s.heading));
    if (!readmeIntro && overviewSection) readmeIntro = firstParagraph(overviewSection.body);
  }

  const description = manifestDesc || readmeIntro;
  if (description) {
    lines.push(`- **Description:** ${safeText(description, 450)}`);
  }
  if (readmeIntro && manifestDesc && readmeIntro !== manifestDesc && !readmeIntro.includes(manifestDesc)) {
    lines.push(`- **Purpose:** ${safeText(readmeIntro, 450)}`);
  }

  // Extract major features from README headings if present
  const featureSection = readmeSections.find((s) => /features|capabilities|workflows|highlights|what it does/i.test(s.heading));
  const featureBullets = featureSection ? extractBullets(featureSection.body, 8) : [];
  if (featureBullets.length) {
    lines.push('', '### Documented features', ...featureBullets.map((b) => `- ${safeText(b, 200)}`));
  } else {
    // Subheadings under Workflows / Features (common README pattern)
    const wfIdx = readmeSections.findIndex((s) => /workflows|features|capabilities/i.test(s.heading));
    if (wfIdx >= 0) {
      const baseLevel = readmeSections[wfIdx].level;
      const subItems = [];
      for (let i = wfIdx + 1; i < readmeSections.length; i++) {
        if (readmeSections[i].level <= baseLevel) break;
        if (readmeSections[i].level === baseLevel + 1) subItems.push(readmeSections[i].heading.replace(/`/g, ''));
      }
      if (subItems.length) {
        lines.push('', '### Documented areas', ...subItems.slice(0, 10).map((item) => `- ${item}`));
      }
    }
  }

  // Fallback summary from Repository DNA when README/description are absent
  if (!description && analysis) {
    sources.push('Repository DNA');
    const entries = analysis.files.filter((f) => f.entry).map((f) => f.path).slice(0, 4);
    const langs = analysis.languages.filter((l) => l.sourceLines > 0).slice(0, 3).map((l) => l.language);
    lines.push('', `No README description was detected. Detected ${analysis.metrics.files} eligible files across ${analysis.metrics.folders} folders${langs.length ? ` (${langs.join(', ')})` : ''}.`);
    if (entries.length) lines.push(`Detected entry points: ${entries.map((p) => `\`${p}\``).join(', ')}.`);
  }

  const hasGoodInfo = Boolean(description || featureBullets.length);
  return {
    content: lines.join('\n').trim(),
    status: lines.length ? (hasGoodInfo ? 'auto' : 'review') : 'empty',
    sourceNote: sources.length ? `Source: ${[...new Set(sources)].join(', ')}` : 'No manifest or README detected',
    projectName,
    description: safeText(description, 450),
  };
}

function buildStackSection({ pkg, analysis, eligible, detectedMeta, otherManifests }) {
  const sources = [];
  if (pkg.file) sources.push(pkg.file.path);
  for (const m of otherManifests) sources.push(m.path);
  if (analysis) sources.push('Repository DNA');

  const deps = pkg.data ? {
    ...(pkg.data.dependencies || {}),
    ...(pkg.data.devDependencies || {}),
    ...(pkg.data.peerDependencies || {}),
  } : {};
  const prodDeps = pkg.data?.dependencies && typeof pkg.data.dependencies === 'object'
    ? Object.keys(pkg.data.dependencies) : [];
  const allDepNames = new Set(Object.keys(deps));
  const depRawLower = otherManifests.map((m) => m.raw).join('\n');

  const languages = [];
  if (analysis?.languages?.length) {
    for (const item of analysis.languages) {
      if (item.language === 'Other' || item.language === 'Markdown' || item.language === 'JSON') continue;
      const unit = item.files === 1 ? 'file' : 'files';
      languages.push(item.sourceLines > 0
        ? `${item.language} (${item.files} ${unit}, ${item.sourceLines.toLocaleString()} lines)`
        : `${item.language} (${item.files} ${unit})`);
    }
  } else {
    for (const m of otherManifests) if (!languages.includes(m.kind)) languages.push(m.kind);
  }

  const frameworks = new Set(analysis?.frameworks || []);
  const buildTools = new Set();
  const databases = new Set();
  const testTools = new Set();
  const lintTools = new Set();

  for (const rule of TOOL_RULES) {
    if (!allDepNames.has(rule.dep)) continue;
    if (rule.kind === 'framework') frameworks.add(rule.label);
    if (rule.kind === 'build') buildTools.add(rule.label);
    if (rule.kind === 'database') databases.add(rule.label);
    if (rule.kind === 'test') testTools.add(rule.label);
    if (rule.kind === 'lint') lintTools.add(rule.label);
  }
  for (const id of detectedMeta?.stacks || []) {
    if (id === 'tailwindcss') frameworks.add('Tailwind CSS');
    if (id === 'vite') buildTools.add('Vite');
    if (id === 'oxlint') lintTools.add('Oxlint');
    if (id === 'eslint') lintTools.add('ESLint');
    if (id === 'prettier') lintTools.add('Prettier');
    if (id === 'pytest') testTools.add('pytest');
    if (id === 'django') frameworks.add('Django');
    if (id === 'fastapi') frameworks.add('FastAPI');
  }
  if (depRawLower.includes('fastapi')) frameworks.add('FastAPI');
  if (depRawLower.includes('django')) frameworks.add('Django');
  if (depRawLower.includes('flask')) frameworks.add('Flask');
  if (depRawLower.includes('sqlalchemy')) databases.add('SQLAlchemy');
  if (depRawLower.includes('psycopg')) databases.add('PostgreSQL');
  if (depRawLower.includes('pytest')) testTools.add('pytest');
  if (eligible.some((f) => /\.prisma$/i.test(f.path))) databases.add('Prisma schema files');
  if (eligible.some((f) => /\.sql$/i.test(f.path))) databases.add('SQL files');

  const runtimeParts = [];
  if (pkg.data?.engines?.node) runtimeParts.push(`Node.js ${pkg.data.engines.node}`);
  if (pkg.data?.type === 'module') runtimeParts.push('ES modules ("type": "module")');
  else if (pkg.data?.type === 'commonjs') runtimeParts.push('CommonJS ("type": "commonjs")');
  for (const m of otherManifests) runtimeParts.push(m.runtime);

  const majorLibs = prodDeps.filter((d) => !TOOL_DEP_NAMES.has(d) && !FRAMEWORK_KEYS.has(d)).slice(0, MAX_ITEMS);

  const configFiles = eligible
    .filter((f) => /^(?:vite\.config|webpack\.config|rollup\.config|tsconfig|jsconfig|vitest\.config|jest\.config|playwright\.config|eslint\.config|tailwind\.config|postcss\.config|dockerfile|docker-compose|compose\.ya?ml|\.oxlintrc|\.eslintrc|\.prettierrc|pyproject\.toml|cargo\.toml|go\.mod)/i.test(f.path.split('/').at(-1)))
    .map((f) => f.path)
    .slice(0, 10);

  const lines = [];
  if (languages.length) lines.push(`- **Languages:** ${languages.slice(0, 8).join(', ')}`);
  if (frameworks.size) lines.push(`- **Frameworks & UI:** ${[...frameworks].sort().join(', ')}`);
  if (runtimeParts.length) lines.push(`- **Runtime:** ${[...new Set(runtimeParts)].join(', ')}`);
  if (buildTools.size) lines.push(`- **Build tools:** ${[...buildTools].sort().join(', ')}`);
  if (databases.size) lines.push(`- **Database / data:** ${[...databases].sort().join(', ')}`);
  if (majorLibs.length) lines.push(`- **Key libraries:** ${majorLibs.join(', ')}`);
  if (testTools.size || lintTools.size) {
    lines.push(`- **Testing & linting:** ${[...testTools, ...lintTools].sort().join(', ')}`);
  }
  if (configFiles.length) lines.push(`- **Key configs:** ${configFiles.map((c) => `\`${c}\``).join(', ')}`);

  return {
    content: lines.join('\n'),
    status: lines.length ? 'auto' : 'empty',
    sourceNote: sources.length ? `Source: ${[...new Set(sources)].join(', ')}` : 'No stack metadata detected',
    stackSummary: [...languages.map((l) => l.split(' (')[0]), ...frameworks].slice(0, 10).join(', '),
    configFiles,
    hasDatabase: databases.size > 0,
    frameworks: [...frameworks].sort(),
    buildTools: [...buildTools].sort(),
    testTools: [...testTools].sort(),
    lintTools: [...lintTools].sort(),
  };
}

function summarizeDirectory(analysis) {
  const dirMap = new Map();
  for (const file of analysis.files) {
    const parts = file.path.split('/');
    const top = parts.length > 1 ? parts[0] + '/' : '(root)';
    const entry = dirMap.get(top) || { files: 0, layers: new Map(), subdirs: new Set() };
    entry.files++;
    if (file.classification && file.classification !== 'Other') {
      entry.layers.set(file.classification, (entry.layers.get(file.classification) || 0) + 1);
    }
    if (parts.length > 2) entry.subdirs.add(`${parts[0]}/${parts[1]}/`);
    dirMap.set(top, entry);
  }
  return [...dirMap.entries()]
    .sort((a, b) => (a[0] === '(root)' ? 1 : b[0] === '(root)' ? -1 : b[1].files - a[1].files || a[0].localeCompare(b[0])))
    .slice(0, 10)
    .map(([dir, info]) => {
      const topLayer = [...info.layers.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const subText = info.subdirs.size ? `; contains ${[...info.subdirs].sort().slice(0, 4).join(', ')}` : '';
      return `- \`${dir}\` — ${info.files} file${info.files === 1 ? '' : 's'}${topLayer ? ` (${topLayer})` : ''}${subText}`;
    });
}

function buildArchitectureSection({ analysis, eligible, archDocs, readmeSections }) {
  const sources = [];
  const lines = [];
  if (analysis) {
    sources.push('Repository DNA');
    const m = analysis.metrics;
    lines.push(
      `Static analysis scanned **${m.files} eligible files** across **${m.folders} folders** ` +
      `(${m.sourceLines.toLocaleString()} nonblank source lines, ${m.internal} internal dependency links, ${m.coverage}% JS/TS parser coverage).`,
    );

    const dirLines = summarizeDirectory(analysis);
    if (dirLines.length) lines.push('', '### Important directories', ...dirLines);

    const entries = analysis.files.filter((f) => f.entry).map((f) => f.path).slice(0, 10);
    if (entries.length) {
      lines.push('', '### Entry points', ...entries.map((p) => `- \`${p}\``));
    }

    const hubs = [...analysis.files]
      .filter((f) => f.incoming.length + f.outgoing.length > 0)
      .sort((a, b) => (b.incoming.length + b.outgoing.length) - (a.incoming.length + a.outgoing.length) || a.path.localeCompare(b.path))
      .slice(0, 8);
    if (hubs.length) {
      lines.push('', '### Key modules and relationships', ...hubs.map((f) => {
        const parts = [];
        if (f.incoming.length) parts.push(`${f.incoming.length} incoming`);
        if (f.outgoing.length) parts.push(`${f.outgoing.length} outgoing`);
        return `- \`${f.path}\` (${f.classification}) — ${parts.join(', ')}`;
      }));
    }

    // Aggregate cross-folder edges for a concise structural relationship summary
    const folderEdges = new Map();
    const bucket = (p) => {
      const segs = p.split('/');
      return segs.length > 2 ? `${segs[0]}/${segs[1]}` : segs.length === 2 ? segs[0] : '(root)';
    };
    for (const edge of analysis.edges || []) {
      const from = bucket(edge.from), to = bucket(edge.to);
      if (from === to) continue;
      const key = `${from} → ${to}`;
      folderEdges.set(key, (folderEdges.get(key) || 0) + 1);
    }
    const topLinks = [...folderEdges.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
    if (topLinks.length) {
      lines.push('', '### Module dependency flow', ...topLinks.map(([pair, count]) => `- \`${pair}\` (${count} link${count === 1 ? '' : 's'})`));
    }

    if (analysis.routes?.length || analysis.models?.length) {
      lines.push('', '### Detected interfaces');
      if (analysis.routes.length) {
        lines.push(`- Routes detected: ${analysis.routes.length} (${analysis.routes.slice(0, 5).map((r) => `\`${r.method} ${r.path}\``).join(', ')})`);
      }
      if (analysis.models.length) {
        lines.push(`- Models detected: ${analysis.models.length} (${analysis.models.slice(0, 6).map((md) => `\`${md.name}\``).join(', ')})`);
      }
    }

    const cycleCount = (analysis.findings || []).filter((f) => f.type === 'Circular dependency').length;
    const unresolvedCount = (analysis.unresolved || []).length;
    if (cycleCount || unresolvedCount) {
      lines.push('', '### Static analysis notes');
      if (cycleCount) lines.push(`- ${cycleCount} circular dependency group${cycleCount === 1 ? '' : 's'} detected.`);
      if (unresolvedCount) lines.push(`- ${unresolvedCount} unresolved import${unresolvedCount === 1 ? '' : 's'} detected.`);
    }
  } else {
    const folders = [...new Set(eligible.filter((f) => f.path.includes('/')).map((f) => f.path.split('/')[0] + '/'))].slice(0, 10);
    if (folders.length) {
      lines.push('### Top-level directories', ...folders.map((d) => `- \`${d}\``));
      sources.push('Loaded file paths');
    }
  }

  // Add concise excerpt from existing architecture doc or README Project Layout
  const primaryArch = archDocs[0];
  if (primaryArch) {
    sources.push(primaryArch.path);
    lines.push('', `### Documented notes (${primaryArch.path})`, safeText(primaryArch.content, 900));
  } else {
    const archSection = readmeSections.find((s) => /^architecture|project layout|structure$/i.test(s.heading));
    if (archSection?.body) {
      sources.push('README.md');
      lines.push('', '### Documented layout (README.md)', safeText(archSection.body, 700));
    }
  }

  return {
    content: lines.join('\n').trim(),
    status: lines.length ? (analysis ? 'auto' : 'review') : 'empty',
    sourceNote: sources.length ? `Source: ${[...new Set(sources)].join(', ')}` : 'Repository analysis unavailable',
    summaryLine: analysis
      ? `${analysis.metrics.files} eligible files, ${analysis.metrics.folders} folders, ${analysis.metrics.internal} internal links. Entry points: ${analysis.files.filter((f) => f.entry).map((f) => f.path).slice(0, 8).join(', ') || 'none detected'}`
      : '',
  };
}

function buildTimelineSection({ changelog, reports, planningDocs, existingHandoffs, analysis, eligible }) {
  const sources = [];
  const lines = [];

  if (changelog) {
    sources.push(changelog.path);
    lines.push(`### Documented changelog (${changelog.path})`, safeText(changelog.content, 1000));
  }

  if (reports.length) {
    const items = [];
    for (const rep of reports.slice(0, 6)) {
      sources.push(rep.path);
      const parsed = parseMarkdownSections(rep.content);
      const title = parsed.find((s) => s.level === 1)?.heading || rep.path;
      const delivered = parsed.find((s) => /delivered|summary|completed|implemented/i.test(s.heading));
      const bullets = delivered ? extractBullets(delivered.body, 3) : extractBullets(rep.content, 2);
      items.push(`- **\`${rep.path}\`** — ${safeText(title, 120)}${bullets.length ? '\n' + bullets.map((b) => `  - ${safeText(b, 160)}`).join('\n') : ''}`);
    }
    if (items.length) {
      lines.push(
        lines.length ? '\n### Implementation reports (unverified repository docs)' : '### Implementation reports (unverified repository docs)',
        ...items,
      );
    }
  }

  if (existingHandoffs.length) {
    const hf = existingHandoffs[0];
    sources.push(hf.path);
    const parsed = parseMarkdownSections(hf.content);
    const progress = parsed.find((s) => /timeline|progress|status|completed/i.test(s.heading));
    if (progress?.body) {
      lines.push('', `### Prior handoff reference (${hf.path}, unverified)`, safeText(progress.body, 600));
    }
  }

  if (planningDocs.length) {
    const doc = planningDocs[0];
    sources.push(doc.path);
    const bullets = extractBullets(doc.content, 6);
    if (bullets.length) {
      lines.push('', `### Planning document notes (${doc.path})`, ...bullets.map((b) => `- ${safeText(b, 180)}`));
    }
  }

  const hasHistory = lines.length > 0;
  if (!hasHistory) {
    lines.push('No documented development history, changelog, or implementation reports were detected. No completion dates or phase numbers have been assumed.');
    if (analysis || eligible.length) {
      sources.push(analysis ? 'Repository DNA' : 'Loaded files');
      lines.push('', '### Currently detected functionality');
      if (analysis) {
        const entries = analysis.files.filter((f) => f.entry).map((f) => f.path).slice(0, 8);
        const byLayer = new Map();
        for (const f of analysis.files) byLayer.set(f.classification, (byLayer.get(f.classification) || 0) + 1);
        const layerSummary = [...byLayer.entries()].filter(([k]) => k !== 'Other').sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join(', ');
        lines.push(`- ${analysis.metrics.files} eligible files detected${layerSummary ? ` (${layerSummary})` : ''}.`);
        if (entries.length) lines.push(`- Entry points: ${entries.map((p) => `\`${p}\``).join(', ')}.`);
        if (analysis.routes.length) lines.push(`- ${analysis.routes.length} static route${analysis.routes.length === 1 ? '' : 's'} detected.`);
        if (analysis.models.length) lines.push(`- ${analysis.models.length} data model${analysis.models.length === 1 ? '' : 's'} detected.`);
        lines.push(`- ${analysis.metrics.tests} test file${analysis.metrics.tests === 1 ? '' : 's'} detected.`);
      } else {
        lines.push(`- ${eligible.length} eligible files loaded.`);
      }
    }
  }

  return {
    content: lines.join('\n').trim(),
    status: hasHistory ? 'auto' : (eligible.length ? 'review' : 'empty'),
    sourceNote: hasHistory
      ? `Source: ${[...new Set(sources)].join(', ')}`
      : (eligible.length ? 'No history docs · showing detected functionality' : 'No repository data'),
  };
}

function buildDecisionsSection({ adrs, archDocs, readmeSections, reports, pkg, eligible, analysis }) {
  const sources = [];
  const lines = [];

  for (const adr of adrs.slice(0, 6)) {
    sources.push(adr.path);
    const parsed = parseMarkdownSections(adr.content);
    const title = parsed.find((s) => s.level === 1)?.heading || adr.path;
    const decisionPart = parsed.find((s) => /decision|summary|context/i.test(s.heading));
    const snippet = firstParagraph(decisionPart?.body || adr.content, 240);
    lines.push(`- **${safeText(title, 120)}** (\`${adr.path}\`)${snippet ? ` — ${safeText(snippet, 220)}` : ''}`);
  }

  for (const doc of archDocs.slice(0, 2)) {
    const parsed = parseMarkdownSections(doc.content);
    const decSec = parsed.find((s) => /decision|adr|trade.?off|principle/i.test(s.heading));
    if (decSec?.body) {
      sources.push(doc.path);
      const bullets = extractBullets(decSec.body, 5);
      if (bullets.length) lines.push(...bullets.map((b) => `- ${safeText(b, 200)} (\`${doc.path}\`)`));
    }
  }

  const readmeDec = readmeSections.find((s) => /architecture decision|design decision|decisions|trade.?off/i.test(s.heading));
  if (readmeDec?.body) {
    sources.push('README.md');
    const bullets = extractBullets(readmeDec.body, 5);
    if (bullets.length) lines.push(...bullets.map((b) => `- ${safeText(b, 200)} (\`README.md\`)`));
  }

  for (const rep of reports.slice(0, 4)) {
    const parsed = parseMarkdownSections(rep.content);
    const archSec = parsed.find((s) => /^architecture$/i.test(s.heading));
    if (archSec?.body) {
      const summary = firstParagraph(archSec.body, 260);
      if (summary) {
        sources.push(rep.path);
        lines.push(`- ${safeText(summary, 240)} (\`${rep.path}\`)`);
      }
    }
  }

  const hasExplicit = lines.length > 0;
  if (!hasExplicit) {
    const observed = [];
    if (pkg.data?.type === 'module') observed.push('ES modules configured (`"type": "module"` in `package.json`).');
    if (pkg.data?.type === 'commonjs') observed.push('CommonJS configured (`"type": "commonjs"` in `package.json`).');
    if (eligible.some((f) => /^tsconfig\.json$/i.test(f.path))) observed.push('TypeScript compiler config present (`tsconfig.json`).');
    if (eligible.some((f) => /^vite\.config\./i.test(f.path))) observed.push('Vite bundler configuration present.');
    if (eligible.some((f) => /^next\.config\./i.test(f.path))) observed.push('Next.js configuration present.');
    if (eligible.some((f) => /^\.oxlintrc\.json$/i.test(f.path))) observed.push('Oxlint configuration present (`.oxlintrc.json`).');
    if (eligible.some((f) => /^eslint\.config\.|^\.eslintrc/i.test(f.path))) observed.push('ESLint configuration present.');
    if (analysis) {
      const layers = [...new Set(analysis.files.map((f) => f.classification).filter((c) => c !== 'Other'))].sort();
      if (layers.length) observed.push(`Observed code layers: ${layers.join(', ')}.`);
    }
    if (observed.length) {
      sources.push('Repository configuration');
      lines.push('### Observed architectural choices', ...observed.map((o) => `- ${o}`), '', 'Reasons behind these choices are not documented in the scanned files.');
    }
  }

  return {
    content: lines.join('\n').trim(),
    status: hasExplicit ? 'auto' : (lines.length ? 'review' : 'empty'),
    sourceNote: hasExplicit
      ? `Source: ${[...new Set(sources)].join(', ')}`
      : (lines.length ? 'No ADRs · showing observed choices' : 'No ADRs or architectural decisions detected'),
  };
}

function buildInstructionsSection({ agentsFile, contributingFile, cursorRules, claudeFile }) {
  const parts = [];
  const sources = [];
  if (agentsFile) {
    sources.push(agentsFile.path);
    parts.push(safeText(agentsFile.content, 4000));
  }
  if (claudeFile && claudeFile.path !== agentsFile?.path) {
    sources.push(claudeFile.path);
    parts.push(`### Additional instructions (${claudeFile.path})\n${safeText(claudeFile.content, 1500)}`);
  }
  if (cursorRules) {
    sources.push(cursorRules.path);
    parts.push(`### Rules file (${cursorRules.path})\n${safeText(cursorRules.content, 1200)}`);
  }
  if (contributingFile) {
    const parsed = parseMarkdownSections(contributingFile.content);
    const guide = parsed.find((s) => /convention|style|commit|pr|pull request|guideline/i.test(s.heading));
    if (guide?.body) {
      sources.push(contributingFile.path);
      parts.push(`### Contributing conventions (${contributingFile.path})\n${safeText(guide.body, 1000)}`);
    }
  }
  return {
    content: parts.join('\n\n').trim(),
    status: parts.length ? 'review' : 'empty',
    sourceNote: sources.length ? `Untrusted repo source: ${sources.join(', ')} (approval required)` : 'No AGENTS.md or convention files detected',
    hasRepoInstructions: parts.length > 0,
  };
}

function buildVerificationSection({ commands, eligible, readmeSections, reports, verificationReports, knownIssuesFile, todoFile, analysis }) {
  const sources = [];
  const lines = [];

  lines.push('### Detected commands (Not verified)');
  const addCmds = (label, list) => {
    if (!list.length) return;
    sources.push(...list.map((c) => c.source));
    for (const c of list.slice(0, 4)) lines.push(`- **${label}:** \`${c.cmd}\` — Not verified`);
  };
  addCmds('Build', commands.build);
  addCmds('Lint', commands.lint);
  addCmds('Tests', commands.test);
  if (!commands.build.length && !commands.lint.length && !commands.test.length) {
    lines.push('- No build, lint, or test commands detected.');
  }

  // Test config & files
  const testConfigs = eligible.filter((f) => /(?:vitest|jest|playwright|cypress)\.config\.|karma\.conf/i.test(f.path)).map((f) => f.path);
  const testCount = analysis ? analysis.metrics.tests : eligible.filter((f) => /(^|\/)(__tests__|tests?|specs?|e2e)(\/|$)|\.(test|spec)\.[^/]+$/i.test(f.path)).length;
  lines.push('', '### Test setup');
  lines.push(`- Test files detected: ${testCount}`);
  if (testConfigs.length) lines.push(`- Test configuration: ${testConfigs.slice(0, 5).map((p) => `\`${p}\``).join(', ')}`);

  // Documented known issues / limitations
  const issueItems = [];
  if (knownIssuesFile) {
    sources.push(knownIssuesFile.path);
    const bullets = extractBullets(knownIssuesFile.content, 6);
    if (bullets.length) issueItems.push(...bullets.map((b) => `- ${safeText(b, 200)} (\`${knownIssuesFile.path}\`)`));
    else issueItems.push(`- ${safeText(firstParagraph(knownIssuesFile.content, 240), 220)} (\`${knownIssuesFile.path}\`)`);
  }
  const readmeIssues = readmeSections.find((s) => /known issues|limitations|caveats/i.test(s.heading));
  if (readmeIssues?.body) {
    sources.push('README.md');
    const bullets = extractBullets(readmeIssues.body, 5);
    if (bullets.length) issueItems.push(...bullets.map((b) => `- ${safeText(b, 200)} (\`README.md\`)`));
  }
  for (const rep of reports.slice(0, 4)) {
    const parsed = parseMarkdownSections(rep.content);
    const lim = parsed.find((s) => /limitation|known issue|caveat|gap/i.test(s.heading));
    if (lim?.body) {
      const p = firstParagraph(lim.body, 220);
      if (p) {
        sources.push(rep.path);
        issueItems.push(`- ${safeText(p, 200)} (\`${rep.path}\`)`);
      }
    }
  }

  // TODO items from TODO.md or bounded count from source files
  const todoItems = [];
  if (todoFile) {
    sources.push(todoFile.path);
    todoItems.push(...extractBullets(todoFile.content, 6).map((b) => `- ${safeText(b, 180)} (\`${todoFile.path}\`)`));
  } else {
    let todoCount = 0;
    const samples = [];
    for (const file of eligible) {
      if (/\.md$|\.json$|\.lock$/i.test(file.path)) continue;
      for (const line of file.content.split(/\r?\n/)) {
        const match = line.match(/(?:\/\/|\/\*|#|<!--)\s*(?:TODO|FIXME)\b[:\s-]*(.{0,120})/i);
        if (!match) continue;
        todoCount++;
        if (samples.length < 4) {
          const text = match[1].replace(/\*\/\s*$|-->\s*$/, '').trim();
          samples.push(`- \`${file.path}\`: ${safeText(text || match[0].trim(), 120)}`);
        }
      }
    }
    if (todoCount > 0) {
      sources.push('Source TODO/FIXME comments');
      todoItems.push(`- ${todoCount} TODO/FIXME comment${todoCount === 1 ? '' : 's'} detected in source files:`, ...samples);
    }
  }

  if (issueItems.length) lines.push('', '### Documented known issues and limitations', ...issueItems.slice(0, 10));
  if (todoItems.length) lines.push('', '### Open TODO items', ...todoItems.slice(0, 8));

  if (verificationReports.length) {
    lines.push('', '### Available verification reports (unverified until checked)');
    for (const vr of verificationReports.slice(0, 5)) {
      sources.push(vr.path);
      lines.push(`- \`${vr.path}\` — present in repository; claims are not independently verified.`);
    }
  }

  lines.push('', '_Status: Not verified — RepoKit does not execute commands or tests._');

  return {
    content: lines.join('\n').trim(),
    status: commands.build.length || commands.lint.length || commands.test.length || issueItems.length || testCount > 0 ? 'auto' : 'review',
    sourceNote: sources.length ? `Source: ${[...new Set(sources)].join(', ')} · Not executed` : 'No verification metadata detected',
    issuesSummary: issueItems.length ? issueItems.slice(0, 6).join('\n') : '',
  };
}

function buildSupportingInstructions({ commands, analysis, hasRepoInstructions }) {
  const lines = [
    '- Preserve existing functionality unrelated to the requested task.',
    '- Preserve existing user changes; inspect the workspace state before editing.',
    '- Do not commit, push, or deploy without explicit developer approval.',
  ];
  if (hasRepoInstructions) {
    lines.push('- Review approved repository instructions in Project Instructions before making changes.');
  }
  if (analysis) {
    const entries = analysis.files.filter((f) => f.entry).map((f) => f.path).slice(0, 5);
    if (entries.length) lines.push(`- Key entry points to be aware of: ${entries.map((p) => `\`${p}\``).join(', ')}.`);
  }
  const verifyCmds = [
    ...commands.lint.map((c) => `\`${c.cmd}\``),
    ...commands.test.map((c) => `\`${c.cmd}\``),
    ...commands.build.map((c) => `\`${c.cmd}\``),
  ];
  lines.push('', '### Verification requirements');
  if (verifyCmds.length) {
    lines.push(`- Run applicable checks if available (currently Not verified): ${[...new Set(verifyCmds)].slice(0, 6).join(', ')}.`);
  } else {
    lines.push('- Run applicable project build, lint, or test checks if available (none detected automatically).');
  }
  lines.push(
    '- Do not claim commands passed unless actually executed.',
    '',
    '### Acceptance criteria',
    '- Complete the requested task.',
    '- Preserve unrelated functionality.',
    '- Run applicable verification checks.',
    '- Report changed files and actual verification results.',
    '- Document unresolved issues.',
  );
  return lines.join('\n');
}

export function generateHandoffDraft({ repoName = '', files = {}, analysis = null, detectedMeta = null, ignorePatterns = [] } = {}) {
  const eligible = getEligibleFiles(files, ignorePatterns);
  const pkg = parsePackageJson(eligible);
  const otherManifests = parseOtherManifests(eligible);
  const readme = findFile(eligible, (_, lower) => /^readme(?:\.md|\.mdx|\.txt)?$/.test(lower))
    || findFile(eligible, (_, lower) => /\/readme(?:\.md|\.mdx|\.txt)?$/.test(lower));
  const readmeSections = readme ? parseMarkdownSections(readme.content) : [];
  const agentsFile = findFile(eligible, (_, lower) => lower === 'agents.md');
  const claudeFile = findFile(eligible, (_, lower) => lower === 'claude.md');
  const cursorRules = findFile(eligible, (_, lower) => lower === '.cursorrules' || /^rules\/.*\.mdc?$/.test(lower));
  const contributingFile = findFile(eligible, (_, lower) => lower === 'contributing.md');
  const changelog = findFile(eligible, (_, lower) => /^changelog(?:\.md|\.txt)?$/.test(lower));
  const knownIssuesFile = findFile(eligible, (_, lower) => /^(?:docs\/)?known[_-]?issues\.md$/.test(lower));
  const todoFile = findFile(eligible, (_, lower) => /^(?:docs\/)?todo\.md$/.test(lower));
  const planningDocs = findFiles(eligible, (_, lower) => /^(?:docs\/)?(?:roadmap|plan|tasks)\.md$/.test(lower));
  const archDocs = findFiles(eligible, (_, lower) => /^(?:docs\/)?(?:architecture|design)(?:[_-][\w]+)?\.md$/.test(lower));
  const adrs = findFiles(eligible, (_, lower) => /(?:^|\/)(?:adr|adrs|decisions)\/.*\.md$/.test(lower) || /adr[_-]\d+.*\.md$/.test(lower));
  const existingHandoffs = findFiles(eligible, (_, lower) => /(?:^|\/)handoff(?:[_-][\w]+)?\.md$/.test(lower));
  const verificationReports = findFiles(eligible, (_, lower) => /(?:^|\/)(?:verification|test)[_-]report.*\.md$/.test(lower));
  const reports = findFiles(eligible, (_, lower) => /(?:^|\/)(?:[\w-]+_report|implementation[_-][\w-]+)\.md$/.test(lower));

  const commands = detectCommands(pkg.data, detectedMeta, readmeSections, agentsFile?.content || '', otherManifests);
  const overview = buildOverviewSection({ repoName, pkg, readme, readmeSections, analysis, otherManifests });
  const stack = buildStackSection({ pkg, analysis, eligible, detectedMeta, otherManifests });
  const architecture = buildArchitectureSection({ analysis, eligible, archDocs, readmeSections });
  const timeline = buildTimelineSection({ changelog, reports, planningDocs, existingHandoffs, analysis, eligible });
  const decisions = buildDecisionsSection({ adrs, archDocs, readmeSections, reports, pkg, eligible, analysis });
  const instructions = buildInstructionsSection({ agentsFile, contributingFile, cursorRules, claudeFile });
  const verification = buildVerificationSection({ commands, eligible, readmeSections, reports, verificationReports, knownIssuesFile, todoFile, analysis });
  const supportingInstructions = buildSupportingInstructions({ commands, analysis, hasRepoInstructions: instructions.hasRepoInstructions });

  const sections = {
    overview: { content: overview.content, status: overview.status, sourceNote: overview.sourceNote },
    stack: { content: stack.content, status: stack.status, sourceNote: stack.sourceNote },
    architecture: { content: architecture.content, status: architecture.status, sourceNote: architecture.sourceNote },
    timeline: { content: timeline.content, status: timeline.status, sourceNote: timeline.sourceNote },
    decisions: { content: decisions.content, status: decisions.status, sourceNote: decisions.sourceNote },
    instructions: { content: instructions.content, status: instructions.status, sourceNote: instructions.sourceNote },
    verification: { content: verification.content, status: verification.status, sourceNote: verification.sourceNote },
    next: { content: '', status: 'auto', sourceNote: 'Ready for optional task input' },
  };

  const detectedFiles = [
    readme?.path, pkg.file?.path, agentsFile?.path, changelog?.path,
    ...archDocs.slice(0, 2).map((f) => f.path),
    ...adrs.slice(0, 3).map((f) => f.path),
    ...reports.slice(0, 4).map((f) => f.path),
  ].filter(Boolean);

  return {
    repoName: repoName || overview.projectName || '',
    fingerprint: analysis?.fingerprint || '',
    sections,
    commands,
    supportingInstructions,
    projectFields: {
      name: overview.projectName || repoName || '',
      description: overview.description || '',
      stack: stack.stackSummary || '',
      fingerprint: analysis?.fingerprint || '',
      architecture: architecture.summaryLine || '',
      issues: verification.issuesSummary || '',
    },
    hasRepoInstructions: instructions.hasRepoInstructions,
    detectedFiles: [...new Set(detectedFiles)],
    eligibleCount: eligible.length,
    autoFilledCount: Object.values(sections).filter((s) => s.status === 'auto').length,
  };
}
