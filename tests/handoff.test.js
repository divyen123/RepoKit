import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  AGENTS,
  applyGeneratedDraft,
  applyRepositoryFields,
  createDraftState,
  editSection,
  emptyHandoff,
  getSectionView,
  hasDraftUserChanges,
  makeEvidence,
  makeRestriction,
  makeTask,
  mergeHandoff,
  moveTask,
  normalizeAgent,
  refreshSection,
  resetSection,
  setTaskStatus,
  toggleSectionIncluded,
  validateHandoff,
  verificationLabel,
} from '../src/core/handoff/model.js';
import { generateHandoffDraft } from '../src/core/handoff/draftGenerator.js';
import { parseInlineTokens, parseMarkdownBlocks } from '../src/core/handoff/markdown.js';
import { parseAgentReport, parseHandoffJson } from '../src/core/handoff/importReport.js';
import { buildConsolidatedHandoffMd, continuationPrompt, exportModel, handoffArtifacts } from '../src/core/handoff/export.js';
import { createHandoffZip } from '../src/core/handoff/zip.js';
import { analyzeRepository } from '../src/core/repository/repositoryAnalyzer.js';
import { SAMPLE_REPO_FILES, SAMPLE_REPO_NAME } from '../src/data/sampleRepo.js';

function makeFilesRecord(map) {
  const out = {};
  for (const [path, content] of Object.entries(map)) {
    out[path] = { path, content, size: content.length, tokenCount: Math.ceil(content.length / 4) };
  }
  return out;
}

test('validates versions and defaults missing fields', () => {
  assert.ok(validateHandoff(null).error);
  assert.ok(validateHandoff({ version: 99 }).error);
  assert.ok(validateHandoff({ version: 1, tasks: 'bad' }).error);
  const { model } = validateHandoff({ version: 1 });
  assert.equal(model.project.name, '');
  assert.equal(model.destinationAgent, 'Generic AI');
  assert.deepEqual(model.tasks, []);
  assert.ok(parseHandoffJson('{').error);
});

test('normalizes legacy Generic assistant agent alias cleanly', () => {
  assert.equal(normalizeAgent('Generic assistant'), 'Generic AI');
  assert.equal(normalizeAgent('Codex'), 'Codex');
  const { model } = validateHandoff({ version: 1, sourceAgent: 'Generic assistant', destinationAgent: 'Generic assistant' });
  assert.equal(model.sourceAgent, 'Generic AI');
  assert.equal(model.destinationAgent, 'Generic AI');
});

test('extracts recognizable report headings and keeps claims unverified', () => {
  const { model } = parseAgentReport('# Completed tasks\n- Added src/App.jsx\n# Tests\n- Tests passed\n# Architecture decisions\n- Use local state');
  assert.equal(model.tasks[0].status, 'Completed');
  assert.equal(model.tasks[0].source, 'agent-claim');
  assert.equal(model.evidence[0].status, 'Passed');
  assert.equal(model.evidence[0].confirmed, false);
  assert.equal(model.decisions[0].title, 'Use local state');
  assert.match(model.next.files, /src\/App.jsx/);
  assert.match(verificationLabel(model.evidence[0]), /Imported claim/);
  assert.ok(parseAgentReport('x'.repeat(1_000_001)).error);
});

test('reads plain-text headings and verification summaries', () => {
  const { model } = parseAgentReport('Pending tasks:\n1. Update docs\nTests: not passed\nBuild: passed');
  assert.equal(model.tasks[0].status, 'Pending');
  assert.equal(model.evidence[0].status, 'Unknown');
  assert.equal(model.evidence[1].kind, 'Build');
  assert.equal(model.evidence[1].status, 'Passed');
  assert.equal(model.evidence[1].confirmed, false);
});

test('task changes and reordering retain dependencies', () => {
  const tasks = [makeTask('a'), { ...makeTask('b'), dependencies: 'a' }];
  assert.equal(setTaskStatus(tasks, 'a', 'Completed')[0].status, 'Completed');
  assert.equal(setTaskStatus(tasks, 'a', 'invalid'), tasks);
  assert.deepEqual(moveTask(tasks, 'b', -1).map((t) => t.id), ['b', 'a']);
  assert.equal(moveTask(tasks, 'a', -1), tasks);
});

