import { getExtension } from './ignoreRules.js';

const SKELETON_EXTS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx']);

export function isSkeletonSupported(path = '') {
  return SKELETON_EXTS.has(getExtension(path));
}

function findMatchingBrace(code, openIndex) {
  let depth = 0;
  let i = openIndex;
  const n = code.length;
  let prevSig = '';

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && code[i] !== '\n') i++;
      continue;
    }

    // Multi-line comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < n) {
        if (code[i] === '\\') { i += 2; continue; }
        if (code[i] === quote) { i++; break; }
        i++;
      }
      prevSig = 's';
      continue;
    }

    // Template literal
    if (ch === '`') {
      i++;
      while (i < n) {
        if (code[i] === '\\') { i += 2; continue; }
        if (code[i] === '`') { i++; break; }
        if (code[i] === '$' && code[i + 1] === '{') {
          const end = findMatchingBrace(code, i + 1);
          if (end === -1) return -1;
          i = end + 1;
          continue;
        }
        i++;
      }
      prevSig = '`';
      continue;
    }

    // Regex literal heuristic
    if (ch === '/' && (!prevSig || '(=,:[!&|?{};\n+-*~%^<>'.includes(prevSig))) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n && code[j] !== '\n') {
        if (code[j] === '\\') { j += 2; continue; }
        if (code[j] === '[') inClass = true;
        else if (code[j] === ']') inClass = false;
        else if (code[j] === '/' && !inClass) { closed = true; j++; break; }
        j++;
      }
      if (closed) {
        while (j < n && /[a-z]/i.test(code[j])) j++;
        i = j;
        prevSig = 'r';
        continue;
      }
    }

    if (ch === '{') {
      depth++;
      prevSig = '{';
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
      prevSig = '}';
    } else if (!/\s/.test(ch)) {
      prevSig = ch;
    }
    i++;
  }
  return -1;
}

const FN_HEADER_RE = /^(?:\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s*\*?\s*[A-Za-z0-9_$]*\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^{=]+)?\s*)$/;
const ARROW_HEADER_RE = /(?:\)\s*(?::\s*[^{=]+)?\s*=>\s*)$/;
const METHOD_HEADER_RE = /^\s*(?:(?:public|private|protected|static|async|override|get|set)\s+)*\*?\s*[A-Za-z0-9_$#]+\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?::\s*[^{=]+)?\s*$/;
const CONTROL_RE = /^\s*(?:if|else|for|while|switch|catch|finally|try|do|with|interface|type|enum|class|namespace|import|export\s+(?:type\s+)?\{)/;

function shouldCollapseHeader(prefix, insideClass) {
  const clean = prefix.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!clean) return false;
  if (CONTROL_RE.test(clean) && !ARROW_HEADER_RE.test(clean) && !/\bfunction\b/.test(clean)) return false;
  if (ARROW_HEADER_RE.test(clean)) return true;
  if (FN_HEADER_RE.test(clean)) return true;
  if (insideClass && METHOD_HEADER_RE.test(clean) && !/^(?:if|for|while|switch|catch)\b/.test(clean)) return true;
  return false;
}

function collapseBodies(source, insideClass = false) {
  let out = '';
  let omittedLines = 0;
  let i = 0;
  const n = source.length;
  let headerStart = 0;
  let prevSig = '';

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '/' && next === '/') {
      const start = i;
      i += 2;
      while (i < n && source[i] !== '\n') i++;
      out += source.slice(start, i);
      continue;
    }

    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      out += source.slice(start, i);
      continue;
    }

    if (ch === '"' || ch === "'") {
      const start = i;
      const quote = ch;
      i++;
      while (i < n) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === quote) { i++; break; }
        i++;
      }
      out += source.slice(start, i);
      prevSig = 's';
      continue;
    }

    if (ch === '`') {
      const start = i;
      i++;
      while (i < n) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === '`') { i++; break; }
        if (source[i] === '$' && source[i + 1] === '{') {
          const end = findMatchingBrace(source, i + 1);
          if (end === -1) return { text: source, omittedLines: 0, ok: false };
          i = end + 1;
          continue;
        }
        i++;
      }
      out += source.slice(start, i);
      prevSig = '`';
      continue;
    }

    if (ch === '/' && (!prevSig || '(=,:[!&|?{};\n+-*~%^<>'.includes(prevSig))) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n && source[j] !== '\n') {
        if (source[j] === '\\') { j += 2; continue; }
        if (source[j] === '[') inClass = true;
        else if (source[j] === ']') inClass = false;
        else if (source[j] === '/' && !inClass) { closed = true; j++; break; }
        j++;
      }
      if (closed) {
        while (j < n && /[a-z]/i.test(source[j])) j++;
        out += source.slice(i, j);
        i = j;
        prevSig = 'r';
        continue;
      }
    }

    if (ch === ';' || ch === '\n') {
      out += ch;
      if (ch === ';') headerStart = i + 1;
      else if (prevSig === ';' || prevSig === '}' || prevSig === '') headerStart = i + 1;
      i++;
      continue;
    }

    if (ch === '{') {
      const closeIdx = findMatchingBrace(source, i);
      if (closeIdx === -1) return { text: source, omittedLines: 0, ok: false };

      const header = source.slice(headerStart, i);
      const inner = source.slice(i + 1, closeIdx);
      const lineCount = inner.split('\n').length - 1;

      if (/\bclass\s+[A-Za-z0-9_$]*/.test(header) && !/\b(?:function|=>)\b/.test(header)) {
        const sub = collapseBodies(inner, true);
        if (!sub.ok) return { text: source, omittedLines: 0, ok: false };
        out += `{${sub.text}}`;
        omittedLines += sub.omittedLines;
        i = closeIdx + 1;
        headerStart = i;
        prevSig = '}';
        continue;
      }

      if (lineCount >= 2 && shouldCollapseHeader(header, insideClass)) {
        out += `{ /* … ${lineCount} lines omitted */ }`;
        omittedLines += lineCount;
        i = closeIdx + 1;
        headerStart = i;
        prevSig = '}';
        continue;
      }

      out += ch;
      headerStart = i + 1;
      prevSig = '{';
      i++;
      continue;
    }

    out += ch;
    if (!/\s/.test(ch)) prevSig = ch;
    i++;
  }

  return { text: out, omittedLines, ok: true };
}

export function extractSkeleton(content, path = '') {
  const source = String(content ?? '');
  if (!source || !isSkeletonSupported(path)) {
    return { text: source, omittedLines: 0, changed: false };
  }
  const res = collapseBodies(source, false);
  if (!res.ok || res.omittedLines === 0) {
    return { text: source, omittedLines: 0, changed: false };
  }
  return {
    text: res.text,
    omittedLines: res.omittedLines,
    changed: true,
  };
}
