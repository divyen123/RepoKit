import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildAgentsMd, buildMcpJson, buildPromptBundle } from '../src/core/builders.js';
import { stripComments } from '../src/core/commentStripper.js';
import { detectProjectMeta } from '../src/core/detectProject.js';
import { buildFileTree, filterTree, getDescendantFilePaths } from '../src/core/fileTree.js';
import {
  DEFAULT_IGNORE_PATTERNS,
  isBinaryExtension,
  isSensitiveFilename,
  shouldIgnorePath,
} from '../src/core/ignoreRules.js';
import { parseExistingMcpConfig } from '../src/core/mcpParser.js';
import { exportAgentPresetsJson, mergeAgentPresets, parseAgentPresetsJson } from '../src/core/presetIO.js';
import { lintMcpServers, redactSecrets, redactSecretsDetailed, scanTextForSecrets } from '../src/core/secretLinter.js';
import { estimateTokens, formatTokenCount } from '../src/core/tokenEstimator.js';
import { AGENTS_PRESETS } from '../src/data/presets.js';

describe('ignoreRules', () => {
  it('matches path segments exactly and never substrings', () => {
    assert.equal(shouldIgnorePath('node_modules/react/index.js', DEFAULT_IGNORE_PATTERNS), true);
    assert.equal(shouldIgnorePath('packages/web/dist/app.js', DEFAULT_IGNORE_PATTERNS), true);
    assert.equal(shouldIgnorePath('package-lock.json', DEFAULT_IGNORE_PATTERNS), true);
    // Crucial regression: plain folder names must NOT ignore similarly named source files
    assert.equal(shouldIgnorePath('src/utils/buildUrl.js', DEFAULT_IGNORE_PATTERNS), false);
    assert.equal(shouldIgnorePath('src/distribution.js', DEFAULT_IGNORE_PATTERNS), false);
    // .env stays visible so secretLinter can warn about it
    assert.equal(shouldIgnorePath('.env', DEFAULT_IGNORE_PATTERNS), false);
  });

  it('supports wildcard glob patterns and binary checks', () => {
    assert.equal(shouldIgnorePath('src/app.min.js', ['*.min.js']), true);
    assert.equal(shouldIgnorePath('src/app.js', ['*.min.js']), false);
    assert.equal(isBinaryExtension('logo.PNG'), true);
    assert.equal(isBinaryExtension('app.jsx'), false);
    assert.equal(isSensitiveFilename('.env'), true);
    assert.equal(isSensitiveFilename('.env.example'), false);
    assert.equal(isSensitiveFilename('certs/server.pem'), true);
  });
});

describe('fileTree', () => {
  it('sorts folders before files alphabetically and collects descendants', () => {
    const tree = buildFileTree(['README.md', 'src/utils/a.js', 'docs/guide.md', 'src/App.jsx']);
    assert.deepEqual(
      tree.map((n) => `${n.type}:${n.name}`),
      ['folder:docs', 'folder:src', 'file:README.md'],
    );
    const srcNode = tree.find((n) => n.name === 'src');
    assert.deepEqual(getDescendantFilePaths(srcNode), ['src/utils/a.js', 'src/App.jsx']);
    const filtered = filterTree(tree, 'guide');
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].name, 'docs');
  });
});

describe('tokenEstimator', () => {
  it('estimates tokens and formats human counts', () => {
    assert.equal(estimateTokens(''), 0);
    assert.equal(estimateTokens('12345'), 2);
    assert.equal(formatTokenCount(420), '420');
    assert.equal(formatTokenCount(1250), '1.3k');
    assert.equal(formatTokenCount(32000), '32k');
  });
});