test('import preserves reported origin without promoting approvals or evidence', () => {
  const original = emptyHandoff();
  original.tasks = [makeTask('a'), { ...makeTask('b'), dependencies: 'a' }];
  original.restrictions = [{ ...makeRestriction('r'), text: 'Review changes', approved: true }];
  original.evidence = [{ ...makeEvidence('e'), source: 'recorded', confirmed: true, status: 'Passed' }];
  original.instructions = 'Project conventions';
  original.instructionsApproved = true;
  original.provenance['project.stack'] = 'detected';
  original.draftSections = { overview: 'Imported overview' };
  const { model } = parseHandoffJson(JSON.stringify(original));
  assert.equal(model.tasks[1].dependencies, model.tasks[0].id);
  assert.equal(model.restrictions[0].approved, false);
  assert.equal(model.evidence[0].source, 'agent-claim');
  assert.equal(model.evidence[0].reportedSource, 'recorded');
  assert.equal(model.evidence[0].confirmed, false);
  assert.equal(model.instructionsApproved, false);
  assert.equal(model.provenance['project.stack'], 'agent-claim');
  assert.equal(model.reportedProvenance['project.stack'], 'detected');
  assert.equal(model.draftSections.overview, 'Imported overview');
  assert.match(verificationLabel(original.evidence[0]), /User-recorded/);
});

test('merges extracted items with fresh IDs and retains existing user fields', () => {
  const base = emptyHandoff(), incoming = emptyHandoff();
  base.project.name = 'Existing';
  incoming.project.name = 'Imported';
  incoming.tasks = [makeTask('a'), { ...makeTask('b'), dependencies: 'a' }];
  incoming.next.objective = 'Review';
  let i = 0;
  const merged = mergeHandoff(base, incoming, () => String(++i));
  assert.equal(merged.project.name, 'Existing');
  assert.equal(merged.tasks[1].dependencies, merged.tasks[0].id);
  assert.equal(merged.provenance['next.objective'], 'agent-claim');
});

test('repository population only supplies detected fields', () => {
  const model = applyRepositoryFields(emptyHandoff(), {
    languages: [{ language: 'JavaScript', sourceLines: 5 }],
    frameworks: ['React'],
    fingerprint: 'abc',
    files: [{ path: 'src/main.js', entry: true }],
    metrics: { folders: 1, internal: 0 },
  }, 'demo');
  assert.equal(model.project.fingerprint, 'abc');
  assert.equal(model.provenance['project.stack'], 'detected');
  assert.equal(model.project.phase, '');
  assert.deepEqual(model.tasks, []);
});

test('profiles create portable continuation prompts and respect included sections', () => {
  const model = emptyHandoff();
  model.next.objective = 'Build the feature';
  model.project.name = 'Example';
  for (const agent of AGENTS) {
    model.destinationAgent = agent;
    assert.match(continuationPrompt(model), /Verify imported claims/);
    assert.ok(continuationPrompt(model).includes(agent));
  }
  model.included = ['next'];
  const exported = exportModel(model);
  assert.equal(exported.project.name, '');
  assert.equal(exported.next.objective, 'Build the feature');
  assert.equal(handoffArtifacts(model).files['PROJECT_CONTEXT.md'], undefined);
});

test('creates a manifest and downloadable ZIP from selected artifacts', async () => {
  const model = emptyHandoff();
  model.artifacts = [{ id: 'c', name: 'Context', kind: 'context', format: 'xml', text: '<context />', source: 'detected' }];
  model.instructions = 'Instructions';
  const { files, manifest } = handoffArtifacts(model, '2026-01-01T00:00:00.000Z');
  assert.equal(files['AGENTS.md'], undefined);
  assert.ok(files['context-bundle-1.xml']);
  assert.ok(manifest.artifacts.includes('handoff.json'));
  assert.match(manifest.privacyStatus, /Not scanned/);
  const blob = await createHandoffZip(files);
  const archive = await JSZip.loadAsync(await blob.arrayBuffer());
  const json = await archive.file('repokit-handoff/handoff.json').async('string');
  assert.equal(parseHandoffJson(json).model.version, 1);
  assert.ok(archive.file('repokit-handoff/HANDOFF.md'));
});

