import { isEnvTemplateFilename, isSensitiveFilename } from './ignoreRules.js';

const MAX_SCAN_LINE_LENGTH = 4000;
const REDACTED = '[REDACTED_SECRET]';

// Prefix strings constructed cleanly to avoid false positives when scanning this file itself
const SECRET_RULES = [
  {
    id: 'private-key',
    label: 'Private key header',
    severity: 'high',
    regex: new RegExp('-----BEGIN (?:[A-Z ]+ )?PRIVATE ' + 'KEY(?: BLOCK)?-----', 'g'),
    message: 'Private key material detected. Never paste or commit private keys.',
  },
  {
    id: 'openai-anthropic-key',
    label: 'LLM API key pattern',
    severity: 'high',
    regex: new RegExp('\\b(sk-(?:proj-|ant-|test-fake)?[A-Za-z0-9_-]{16,})\\b', 'g'),
    message: 'Looks like an OpenAI/Anthropic-style API key. Replace with an env placeholder.',
  },
  {
    id: 'github-token',
    label: 'GitHub token pattern',
    severity: 'high',
    regex: new RegExp('\\b((?:gh[pousr]|github_pat)_[A-Za-z0-9_]{16,})\\b', 'g'),
    message: 'Looks like a GitHub personal access token.',
  },
  {
    id: 'google-api-key',
    label: 'Google API key pattern',
    severity: 'high',
    regex: new RegExp('\\b(AI' + 'za[0-9A-Za-z_-]{20,})\\b', 'g'),
    message: 'Looks like a Google API key.',
  },
  {
    id: 'aws-access-key',
    label: 'AWS access key ID',
    severity: 'high',
    regex: new RegExp('\\b((?:AK' + 'IA|AS' + 'IA)[0-9A-Z]{16})\\b', 'g'),
    message: 'Looks like an AWS access key ID.',
  },
  {
    id: 'slack-token',
    label: 'Slack token pattern',
    severity: 'high',
    regex: new RegExp('\\b(xox[baprs]-[0-9A-Za-z-]{16,})\\b', 'g'),
    message: 'Looks like a Slack API token.',
  },
  {
    id: 'connection-uri-creds',
    label: 'Credential in connection URL',
    severity: 'high',
    regex: new RegExp('\\b(?:postgres(?:ql)?|mysql|mongodb(?:\\+srv)?|redis):\\/\\/[^\\s:@\\/]+:[^\\s@\\/]{3,}@[^\\s\\/]+', 'gi'),
    message: 'Database/service URL includes embedded credentials.',
  },
];

