import { stripComments } from './commentStripper.js';
import { getExtension } from './ignoreRules.js';
import { redactSecretsDetailed } from './secretLinter.js';
import { extractSkeleton } from './skeleton.js';
import { estimateTokens } from './tokenEstimator.js';

const EXT_TO_LANG = {
  '.js': 'js',
  '.mjs': 'js',
  '.cjs': 'js',
  '.jsx': 'jsx',
  '.ts': 'ts',
  '.mts': 'ts',
  '.cts': 'ts',
  '.tsx': 'tsx',
  '.css': 'css',
  '.scss': 'scss',
  '.html': 'html',
  '.htm': 'html',
  '.xml': 'xml',
  '.svg': 'xml',
  '.json': 'json',
  '.md': 'md',
  '.mdx': 'md',
  '.py': 'python',
  '.sh': 'bash',
  '.bash': 'bash',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.toml': 'toml',
  '.rs': 'rust',
  '.go': 'go',
  '.sql': 'sql',
  '.java': 'java',
  '.cs': 'csharp',
  '.env': 'dotenv',
};

function computeSafeFence(content) {
  let maxRun = 2;
  const matches = String(content || '').match(/`+/g) || [];
  for (const m of matches) {
    if (m.length > maxRun) maxRun = m.length;
  }
  return '`'.repeat(maxRun + 1);
}

function escapeXmlAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isStaticContextPath(path) {
  const lower = String(path || '').toLowerCase();
  if (/^(?:readme|agents|claude|contributing|architecture|changelog|package\.json|tsconfig|jsconfig|vite\.config|eslint|oxlint|tailwind)/.test(lower.split('/').at(-1))) {
    return true;
  }
  return /\.(?:md|json|ya?ml|toml)$/i.test(lower);
}

export function buildPromptBundle({
  files,
  checkedPaths,
  packer,
  agentsMdText,
  tokenCounter = estimateTokens,
}) {
  const format = packer?.format === 'markdown' ? 'markdown' : 'xml';
  const skeletonSet = new Set(packer?.skeletonPaths || []);
  const globalSkeleton = Boolean(packer?.skeletonMode);
  const cacheFriendly = Boolean(packer?.cacheFriendlyOrder);

  const sortedPaths = Array.from(new Set(checkedPaths || []))
    .filter((p) => files && files[p])
    .sort((a, b) => {
      if (cacheFriendly) {
        const aSkel = globalSkeleton || skeletonSet.has(a);
        const bSkel = globalSkeleton || skeletonSet.has(b);
        const aRank = isStaticContextPath(a) ? 0 : aSkel ? 1 : 2;
        const bRank = isStaticContextPath(b) ? 0 : bSkel ? 1 : 2;
        if (aRank !== bRank) return aRank - bRank;
      }
      return a.localeCompare(b);
    });

  const warnings = [];
  const redactionPreview = [];
  let redactedCount = 0;
  let omittedLines = 0;
  const blocks = [];

  const trimmedAgents = packer?.prependAgentsMd ? String(agentsMdText || '').trim() : '';

  if (trimmedAgents) {
    if (format === 'xml') {
      blocks.push(`<project_instructions>\n${trimmedAgents}\n</project_instructions>`);
    } else {
      blocks.push(`## Project Instructions (AGENTS.md)\n\n${trimmedAgents}`);
    }
  }

  for (const path of sortedPaths) {
    const file = files[path];
    let body = file.content ?? '';

    // Apply comment stripping first (never mutates stored file content)
    if (packer?.stripComments) {
      body = stripComments(body, path);
    }

    // Apply skeleton outline compression if enabled globally or per file
    if (globalSkeleton || skeletonSet.has(path)) {
      const skel = extractSkeleton(body, path);
      body = skel.text;
      omittedLines += skel.omittedLines;
    }

    // Apply secret redaction last so neither code nor comments leak
    if (packer?.maskSecretsInOutput) {
      const redacted = redactSecretsDetailed(body, path);
      body = redacted.text;
      redactedCount += redacted.count;
      if (redactionPreview.length < 100 && redacted.changes.length) {
        redactionPreview.push(...redacted.changes.slice(0, 100 - redactionPreview.length));
      }
    }

    if (format === 'xml') {
      if (/<\/file\s*>/i.test(body)) {
        warnings.push(
          `"${path}" contains a literal </file> tag. Switch to Markdown format to avoid breaking XML delimiters.`,
        );
      }
      blocks.push(`<file path="${escapeXmlAttr(path)}">\n${body}\n</file>`);
    } else {
      const lang = EXT_TO_LANG[getExtension(path)] || '';
      const fence = computeSafeFence(body);
      blocks.push(`### File: \`${path}\`\n\n${fence}${lang}\n${body}\n${fence}`);
    }
  }

  let text = '';
  if (blocks.length > 0) {
    text =
      format === 'xml'
        ? `<codebase_context>\n${blocks.join('\n\n')}\n</codebase_context>`
        : blocks.join('\n\n---\n\n');
  }

  return {
    text,
    warnings,
    includedCount: sortedPaths.length,
    totalChars: text.length,
    totalTokens: tokenCounter(text),
    redactedCount,
    omittedLines,
    redactionPreview,
  };
}

export function buildAgentsMd(agentsConfig, detectedMeta, presets) {
  const stackLabels = new Map((presets?.stacks || []).map((s) => [s.id, s.label]));
  const ruleText = new Map((presets?.rules || []).map((r) => [r.id, r.text]));
  const guardrailText = new Map((presets?.guardrails || []).map((g) => [g.id, g.text]));

  const lines = ['# AGENTS.md', ''];

  // Tech stack
  const selectedStacks = (agentsConfig?.selectedStacks || [])
    .map((id) => stackLabels.get(id) || id)
    .filter(Boolean);
  if (selectedStacks.length > 0) {
    lines.push('## Tech Stack');
    for (const item of selectedStacks) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  // Common commands
  const scriptMap = new Map((detectedMeta?.scripts || []).map((s) => [s.name, s]));
  const cmdLines = [];
  for (const name of agentsConfig?.selectedScriptNames || []) {
    const script = scriptMap.get(name);
    if (script) {
      cmdLines.push(`- ${name}: \`${script.cmd}\``);
    }
  }
  const customCommands = String(agentsConfig?.customCommands || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const cmd of customCommands) {
    cmdLines.push(cmd.startsWith('-') ? cmd : `- ${cmd}`);
  }
  if (cmdLines.length > 0) {
    lines.push('## Common Commands', ...cmdLines, '');
  }

  // Coding conventions
  const rules = (agentsConfig?.selectedRules || []).map((id) => ruleText.get(id) || id).filter(Boolean);
  if (rules.length > 0) {
    lines.push('## Coding Conventions');
    for (const r of rules) {
      lines.push(`- ${r}`);
    }
    lines.push('');
  }

  // Guardrails
  const guardrails = (agentsConfig?.selectedGuardrails || [])
    .map((id) => guardrailText.get(id) || id)
    .filter(Boolean);
  if (guardrails.length > 0) {
    lines.push('## Guardrails');
    for (const g of guardrails) {
      lines.push(`- ${g}`);
    }
    lines.push('');
  }

  // Additional notes
  const notes = String(agentsConfig?.customNotes || '').trim();
  if (notes) {
    lines.push('## Additional Notes', notes, '');
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function buildMcpJson(mcpConfig) {
  const schemaFormat = mcpConfig?.schemaFormat === 'servers' ? 'servers' : 'mcpServers';
  const entries = {};

  for (const server of mcpConfig?.servers || []) {
    const name = String(server.name || '').trim();
    if (!name) continue;

    const args = String(server.argsText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const env = {};
    for (const pair of server.env || []) {
      const k = String(pair.key || '').trim();
      if (k) {
        env[k] = String(pair.value ?? '');
      }
    }

    const obj = {
      command: String(server.command || '').trim(),
    };
    if (args.length > 0) {
      obj.args = args;
    }
    if (Object.keys(env).length > 0) {
      obj.env = env;
    }
    entries[name] = obj;
  }

  return JSON.stringify({ [schemaFormat]: entries }, null, 2);
}

function escapeTomlString(value) {
  return `"${String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}"`;
}

export function buildMcpToml(mcpConfig) {
  const blocks = [];
  for (const server of mcpConfig?.servers || []) {
    const rawName = String(server.name || '').trim();
    if (!rawName) continue;
    const key = /^[A-Za-z0-9_-]+$/.test(rawName) ? rawName : escapeTomlString(rawName);
    const args = String(server.argsText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const lines = [
      `[mcp_servers.${key}]`,
      `command = ${escapeTomlString(String(server.command || '').trim())}`,
    ];
    if (args.length > 0) {
      lines.push(`args = [${args.map(escapeTomlString).join(', ')}]`);
    }
    const envPairs = (server.env || []).filter((p) => String(p.key || '').trim());
    if (envPairs.length > 0) {
      lines.push('', `[mcp_servers.${key}.env]`);
      for (const pair of envPairs) {
        const envKey = String(pair.key).trim();
        const safeKey = /^[A-Za-z0-9_-]+$/.test(envKey) ? envKey : escapeTomlString(envKey);
        lines.push(`${safeKey} = ${escapeTomlString(pair.value ?? '')}`);
      }
    }
    blocks.push(lines.join('\n'));
  }
  return blocks.length ? blocks.join('\n\n') : '# Add an MCP server to generate TOML config';
}