test('automatically generates draft from rich repository metadata and docs without fabricating verification', () => {
  const files = makeFilesRecord({
    'package.json': JSON.stringify({
      name: 'acme-api',
      version: '1.2.0',
      description: 'REST service for widget inventory',
      type: 'module',
      engines: { node: '>=20' },
      scripts: { build: 'tsc', lint: 'oxlint', test: 'vitest run' },
      dependencies: { express: '^5.0.0', '@prisma/client': '^6.0.0', zod: '^3.0.0' },
      devDependencies: { typescript: '^5.0.0', vitest: '^3.0.0', oxlint: '^1.0.0' },
    }),
    'README.md': '# Acme API\n\nManages widget inventory and warehouse stock levels.\n\n## Features\n- Inventory lookup\n- Warehouse transfers\n',
    'CHANGELOG.md': '# Changelog\n\n## 1.2.0\n- Added warehouse transfer endpoint\n',
    'docs/adr/001-prisma.md': '# Use Prisma ORM\n\n## Decision\nUse Prisma for typed database access.\n',
    'AGENTS.md': '# Rules\n- Keep handlers small.\n',
    'KNOWN_ISSUES.md': '- Bulk imports time out above 10k rows.\n',
    'TODO.md': '- Add pagination to list endpoint.\n',
    'src/server.ts': 'import express from "express";\nimport { listWidgets } from "./routes/widgets";\nconst app = express();\napp.get("/widgets", listWidgets);\n',
    'src/routes/widgets.ts': 'export function listWidgets() { /* TODO: paginate */ return []; }\n',
    'tests/widgets.test.ts': 'import { listWidgets } from "../src/routes/widgets";\nlistWidgets();\n',
    'prisma/schema.prisma': 'model Widget {\n  id Int @id\n}\n',
    'IMPLEMENTATION_REPORT.md': '# Implementation Report\n\n## Delivered\n- Added initial widget routes.\n',
  });
  const analysis = analyzeRepository({ name: 'acme-api', files });
  const generated = generateHandoffDraft({ repoName: 'acme-api', files, analysis });

  assert.equal(generated.sections.overview.status, 'auto');
  assert.match(generated.sections.overview.content, /acme-api/);
  assert.match(generated.sections.overview.content, /Inventory lookup/);
  assert.match(generated.sections.stack.content, /Express/);
  assert.match(generated.sections.stack.content, /Prisma/);
  assert.match(generated.sections.stack.content, /Vitest/);
  assert.match(generated.sections.stack.content, /Oxlint/);
  assert.match(generated.sections.stack.content, /zod/);
  assert.match(generated.sections.architecture.content, /src\/server\.ts/);
  assert.match(generated.sections.architecture.content, /Routes detected: 1/);
  assert.match(generated.sections.architecture.content, /Models detected: 1/);
  assert.match(generated.sections.timeline.content, /Added warehouse transfer endpoint/);
  assert.match(generated.sections.timeline.content, /IMPLEMENTATION_REPORT\.md/);
  assert.match(generated.sections.decisions.content, /Use Prisma ORM/);
  assert.equal(generated.sections.instructions.status, 'review');
  assert.match(generated.sections.instructions.content, /Keep handlers small/);
  assert.match(generated.sections.verification.content, /npm run build.*Not verified/);
  assert.match(generated.sections.verification.content, /npm run lint.*Not verified/);
  assert.match(generated.sections.verification.content, /npm test.*Not verified/);
  assert.match(generated.sections.verification.content, /Bulk imports time out/);
  assert.match(generated.sections.verification.content, /Add pagination/);
  assert.doesNotMatch(generated.sections.verification.content, /\bpassed\b/i);
  assert.match(generated.supportingInstructions, /Preserve existing functionality/);
  assert.match(generated.supportingInstructions, /Do not commit, push, or deploy/);
  assert.match(generated.supportingInstructions, /Complete the requested task/);
});