// A private key spans many lines, and the secret is in the lines between these two markers.
const KEY_MARKER = new RegExp('-----(BEGIN|END) (?:[A-Z ]+ )?PRIVATE ' + 'KEY(?: BLOCK)?-----', 'g');
const LINE_BREAK = /(\r?\n|(?:\\{1,4}r)?\\{1,4}n)/; // real line breaks, and "\n" written inside a string
const BASE64_RUN = /[A-Za-z0-9+/]{16,}={0,2}/g;
const BASE64_LINE = /[A-Za-z0-9+/]{40,}={0,2}/g;
const KEY_LAST_LINE = /^[\s"'`=]*(?:\d+[:|]\s*)?[A-Za-z0-9+/]{1,39}={0,2}[\s"'`,;+\\]*$/;
const KEY_FILLER = /^[^A-Za-z]*(?:[A-Za-z][A-Za-z-]*: .*)?$/; // blank lines, quotes, "Proc-Type: 4,ENCRYPTED"

const ENV_ASSIGN_RE = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS|AUTH)[A-Z0-9_]*)\s*=\s*(['"]?)([^'"#\r\n]+?)\2\s*(?:#.*)?$/;

function isPlaceholderValue(val) {
  const v = String(val || '').trim();
  if (!v) return true;
  if (/^\$\{[A-Z0-9_]+\}$/i.test(v)) return true;
  if (/^\$[A-Z0-9_]+$/i.test(v)) return true;
  if (/^<[^>]+>$/.test(v)) return true;
  if (/^(?:your[_-]|replace[_-]|changeme|example|none|null|true|false|xxx+|\.\.\.)/i.test(v)) return true;
  return false;
}

export function maskSecretPreview(raw) {
  const s = String(raw || '');
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 4)}•••${s.slice(-2)}`;
}

export function scanTextForSecrets(text, filename = '') {
  const findings = [];
  const sensitiveFile = isSensitiveFilename(filename);
  const envTemplate = isEnvTemplateFilename(filename);

  if (sensitiveFile) {
    findings.push({
      severity: /\.(?:pem|key|p12|pfx)$/i.test(filename) ? 'high' : 'medium',
      rule: 'sensitive-file',
      matchPreview: filename,
      line: 1,
      message: 'Sensitive config/key filename — excluded from default selection.',
    });
  }

  if (!text || typeof text !== 'string') return findings;

  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const lineText = lines[idx];
    if (!lineText || lineText.length > MAX_SCAN_LINE_LENGTH) continue;

    for (const rule of SECRET_RULES) {
      rule.regex.lastIndex = 0;
      let match;
      while ((match = rule.regex.exec(lineText)) !== null) {
        const value = match[1] || match[0];
        if (isPlaceholderValue(value)) continue;
        findings.push({
          severity: rule.severity,
          rule: rule.id,
          matchPreview: maskSecretPreview(value),
          line: idx + 1,
          message: rule.message,
        });
      }
    }

    // Extra assignment check for .env-like files (skip pure templates if value is a placeholder)
    if (sensitiveFile || envTemplate) {
      const m = lineText.match(ENV_ASSIGN_RE);
      if (m && !isPlaceholderValue(m[3]) && m[3].trim().length >= 8) {
        const alreadyCaught = findings.some((f) => f.line === idx + 1 && f.rule !== 'sensitive-file');
        if (!alreadyCaught) {
          findings.push({
            severity: 'high',
            rule: 'env-assignment',
            matchPreview: `${m[1]}=${maskSecretPreview(m[3].trim())}`,
            line: idx + 1,
            message: `Environment variable ${m[1]} appears to hold a literal secret value.`,
          });
        }
      }
    }
  }

  return findings;
}

/** True when unbroken base64 makes up most of the text, as it does inside a key. */
function isMostly(pattern, text) {
  const matched = (text.match(pattern) || []).join('').length;
  return matched * 2 > text.replace(/\s/g, '').length;
}

/** Length of the key text next to a marker, for keys whose other marker was cut off. */
function keyTextLength(pieces) {
  let walked = 0;
  let length = 0;
  let sawLastLine = false;
  for (const [i, piece] of pieces.entries()) {
    walked += piece.length;
    const isLineBreak = i % 2 === 1;
    if (isLineBreak || KEY_FILLER.test(piece)) continue;
    if (isMostly(BASE64_LINE, piece)) {
      length = walked;
    } else if (!sawLastLine && KEY_LAST_LINE.test(piece)) {
      sawLastLine = true;
      if (length > 0) length = walked;
    } else break;
  }
  return length;
}

function findPrivateKeys(text) {
  const markers = [...text.matchAll(KEY_MARKER)];
  const keys = [];
  let previousEnd = 0;
  for (let i = 0; i < markers.length; i += 1) {
    const { 0: marker, 1: kind, index } = markers[i];
    const next = markers[i + 1];
    let start = index;
    let end = index + marker.length;

    if (kind === 'END') {
      start -= keyTextLength(text.slice(previousEnd, index).split(LINE_BREAK).reverse());
    } else if (next?.[1] === 'END' && isMostly(BASE64_RUN, text.slice(end, next.index))) {
      end = next.index + next[0].length;
      i += 1;
    } else {
      end += keyTextLength(text.slice(end, next?.index).split(LINE_BREAK));
    }

    if (kind === 'BEGIN') keys.push({ start, end, preview: `${marker} •••` });
    else if (start < index) keys.push({ start, end, preview: `••• ${marker}` });
    previousEnd = end;
  }
  return keys;
}

/** Replaces each private key with one placeholder. `line` and `lineBreaks` refer to the original text. */
function maskPrivateKeys(text) {
  const countBreaks = (part) => part.split('\n').length - 1;
  const keys = [];
  let masked = '';
  let from = 0;
  let line = 1;
  for (const { start, end, preview } of findPrivateKeys(text)) {
    const before = text.slice(from, start);
    const lineBreaks = countBreaks(text.slice(start, end));
    line += countBreaks(before);
    keys.push({ line, lineBreaks, preview });
    masked += before + REDACTED;
    line += lineBreaks;
    from = end;
  }
  return { text: masked + text.slice(from), keys };
}

export function redactSecrets(text) {
  if (!text || typeof text !== 'string') return { text: '', count: 0 };
  const { text: withoutKeys, keys } = maskPrivateKeys(text);
  let count = keys.length;
  let result = withoutKeys;

  for (const rule of SECRET_RULES) {
    rule.regex.lastIndex = 0;
    result = result.replace(rule.regex, (full, captured) => {
      const target = captured || full;
      if (isPlaceholderValue(target)) return full;
      count++;
      if (captured && full !== captured) {
        return full.replace(captured, REDACTED);
      }
      return REDACTED;
    });
  }

  // Redact literal secret assignments on KEY=value lines while preserving KEY=
  result = result
    .split('\n')
    .map((line) => {
      const m = line.match(ENV_ASSIGN_RE);
      if (m && !isPlaceholderValue(m[3]) && m[3].trim().length >= 8) {
        if (m[3].includes(REDACTED)) return line;
        count++;
        return line.replace(m[3], REDACTED);
      }
      return line;
    })
    .join('\n');

  return { text: result, count };
}

export function redactSecretsDetailed(text, path = '') {
  if (!text || typeof text !== 'string') return { text: '', count: 0, changes: [] };
  const { text: withoutKeys, keys } = maskPrivateKeys(text);
  const origLines = withoutKeys.split('\n');
  const nextLines = [];
  const changes = [];
  let count = 0;
  let removedLines = 0; // keys shrink to one line, but reported line numbers follow the original text

  for (let idx = 0; idx < origLines.length; idx++) {
    const rawLine = origLines[idx];
    const line = idx + 1 + removedLines;
    let updated = rawLine;
    let previewBefore = rawLine;
    let lineRedactions = 0;

    while (keys[0]?.line === idx + 1 + removedLines) {
      const key = keys.shift();
      removedLines += key.lineBreaks;
      lineRedactions++;
      previewBefore = previewBefore.replace(REDACTED, key.preview);
    }

    for (const rule of SECRET_RULES) {
      rule.regex.lastIndex = 0;
      updated = updated.replace(rule.regex, (full, captured) => {
        const target = captured || full;
        if (isPlaceholderValue(target)) return full;
        lineRedactions++;
        previewBefore = previewBefore.replace(target, maskSecretPreview(target));
        return captured && full !== captured ? full.replace(captured, REDACTED) : REDACTED;
      });
    }

    const m = updated.match(ENV_ASSIGN_RE);
    if (m && !isPlaceholderValue(m[3]) && m[3].trim().length >= 8 && !m[3].includes(REDACTED)) {
      lineRedactions++;
      previewBefore = previewBefore.replace(m[3], maskSecretPreview(m[3]));
      updated = updated.replace(m[3], REDACTED);
    }

    if (lineRedactions > 0) {
      count += lineRedactions;
      changes.push({
        path,
        line,
        before: previewBefore.trim(),
        after: updated.trim(),
        count: lineRedactions,
      });
    }
    nextLines.push(updated);
  }

  return { text: nextLines.join('\n'), count, changes };
}

export function getServerPermissions(server) {
  const args = String(server?.argsText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const cmd = String(server?.command || '').trim();
  const label = `${server?.name || ''} ${cmd} ${args.join(' ')}`;
  const tags = [];

  if (/filesystem|server-fs|\bfiles?\b/i.test(label) || args.some(isBroadFilesystemArg)) {
    const broad = args.some(isBroadFilesystemArg);
    tags.push({ id: 'fs', label: broad ? 'Broad FS' : 'Filesystem', severity: broad ? 'warn' : 'info' });
  }
  if (/fetch|http|github|slack|postgres|mysql|mongo|redis|brave|puppeteer|playwright/i.test(label)) {
    tags.push({ id: 'net', label: 'Network / API', severity: 'info' });
  }
  if (/shell|bash|exec|terminal|command|cmd/i.test(label)) {
    tags.push({ id: 'exec', label: 'Shell exec', severity: 'warn' });
  }
  const literalEnv = (server?.env || []).some((pair) => {
    const k = String(pair.key || '').trim();
    const v = String(pair.value || '').trim();
    return k && v && !isPlaceholderValue(v) && (/(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|AUTH)/i.test(k) || scanTextForSecrets(`${k}=${v}`, 'mcp.json').length > 0);
  });
  if (literalEnv) {
    tags.push({ id: 'secret', label: 'Hardcoded secret', severity: 'high' });
  } else if ((server?.env || []).length > 0) {
    tags.push({ id: 'env', label: `${server.env.length} env var${server.env.length === 1 ? '' : 's'}`, severity: 'ok' });
  }
  return tags;
}

export function autofixMcpServer(server) {
  const changes = [];
  const rawArgs = String(server?.argsText || '').split(/\r?\n/);
  const label = String(server?.name || '').trim() || '(unnamed)';
  const isFsLike = rawArgs.some((a) => /server-filesystem|filesystem/i.test(a)) || /fs|file/i.test(label);

  const nextArgs = rawArgs.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (isBroadFilesystemArg(trimmed) && (isFsLike || trimmed !== '.')) {
      changes.push(`Scoped broad path "${trimmed}" → "./src"`);
      return './src';
    }
    if (scanTextForSecrets(trimmed, 'mcp.json').length > 0) {
      changes.push('Replaced embedded secret in args with ${API_KEY}');
      return '${API_KEY}';
    }
    return line;
  });

  const nextEnv = (server?.env || []).map((pair) => {
    const key = String(pair.key || '').trim();
    const val = String(pair.value || '').trim();
    if (!key || !val || isPlaceholderValue(val)) return pair;
    const isSecret = scanTextForSecrets(`${key}=${val}`, 'mcp.json').length > 0
      || (/(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|AUTH)/i.test(key) && val.length >= 12);
    if (isSecret) {
      changes.push(`Replaced literal "${key}" with \${${key}}`);
      return { ...pair, value: `\${${key}}` };
    }
    return pair;
  });

  return {
    server: { ...server, argsText: nextArgs.join('\n'), env: nextEnv },
    fixedCount: changes.length,
    changes,
  };
}

function isBroadFilesystemArg(arg) {
  const trimmed = String(arg || '').trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed) return false;
  if (trimmed === '/' || trimmed === '\\' || trimmed === '~' || trimmed === '~/') return true;
  if (trimmed === '..' || trimmed === '../' || trimmed === '..\\') return true;
  if (trimmed === '.' || trimmed === './' || trimmed === '.\\') return true;
  if (/^[a-zA-Z]:[\\/]?$/.test(trimmed)) return true;
  return false;
}

export function lintMcpServers(servers) {
  const findings = [];
  const nameCounts = new Map();

  for (const server of servers || []) {
    const cleanName = String(server.name || '').trim();
    if (cleanName) {
      nameCounts.set(cleanName, (nameCounts.get(cleanName) || 0) + 1);
    }
  }

  for (const server of servers || []) {
    const label = String(server.name || '').trim() || '(unnamed server)';
    const command = String(server.command || '').trim();

    if (!String(server.name || '').trim()) {
      findings.push({
        severity: 'medium',
        serverId: server.id,
        field: 'name',
        message: 'Server entry is missing a name.',
      });
    } else if (nameCounts.get(label) > 1) {
      findings.push({
        severity: 'high',
        serverId: server.id,
        field: 'name',
        message: `Duplicate server name "${label}" — later entries will overwrite earlier ones in JSON.`,
      });
    }

    if (!command) {
      findings.push({
        severity: 'medium',
        serverId: server.id,
        field: 'command',
        message: `"${label}" is missing a command (e.g. npx, node, uvx, python).`,
      });
    }

    // Check args for broad paths and embedded secrets
    const args = String(server.argsText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const isFsLike =
      args.some((a) => /server-filesystem|filesystem/i.test(a)) ||
      /fs|file/i.test(label);

    for (const arg of args) {
      if (isBroadFilesystemArg(arg) && (isFsLike || arg !== '.')) {
        findings.push({
          severity: 'medium',
          serverId: server.id,
          field: 'args',
          message: `"${label}" passes broad directory path "${arg}". Scope it to a subfolder like ./src or ./docs.`,
        });
      }

      const argSecrets = scanTextForSecrets(arg, 'mcp.json');
      for (const hit of argSecrets) {
        findings.push({
          severity: 'high',
          serverId: server.id,
          field: 'args',
          message: `"${label}" has a possible secret (${hit.matchPreview}) inside args. Move it to an env placeholder like \${API_KEY}.`,
        });
      }
    }

    // Check env values for hardcoded secrets
    for (const pair of server.env || []) {
      const key = String(pair.key || '').trim();
      const val = String(pair.value || '').trim();
      if (!key || !val) continue;
      if (isPlaceholderValue(val)) continue;

      const hits = scanTextForSecrets(`${key}=${val}`, 'mcp.json');
      if (hits.length > 0) {
        findings.push({
          severity: 'high',
          serverId: server.id,
          field: `env.${key}`,
          message: `"${label}" env "${key}" looks like a hardcoded secret (${hits[0].matchPreview}). Use \${${key}} instead.`,
        });
      } else if (/(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|AUTH)/i.test(key) && val.length >= 12) {
        findings.push({
          severity: 'high',
          serverId: server.id,
          field: `env.${key}`,
          message: `"${label}" env "${key}" holds a literal credential (${maskSecretPreview(val)}). Replace with \${${key}}.`,
        });
      }
    }
  }

  return findings;
}
