import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildMcpToml, buildPromptBundle } from '../src/core/builders.js';
import { diffLines } from '../src/core/diff.js';
import { buildFixPackage, diffAudits } from '../src/core/readiness/audit.js';
import { buildGraph, buildMermaidDiagram, computeBlastRadius, findCycleSets } from '../src/core/repository/graph.js';
import { autofixMcpServer, getServerPermissions, redactSecretsDetailed } from '../src/core/secretLinter.js';
import { extractSkeleton, isSkeletonSupported } from '../src/core/skeleton.js';
import { buildSmartBundle } from '../src/core/smartContext/contextPlan.js';
import { MCP_TEMPLATES } from '../src/data/presets.js';

describe('skeleton extraction and prompt ordering', () => {
  it('collapses JS/TS function and method bodies while preserving signatures and exports', () => {
    const src = [
      "import { helper } from './helper.js';",
      'export function greet(name) {',
      '  const msg = `Hello ${name}`;',
      '  const extra = helper(msg);',
      '  return extra;',
      '}',
      'export class Service {',
      '  run(input) {',
      '    const step1 = input.trim();',
      '    const step2 = step1.toUpperCase();',
      '    return step2;',
      '  }',
      '}',
    ].join('\n');

    assert.equal(isSkeletonSupported('src/a.ts'), true);
    assert.equal(isSkeletonSupported('README.md'), false);

    const res = extractSkeleton(src, 'src/a.js');
    assert.equal(res.changed, true);
    assert.ok(res.omittedLines >= 6);
    assert.match(res.text, /import \{ helper \}/);
    assert.match(res.text, /export function greet\(name\)/);
    assert.match(res.text, /export class Service/);
    assert.match(res.text, /run\(input\)/);
    assert.doesNotMatch(res.text, /step1\.toUpperCase/);
    assert.match(res.text, /omitted/);
  });

  it('orders static docs/configs before source files in cache-friendly mode and reports redaction diff', () => {
    const fakeKey = 'sk-' + 'proj-' + 'ABCDEFGHIJKLMNOPQRSTUV1234';
    const files = {
      'src/app.js': {
        content: `export function app() {\n  const a = 1;\n  const b = 2;\n  return a + b;\n}\nconst k = "${fakeKey}";\n`,
      },
      'README.md': { content: '# Demo\nHello' },
    };
    const bundle = buildPromptBundle({
      files,
      checkedPaths: ['src/app.js', 'README.md'],
      packer: {
        format: 'xml',
        skeletonMode: true,
        cacheFriendlyOrder: true,
        maskSecretsInOutput: true,
      },
      agentsMdText: '',
    });

    assert.ok(bundle.text.indexOf('README.md') < bundle.text.indexOf('src/app.js'));
    assert.ok(bundle.omittedLines > 0);
    assert.equal(bundle.redactedCount, 1);
    assert.equal(bundle.redactionPreview.length, 1);
    assert.doesNotMatch(bundle.redactionPreview[0].before, new RegExp(fakeKey));
    assert.match(bundle.redactionPreview[0].after, /\[REDACTED_SECRET\]/);
  });

  it('supports skeleton mode and per-file overrides in Smart Context bundles', () => {
    const code = 'export function work(x) {\n  const a = x + 1;\n  const b = a * 2;\n  return b;\n}\n';
    const files = { 'src/work.js': { path: 'src/work.js', content: code } };
    const analysis = { files: [{ path: 'src/work.js', language: 'JavaScript', classification: 'Utility', symbols: [], exports: ['work'], outgoing: [] }] };
    const bundle = buildSmartBundle({
      files,
      analysis,
      paths: ['src/work.js'],
      mode: 'full',
      perFileMode: { 'src/work.js': 'skeleton' },
    });
    assert.doesNotMatch(bundle.text, /const a = x \+ 1/);
    assert.match(bundle.text, /export function work\(x\)/);
  });
});

describe('repository graph heatmap, cycles, and mermaid export', () => {
  it('computes downstream blast radius, maps cycles, and generates safe Mermaid markup', () => {
    const analysis = {
      files: [
        { path: 'src/core.js', classification: 'Utility' },
        { path: 'src/mid.js', classification: 'Service' },
        { path: 'src/app.jsx', classification: 'Frontend' },
      ],
      edges: [
        { from: 'src/mid.js', to: 'src/core.js' },
        { from: 'src/app.jsx', to: 'src/mid.js' },
        { from: 'src/core.js', to: 'src/mid.js' },
      ],
      dependencies: [],
      external: [],
      cycles: [['src/core.js', 'src/mid.js']],
    };
    const graph = buildGraph(analysis, 'files', [], 80, '');
    const blast = computeBlastRadius(analysis, graph);
    assert.equal(blast.counts.get('file:src/core.js'), 2);
    assert.equal(blast.max, 2);

    const cycles = findCycleSets(analysis, graph);
    assert.equal(cycles.length, 1);
    assert.equal(cycles[0].nodeIds.has('file:src/core.js'), true);

    const mermaid = buildMermaidDiagram(graph, 'files');
    assert.match(mermaid, /^flowchart LR/m);
    assert.match(mermaid, /core\.js/);
    assert.match(mermaid, /-->/);
  });
});

