import { getExtension } from './ignoreRules.js';

const C_LIKE_EXTS = new Set([
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts',
  '.css', '.scss', '.less', '.java', '.kt', '.go', '.rs', '.c', '.h', '.cpp', '.hpp', '.cs', '.swift',
]);

const REGEX_SUPPORT_EXTS = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);
const JSX_EXTS = new Set(['.jsx', '.tsx']);
const HASH_EXTS = new Set(['.py', '.sh', '.bash', '.zsh', '.yml', '.yaml', '.toml', '.rb', '.r', '.pl', '.cfg', '.ini']);
const HTML_EXTS = new Set(['.html', '.htm', '.xml', '.svg', '.vue', '.svelte']);

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'yield', 'await', 'new', 'in', 'instanceof', 'of',
]);

function canStartRegex(prevChar, prevWord) {
  if (!prevChar) return true;
  if ('([{:;,=!?&|+-*%^~<>'.includes(prevChar)) return true;
  if (prevWord && REGEX_PRECEDING_KEYWORDS.has(prevWord)) return true;
  return false;
}

function stripCLikeComments(code, { allowRegex = false, allowJsx = false } = {}) {
  let out = '';
  let i = 0;
  const len = code.length;
  let lastSigChar = '';
  let currentWord = '';

  const recordSig = (ch) => {
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      return;
    }
    lastSigChar = ch;
    if (/[a-zA-Z0-9_$]/.test(ch)) {
      currentWord += ch;
    } else {
      currentWord = '';
    }
  };

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // String literals: '...', "...", `...`
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = code[i];
        out += c;
        if (c === '\\' && i + 1 < len) {
          out += code[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      lastSigChar = quote;
      currentWord = '';
      continue;
    }

    // JSX comment: {/* ... */}
    if (allowJsx && ch === '{' && next === '/' && code[i + 2] === '*') {
      const end = code.indexOf('*/', i + 3);
      if (end !== -1) {
        let j = end + 2;
        while (j < len && (code[j] === ' ' || code[j] === '\t')) j++;
        if (code[j] === '}') {
          const slice = code.slice(i, j + 1);
          out += slice.replace(/[^\n]/g, '');
          i = j + 1;
          continue;
        }
      }
    }

    // Single-line comment //
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && code[i] !== '\n') i++;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end === -1) {
        i = len;
        break;
      }
      const slice = code.slice(i, end + 2);
      out += slice.replace(/[^\n]/g, '');
      i = end + 2;
      continue;
    }

    // Regex literal /.../flags (JS/TS only, heuristic)
    if (allowRegex && ch === '/' && next !== '/' && next !== '*' && canStartRegex(lastSigChar, currentWord)) {
      let j = i + 1;
      let inCharClass = false;
      let isRegex = false;
      while (j < len) {
        const c = code[j];
        if (c === '\n' || c === '\r') break;
        if (c === '\\' && j + 1 < len) {
          j += 2;
          continue;
        }
        if (c === '[') inCharClass = true;
        else if (c === ']') inCharClass = false;
        else if (c === '/' && !inCharClass) {
          isRegex = true;
          j++;
          while (j < len && /[a-z]/i.test(code[j])) j++;
          break;
        }
        j++;
      }
      if (isRegex) {
        out += code.slice(i, j);
        i = j;
        lastSigChar = '/';
        currentWord = '';
        continue;
      }
    }

    out += ch;
    recordSig(ch);
    i++;
  }

  return out;
}

function stripHashComments(code) {
  let out = '';
  let i = 0;
  const len = code.length;

  // Preserve shebang line
  if (code.startsWith('#!')) {
    const nl = code.indexOf('\n');
    if (nl === -1) return code;
    out += code.slice(0, nl + 1);
    i = nl + 1;
  }

  while (i < len) {
    const ch = code[i];

    // Triple-quoted strings in Python
    if ((ch === '"' || ch === "'") && code[i + 1] === ch && code[i + 2] === ch) {
      const triple = ch + ch + ch;
      out += triple;
      i += 3;
      while (i < len) {
        if (code[i] === '\\' && i + 1 < len) {
          out += code[i] + code[i + 1];
          i += 2;
          continue;
        }
        if (code.startsWith(triple, i)) {
          out += triple;
          i += 3;
          break;
        }
        out += code[i];
        i++;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = code[i];
        out += c;
        if (c === '\\' && i + 1 < len) {
          out += code[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      continue;
    }

    if (ch === '#') {
      while (i < len && code[i] !== '\n') i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function stripHtmlComments(code) {
  return code.replace(/<!--[\s\S]*?-->/g, (match) => match.replace(/[^\n]/g, ''));
}

function cleanupBlankLines(text) {
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
}

export function stripComments(text, filename = '') {
  if (!text || typeof text !== 'string') return '';
  const ext = getExtension(filename);

  let stripped = text;
  if (C_LIKE_EXTS.has(ext)) {
    stripped = stripCLikeComments(text, {
      allowRegex: REGEX_SUPPORT_EXTS.has(ext),
      allowJsx: JSX_EXTS.has(ext),
    });
  } else if (HASH_EXTS.has(ext)) {
    stripped = stripHashComments(text);
  } else if (HTML_EXTS.has(ext)) {
    stripped = stripHtmlComments(text);
    if (ext === '.vue' || ext === '.svelte') {
      // Keep simple HTML stripping for mixed templates to stay safe
      return cleanupBlankLines(stripped);
    }
  } else {
    return text;
  }

  return cleanupBlankLines(stripped);
}