describe('commentStripper', () => {
  it('strips JS/JSX comments without corrupting URLs, strings, or regex literals', () => {
    const input = `// header comment
const url = "https://example.com//not-a-comment";
const re = /\\/\\*keep\\*\\//g;
/* block comment */
export function Box() {
  return (
    <div>
      {/* jsx comment */}
      {url}
    </div>
  );
}`;
    const out = stripComments(input, 'Box.jsx');
    assert.equal(out.includes('header comment'), false);
    assert.equal(out.includes('block comment'), false);
    assert.equal(out.includes('jsx comment'), false);
    assert.equal(out.includes('https://example.com//not-a-comment'), true);
    assert.equal(out.includes('/\\/\\*keep\\*\\//g'), true);
  });

  it('preserves Python shebang and strips # comments outside strings', () => {
    const py = `#!/usr/bin/env python3
# comment line
color = "#ff0000"  # inline comment
`;
    const out = stripComments(py, 'script.py');
    assert.equal(out.startsWith('#!/usr/bin/env python3'), true);
    assert.equal(out.includes('comment line'), false);
    assert.equal(out.includes('inline comment'), false);
    assert.equal(out.includes('"#ff0000"'), true);
  });
});

describe('detectProjectMeta', () => {
  it('detects stacks, scripts, top folders, and existing configs', () => {
    const meta = detectProjectMeta({
      'package.json': {
        content: JSON.stringify({
          dependencies: { react: '^19.0.0' },
          devDependencies: { vite: '^6.0.0', tailwindcss: '^4.0.0' },
          scripts: { dev: 'vite', test: 'vitest run' },
        }),
      },
      'src/App.jsx': { content: '' },
      'docs/readme.md': { content: '' },
      'AGENTS.md': { content: '# Existing rules' },
      '.cursor/mcp.json': { content: '{"mcpServers":{}}' },
    });
    assert.equal(meta.stacks.includes('react'), true);
    assert.equal(meta.stacks.includes('vite'), true);
    assert.equal(meta.stacks.includes('tailwindcss'), true);
    assert.deepEqual(meta.topFolders, ['./docs', './src']);
    assert.equal(meta.existingAgentsMd, '# Existing rules');
    assert.equal(meta.existingMcpPath, '.cursor/mcp.json');
    assert.equal(meta.scripts[0].cmd, 'npm run dev');
    assert.equal(meta.scripts[1].cmd, 'npm test');
  });
});

