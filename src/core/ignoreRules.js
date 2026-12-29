export const MAX_FILE_BYTES = 500 * 1024; // 500 KB cap per file

/** Default names added after the first release, by the version of the list that brought them. They often stand for thousands of files. */
const LATER_IGNORE_PATTERNS = {
  2: ['.venv', 'venv', 'site-packages', '.tox', '.mypy_cache', '.ruff_cache', '.gradle'],
  3: ['.claude/worktrees'], // whole copies of the project, one for each session of Claude Code
};
export const IGNORE_VERSION = 3;

export const DEFAULT_IGNORE_PATTERNS = [
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'coverage',
  '.cache',
  '.turbo',
  '.vite',
  '__pycache__',
  '.pytest_cache',
  'target',
  'vendor',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'Cargo.lock',
  'poetry.lock',
  '.DS_Store',
  'Thumbs.db',
  ...Object.values(LATER_IGNORE_PATTERNS).flat(),
];
/** A list saved with an older version gets the names that were added since. Those that were taken out by hand stay out. */
export const updatedPatterns = (saved, version) => [...new Set([...saved, ...Object.entries(LATER_IGNORE_PATTERNS).flatMap(([added, names]) => (added > version ? names : []))])];

export const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.avif', '.tiff',
  '.pdf', '.zip', '.tar', '.gz', '.bz2', '.xz', '.7z', '.rar',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.mp4', '.mov', '.avi', '.webm', '.wav', '.ogg', '.flac', '.m4a',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.wasm',
  '.sqlite', '.sqlite3', '.db',
  '.class', '.pyc', '.pyo', '.o', '.a', '.lib',
  '.glb', '.ktx2', '.hdr', '.exr', '.fbx', '.blend',
  '.psd', '.sketch', '.fig', '.jar', '.nupkg', '.dmg', '.iso',
]);

const SENSITIVE_BASENAME_RE =
  /^(?:\.env(?:\.(?!example$|sample$|template$).+)?|id_rsa|id_ed25519|id_ecdsa)$/i;
const SENSITIVE_EXT_RE = /\.(?:pem|key|p12|pfx|keystore|jks)$/i;

export function normalizeRelPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/');
}

export function getBasename(relPath) {
  const clean = normalizeRelPath(relPath);
  const idx = clean.lastIndexOf('/');
  return idx === -1 ? clean : clean.slice(idx + 1);
}

export function getExtension(filename) {
  const base = getBasename(filename);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot).toLowerCase();
}

export function isBinaryExtension(filename) {
  return BINARY_EXTENSIONS.has(getExtension(filename));
}

export function isSensitiveFilename(relPath) {
  const base = getBasename(relPath);
  if (!base) return false;
  return SENSITIVE_BASENAME_RE.test(base) || SENSITIVE_EXT_RE.test(base);
}

export function isEnvTemplateFilename(relPath) {
  const base = getBasename(relPath);
  return /^\.env\.(?:example|sample|template)$/i.test(base);
}

function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

export function matchesIgnorePattern(relPath, rawPattern) {
  const cleanPath = normalizeRelPath(relPath);
  const pattern = normalizeRelPath(rawPattern).replace(/\/+$/, '');
  if (!cleanPath || !pattern) return false;

  const segments = cleanPath.split('/');
  const basename = segments[segments.length - 1];

  // Wildcard patterns match basename (or full path if the pattern includes '/')
  if (pattern.includes('*') || pattern.includes('?')) {
    const regex = globToRegExp(pattern);
    if (pattern.includes('/')) {
      return regex.test(cleanPath);
    }
    return regex.test(basename) || segments.some((seg) => regex.test(seg));
  }

  // Relative path patterns containing '/' match exact path or directory prefix
  if (pattern.includes('/')) {
    return (
      cleanPath === pattern ||
      cleanPath.startsWith(`${pattern}/`) ||
      cleanPath.includes(`/${pattern}/`) ||
      cleanPath.endsWith(`/${pattern}`)
    );
  }

  // Plain names match exact path segments (folders or basenames) — never substrings
  const lowerPattern = pattern.toLowerCase();
  return segments.some((seg) => seg.toLowerCase() === lowerPattern);
}

export function shouldIgnorePath(relPath, patterns = DEFAULT_IGNORE_PATTERNS) {
  const cleanPath = normalizeRelPath(relPath);
  if (!cleanPath) return true;
  return patterns.some((pattern) => matchesIgnorePattern(cleanPath, pattern));
}

export function parseIgnoreText(text) {
  const seen = new Set();
  const out = [];
  for (const line of String(text || '').split(/\r?\n|,/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

export function formatIgnorePatterns(patterns) {
  return (patterns || []).join('\n');
}