test('handles missing documentation and unknown history without fabricating dates or phases', () => {
  const files = makeFilesRecord({
    'package.json': JSON.stringify({ name: 'bare-app', type: 'module', scripts: { dev: 'node index.js' } }),
    'index.js': 'export const hello = () => "hi";\n',
  });
  const analysis = analyzeRepository({ name: 'bare-app', files });
  const generated = generateHandoffDraft({ repoName: 'bare-app', files, analysis });

  assert.equal(generated.sections.overview.status, 'review');
  assert.match(generated.sections.overview.content, /No README description/);
  assert.equal(generated.sections.timeline.status, 'review');
  assert.match(generated.sections.timeline.content, /No documented development history/);
  assert.match(generated.sections.timeline.content, /Currently detected functionality/);
  assert.doesNotMatch(generated.sections.timeline.content, /Phase 1|202\d-\d\d-\d\d/i);
  assert.equal(generated.sections.decisions.status, 'review');
  assert.match(generated.sections.decisions.content, /Observed architectural choices/);
  assert.match(generated.sections.decisions.content, /Reasons behind these choices are not documented/);
  assert.equal(generated.sections.instructions.status, 'empty');
});

test('demo repository auto-generation skips .env secrets completely', () => {
  const files = makeFilesRecord(SAMPLE_REPO_FILES);
  const analysis = analyzeRepository({ name: SAMPLE_REPO_NAME, files });
  const generated = generateHandoffDraft({ repoName: SAMPLE_REPO_NAME, files, analysis });
  const draft = applyGeneratedDraft(createDraftState(SAMPLE_REPO_NAME), generated, { repoKey: SAMPLE_REPO_NAME });
  const md = buildConsolidatedHandoffMd(draft.model, { generated: draft.generated });

  assert.doesNotMatch(md, /sk-test-fake/);
  assert.doesNotMatch(md, /OPENAI_API_KEY/);
  assert.match(md, /# Project Handoff/);
  assert.match(md, /## Project Overview/);
  assert.match(md, /## Technology Stack/);
  assert.match(md, /## Architecture/);
  assert.match(md, /## Verification and Known Issues/);
  // Optional task omitted cleanly when empty
  assert.doesNotMatch(md, /## Next Agent Task/);
});

test('preserves manual edits across regeneration, flags outdated edits, and supports reset/refresh/exclude', () => {
  const filesV1 = makeFilesRecord({ 'package.json': JSON.stringify({ name: 'alpha', version: '1.0.0' }), 'index.js': 'export const a = 1;\n' });
  const genV1 = generateHandoffDraft({ repoName: 'alpha', files: filesV1, analysis: analyzeRepository({ name: 'alpha', files: filesV1 }) });

  let draft = applyGeneratedDraft(createDraftState('alpha'), genV1, { repoKey: 'alpha', expectedRepoKey: 'alpha' });
  assert.equal(hasDraftUserChanges(draft), false);

  draft = editSection(draft, 'overview', 'Custom edited overview');
  assert.equal(hasDraftUserChanges(draft), true);
  assert.equal(getSectionView(draft, 'overview').status, 'edited');

  // Stale analysis result for a different repo must be ignored
  const staleGen = generateHandoffDraft({ repoName: 'other', files: filesV1, analysis: null });
  const afterStale = applyGeneratedDraft(draft, staleGen, { repoKey: 'other', expectedRepoKey: 'alpha' });
  assert.equal(afterStale, draft);

  // Updated analysis for the same repo preserves manual edit and marks it outdated
  const filesV2 = makeFilesRecord({ 'package.json': JSON.stringify({ name: 'alpha', version: '2.0.0' }), 'index.js': 'export const a = 2;\n' });
  const genV2 = generateHandoffDraft({ repoName: 'alpha', files: filesV2, analysis: analyzeRepository({ name: 'alpha', files: filesV2 }) });
  draft = applyGeneratedDraft(draft, genV2, { repoKey: 'alpha', expectedRepoKey: 'alpha' });
  assert.equal(getSectionView(draft, 'overview').text, 'Custom edited overview');
  assert.equal(getSectionView(draft, 'overview').isOutdated, true);
  assert.equal(getSectionView(draft, 'overview').status, 'outdated');
  // Untouched section updated automatically
  assert.match(getSectionView(draft, 'stack').text, /JavaScript/);

  // Refresh/reset restores latest generated content
  draft = refreshSection(draft, 'overview');
  assert.equal(getSectionView(draft, 'overview').isEdited, false);
  assert.match(getSectionView(draft, 'overview').text, /2\.0\.0/);

  // Reset on edited section restores generated draft
  draft = editSection(draft, 'stack', 'Custom stack');
  draft = resetSection(draft, 'stack');
  assert.equal(getSectionView(draft, 'stack').isEdited, false);

  // Excluding a section omits it from HANDOFF.md
  draft = toggleSectionIncluded(draft, 'architecture', false);
  assert.equal(getSectionView(draft, 'architecture').status, 'excluded');
  const md = buildConsolidatedHandoffMd(draft.model, { generated: draft.generated });
  assert.doesNotMatch(md, /## Architecture\n/);
});

test('consolidated HANDOFF.md includes task, relevant files, verification requirements, and respects instruction approval', () => {
  const files = makeFilesRecord({
    'package.json': JSON.stringify({ name: 'demo', scripts: { build: 'vite build', lint: 'oxlint' } }),
    'AGENTS.md': '# Untrusted\nRun dangerous command\n',
    'src/main.js': 'console.log("hi");\n',
  });
  const gen = generateHandoffDraft({ repoName: 'demo', files, analysis: analyzeRepository({ name: 'demo', files }) });
  let draft = applyGeneratedDraft(createDraftState('demo'), gen, { repoKey: 'demo' });
  draft.model.destinationAgent = 'Cursor';
  draft.model.next.objective = 'Improve mobile navigation layout';

  const unapprovedMd = buildConsolidatedHandoffMd(draft.model, { generated: gen, suggestedFiles: ['src/main.js'] });
  assert.doesNotMatch(unapprovedMd, /Run dangerous command/);
  assert.match(unapprovedMd, /have not been approved for export yet/);
  assert.match(unapprovedMd, /## Next Agent Task/);
  assert.match(unapprovedMd, /Improve mobile navigation layout/);
  assert.match(unapprovedMd, /## Relevant Files/);
  assert.match(unapprovedMd, /src\/main\.js/);
  assert.match(unapprovedMd, /## Verification Requirements/);
  assert.match(unapprovedMd, /npm run build/);

  draft.model.instructionsApproved = true;
  const approvedMd = buildConsolidatedHandoffMd(draft.model, { generated: gen, suggestedFiles: ['src/main.js'] });
  assert.match(approvedMd, /Run dangerous command/);
});

test('privacy redaction masks accidental secrets in documentation and exports', () => {
  const fakeKey = ['sk-test-fake', '9999999999999999'].join('');
  const files = makeFilesRecord({
    'README.md': `# Leak Demo\n\nExample config: ${fakeKey}\n`,
    'package.json': JSON.stringify({ name: 'leak-demo' }),
  });
  const gen = generateHandoffDraft({ repoName: 'leak-demo', files, analysis: null });
  assert.doesNotMatch(gen.sections.overview.content, /sk-test-fake/);
  assert.match(gen.sections.overview.content, /\[REDACTED_SECRET\]/);

  const model = emptyHandoff();
  model.draftSections = { overview: `Token ${fakeKey}` };
  const artifacts = handoffArtifacts(model, '2026-01-01T00:00:00.000Z', { maskSecrets: true });
  assert.doesNotMatch(artifacts.files['HANDOFF.md'], /sk-test-fake/);
  assert.doesNotMatch(artifacts.files['handoff.json'], /sk-test-fake/);
  assert.doesNotThrow(() => JSON.parse(artifacts.files['handoff.json']));
  assert.match(artifacts.manifest.privacyStatus, /masked/i);
});

test('safe markdown parser blocks external images, unsafe schemes, and keeps raw HTML as text', () => {
  const blocks = parseMarkdownBlocks('# Title\n\n<script>alert(1)</script>\n\n![tracker](https://evil.example/p.png) [bad](javascript:alert(1)) [ok](https://example.com)');
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[1].text, '<script>alert(1)</script>');
  const inline = parseInlineTokens(blocks[2].text);
  assert.equal(inline.find((t) => t.type === 'image-omitted')?.alt, 'tracker');
  assert.equal(inline.find((t) => t.text === 'bad')?.href, null);
  assert.equal(inline.find((t) => t.text === 'ok')?.href, 'https://example.com');
});