describe('secretLinter & mcpParser', () => {
  const fakeKey = ['sk-test-fake', '1234567890abcdef'].join('');

  it('detects and masks secrets without exposing full tokens', () => {
    const findings = scanTextForSecrets(`API_KEY=${fakeKey}`, '.env');
    assert.equal(findings.some((f) => f.rule === 'sensitive-file'), true);
    assert.equal(findings.some((f) => f.rule === 'openai-anthropic-key'), true);
    assert.equal(findings.every((f) => !f.matchPreview.includes(fakeKey)), true);

    const redacted = redactSecrets(`API_KEY=${fakeKey}\nSAFE=\${API_KEY}`);
    assert.equal(redacted.text.includes(fakeKey), false);
    assert.equal(redacted.text.includes('[REDACTED_SECRET]'), true);
    assert.equal(redacted.text.includes('${API_KEY}'), true);
  });

  // Not a real key. Split up so secret scanners don't flag this file.
  const keyStart = '-----BEGIN RSA PRIVATE ' + 'KEY-----';
  const keyEnd = '-----END RSA PRIVATE ' + 'KEY-----';
  const keyBody = [...['A1b2C3d4', 'E5f6G7h8', 'I9j0K1l2'].map((part) => part.repeat(8)), 'M3n4O5p6Q7r8S9t0=='];
  const keyLines = [keyStart, ...keyBody, keyEnd];

  it('masks a whole private key, including one that was cut off at either end', () => {
    const shapes = {
      'plain file': keyLines.join('\n'),
      'Windows line endings': keyLines.join('\r\n'),
      'one-line string': `{"key":"${keyLines.join('\\n')}"}`,
      'joined strings': keyLines.map((line) => `  '${line}\\n'`).join(' +\n'),
      'numbered lines': keyLines.map((line, i) => `${i + 9}: ${line}`).join('\n'),
      'no end line': keyLines.slice(0, -1).join('\n'),
      'no start line': keyLines.slice(1).join('\n'),
    };
    for (const [shape, text] of Object.entries(shapes)) {
      const source = `text before\n${text}\ntext after`;
      for (const result of [redactSecrets(source), redactSecretsDetailed(source, 'key.txt')]) {
        assert.equal(result.count, 1, shape);
        assert.match(result.text, /^text before\n[^]*\[REDACTED_SECRET\][^]*\ntext after$/, shape);
        for (const line of keyBody) assert.equal(JSON.stringify(result).includes(line.slice(0, 8)), false, shape);
      }
    }
  });

  it('keeps ordinary text and line numbers around a private key', () => {
    const prose = redactSecrets(`Look for ${keyStart} headers.\nConfiguration\nMore text`);
    assert.equal(prose.text, 'Look for [REDACTED_SECRET] headers.\nConfiguration\nMore text');
    const code = redactSecrets(`const START = '${keyStart}';\nconst END = '${keyEnd}';\nrun();`);
    assert.equal(code.text, `const START = '[REDACTED_SECRET]';\nconst END = '${keyEnd}';\nrun();`);

    const { text, changes } = redactSecretsDetailed(['first', ...keyLines, 'middle', `API_KEY=${fakeKey}`].join('\n'), 'a.txt');
    assert.equal(text, 'first\n[REDACTED_SECRET]\nmiddle\nAPI_KEY=[REDACTED_SECRET]');
    assert.deepEqual(changes.map((change) => change.line), [2, 2 + keyLines.length + 1]);
  });

  it('lints MCP env, args, duplicates, and broad Windows/POSIX paths', () => {
    const warnings = lintMcpServers([
      { id: '1', name: 'fs', command: 'npx', argsText: '-y\n@modelcontextprotocol/server-filesystem\nC:\\', env: [] },
      { id: '2', name: 'fs', command: '', argsText: `--token=${fakeKey}`, env: [{ key: 'API_KEY', value: '${API_KEY}' }] },
    ]);
    assert.equal(warnings.some((w) => w.message.includes('Duplicate')), true);
    assert.equal(warnings.some((w) => w.message.includes('missing a command')), true);
    assert.equal(warnings.some((w) => w.message.includes('C:\\')), true);
    assert.equal(warnings.some((w) => w.field === 'args' && w.severity === 'high'), true);
    assert.equal(warnings.some((w) => w.field === 'env.API_KEY'), false);
  });

  it('parses existing mcpServers and servers configs safely', () => {
    const parsed = parseExistingMcpConfig(
      JSON.stringify({ servers: { docs: { command: 'npx', args: ['-y', 'pkg'], env: { FOO: '${FOO}' } } } }),
    );
    assert.equal(parsed.error, null);
    assert.equal(parsed.schemaFormat, 'servers');
    assert.equal(parsed.servers.length, 1);
    assert.equal(parsed.servers[0].argsText, '-y\npkg');

    const bad = parseExistingMcpConfig('{broken');
    assert.equal(typeof bad.error, 'string');
  });
});