describe('line diff', () => {
  it('computes added, removed, and unchanged lines accurately', () => {
    const d = diffLines('a\nb\nc', 'a\nB\nc\nd');
    assert.equal(d.added, 2);
    assert.equal(d.removed, 1);
    assert.equal(d.truncated, false);
  });
});

describe('MCP least-privilege autofix, permissions, and TOML export', () => {
  it('autofixes broad paths and hardcoded secret env values without leaving raw secrets', () => {
    const fakeToken = 'ghp_' + '1234567890abcdefghijklmnop';
    const server = {
      id: 's1',
      name: 'filesystem-gh',
      command: 'npx',
      argsText: '-y\n@modelcontextprotocol/server-filesystem\n/',
      env: [{ key: 'GITHUB_TOKEN', value: fakeToken }],
    };

    const perms = getServerPermissions(server);
    assert.ok(perms.some((p) => p.id === 'fs' && p.severity === 'warn'));
    assert.ok(perms.some((p) => p.id === 'secret' && p.severity === 'high'));

    const fixed = autofixMcpServer(server);
    assert.equal(fixed.fixedCount, 2);
    assert.match(fixed.server.argsText, /\.\/src/);
    assert.equal(fixed.server.env[0].value, '${GITHUB_TOKEN}');

    const toml = buildMcpToml({ servers: [fixed.server] });
    assert.match(toml, /\[mcp_servers\.filesystem-gh\]/);
    assert.match(toml, /GITHUB_TOKEN = "\$\{GITHUB_TOKEN\}"/);
  });

  it('marks only servers that work with local folders as filesystem servers', () => {
    const usesFolders = (server) => getServerPermissions(server).some((p) => p.id === 'fs');
    assert.deepEqual(MCP_TEMPLATES.filter((t) => usesFolders(t.server)).map((t) => t.id), ['filesystem']);

    const github = MCP_TEMPLATES.find((t) => t.id === 'github').server;
    assert.equal(usesFolders({ ...github, argsText: `${github.argsText}\n./src` }), false);
    assert.equal(usesFolders({ name: 'notes', command: 'npx', argsText: '-y\n@modelcontextprotocol/server-filesystem', env: [] }), true);
  });

  it('returns partially masked redaction preview lines', () => {
    const fakeAws = 'AK' + 'IA' + 'IOSFODNN7EXAMPLE';
    const res = redactSecretsDetailed(`AWS_KEY="${fakeAws}"\nOK=1`, '.env');
    assert.equal(res.count, 1);
    assert.doesNotMatch(res.changes[0].before, new RegExp(fakeAws));
    assert.match(res.changes[0].after, /\[REDACTED_SECRET\]/);
  });
});

describe('readiness audit delta and fix package', () => {
  it('computes score delta and redacts secrets in packaged fix prompts', () => {
    const prev = { score: 50, coverage: 70, rules: [{ id: 'R1', title: 'Readme', status: 'fail' }, { id: 'R2', title: 'Tests', status: 'pass' }] };
    const next = { score: 65, coverage: 75, rules: [{ id: 'R1', title: 'Readme', status: 'pass' }, { id: 'R2', title: 'Tests', status: 'warning' }] };
    const delta = diffAudits(prev, next);
    assert.equal(delta.scoreDelta, 15);
    assert.equal(delta.resolved.length, 1);
    assert.equal(delta.regressed.length, 1);

    const fakeKey = 'sk-' + 'proj-' + 'ZYXWVUTSRQPONMLKJIHG9876';
    const pkg = buildFixPackage({
      rule: { id: 'R1', title: 'Readme', status: 'fail', confidence: 'high', remediation: 'Add README', evidence: 'Missing', paths: ['cfg.js'] },
      audit: { repository: 'demo' },
      files: { 'cfg.js': { content: `const key = "${fakeKey}";` } },
      agentsMdText: '# AGENTS.md\n- Keep clean',
    });
    assert.doesNotMatch(pkg, new RegExp(fakeKey));
    assert.match(pkg, /\[REDACTED_SECRET\]/);
    assert.match(pkg, /# Readiness Fix Package: Readme/);
  });

  it('masks a private key that crosses the file length limit', () => {
    const body = 'A1b2C3d4'.repeat(8);
    const key = ['-----BEGIN PRIVATE ' + 'KEY-----', body, body, body, '-----END PRIVATE ' + 'KEY-----'].join('\n');
    const content = `${'x'.repeat(5940)}\n${key}\n`; // the 6,000 character limit falls inside the key's first line
    const pkg = buildFixPackage({ rule: { id: 'R1', title: 'Readme', paths: ['notes.md'] }, files: { 'notes.md': { content } } });
    assert.match(pkg, /\[REDACTED_SECRET\]/);
    assert.doesNotMatch(pkg, /A1b2C3d4/);
  });
});