describe('builders', () => {
  const fakeKey = ['sk-test-fake', '1234567890abcdef'].join('');

  it('builds XML & Markdown bundles, strips comments before redacting, and warns on </file>', () => {
    const files = {
      'src/a.js': { content: `// comment\nconst k = "${fakeKey}";` },
      'src/xml.txt': { content: 'contains </file> marker' },
    };
    const xml = buildPromptBundle({
      files,
      checkedPaths: ['src/a.js', 'src/xml.txt'],
      packer: { format: 'xml', stripComments: true, prependAgentsMd: true, maskSecretsInOutput: true },
      agentsMdText: '# AGENTS.md\n- Rule 1',
    });
    assert.equal(xml.text.includes('<project_instructions>'), true);
    assert.equal(xml.text.includes('// comment'), false);
    assert.equal(xml.text.includes(fakeKey), false);
    assert.equal(xml.text.includes('[REDACTED_SECRET]'), true);
    assert.equal(xml.warnings.length, 1);

    const md = buildPromptBundle({
      files: { 'docs/a.md': { content: '```js\nconst x = 1;\n```' } },
      checkedPaths: ['docs/a.md'],
      packer: { format: 'markdown', stripComments: false, prependAgentsMd: false, maskSecretsInOutput: false },
      agentsMdText: '',
    });
    // Outer fence must exceed inner triple-backtick run
    assert.equal(md.text.includes('````md'), true);
  });

  it('builds AGENTS.md and mcp.json cleanly', () => {
    const md = buildAgentsMd(
      {
        selectedStacks: ['react', 'vite'],
        selectedScriptNames: ['dev'],
        selectedRules: ['pure-helpers'],
        selectedGuardrails: ['no-env-edit'],
        customCommands: '',
        customNotes: 'Ship clean code.',
      },
      { scripts: [{ name: 'dev', cmd: 'npm run dev' }] },
      AGENTS_PRESETS,
    );
    assert.equal(md.includes('## Tech Stack'), true);
    assert.equal(md.includes('- dev: `npm run dev`'), true);
    assert.equal(md.includes('Ship clean code.'), true);

    const mcp = JSON.parse(
      buildMcpJson({
        schemaFormat: 'servers',
        servers: [{ id: '1', name: 'docs', command: 'npx', argsText: '-y\nfoo', env: [{ key: 'K', value: '${K}' }] }],
      }),
    );
    assert.deepEqual(mcp.servers.docs, { command: 'npx', args: ['-y', 'foo'], env: { K: '${K}' } });
  });

  it('runs custom tokenCounter on the final transformed bundle text', () => {
    const fakeKey = ['sk-test-fake', '1234567890abcdef'].join('');
    let receivedText = null;
    const res = buildPromptBundle({
      files: { 'src/app.js': { content: `// strip me\nconst token = "${fakeKey}";` } },
      checkedPaths: ['src/app.js'],
      packer: {
        format: 'xml',
        stripComments: true,
        prependAgentsMd: true,
        maskSecretsInOutput: true,
      },
      agentsMdText: '# AGENTS.md\n- Keep pure',
      tokenCounter: (text) => {
        receivedText = text;
        return text.length;
      },
    });
    assert.equal(receivedText, res.text);
    assert.equal(res.totalTokens, res.text.length);
    assert.equal(receivedText.includes('strip me'), false);
    assert.equal(receivedText.includes(fakeKey), false);
    assert.equal(receivedText.includes('[REDACTED_SECRET]'), true);
    assert.equal(receivedText.includes('<project_instructions>'), true);
  });
});

describe('presetIO', () => {
  it('exports, parses, sanitizes, and merges AGENTS.md rule presets safely', () => {
    const exported = exportAgentPresetsJson([
      {
        name: 'React SPA',
        selectedStacks: ['react', 'vite', 'react'],
        selectedRules: ['pure-helpers'],
        selectedGuardrails: ['no-env-edit'],
        customCommands: 'npm run dev',
        customNotes: 'Keep modules small.',
        secretEnvLeak: 'should-be-dropped',
      },
    ]);
    const parsed = parseAgentPresetsJson(exported);
    assert.equal(parsed.error, null);
    assert.equal(parsed.presets.length, 1);
    assert.deepEqual(parsed.presets[0].selectedStacks, ['react', 'vite']);
    assert.equal(Object.hasOwn(parsed.presets[0], 'secretEnvLeak'), false);

    const merged = mergeAgentPresets(parsed.presets, [
      { name: 'react spa', selectedStacks: ['react', 'typescript'] },
      { name: 'Python API', selectedStacks: ['python', 'fastapi'] },
    ]);
    assert.equal(merged.length, 2);
    assert.deepEqual(merged.find((p) => p.name === 'react spa').selectedStacks, ['react', 'typescript']);

    const bad = parseAgentPresetsJson('{invalid');
    assert.equal(typeof bad.error, 'string');
  });
});
