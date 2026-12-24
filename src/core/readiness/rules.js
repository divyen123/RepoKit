export const ENGINE_VERSION = '1.0.0';
export const CATEGORIES = [
  { id: 'structure', title: 'Repository structure', weight: 15 },
  { id: 'docs', title: 'Documentation', weight: 20 },
  { id: 'instructions', title: 'AI instructions', weight: 20 },
  { id: 'privacy', title: 'Security and privacy hygiene', weight: 20 },
  { id: 'tests', title: 'Test discoverability', weight: 15 },
  { id: 'context', title: 'Context efficiency', weight: 10 },
];

const result = (status, evidence, paths = [], confidence = 'high') => ({ status, evidence, paths: paths.slice(0, 20), confidence });
const pass = (evidence, paths) => result('pass', evidence, paths);
const warn = (evidence, paths, confidence = 'medium') => result('warning', evidence, paths, confidence);
const fail = (evidence, paths) => result('fail', evidence, paths);
const na = (evidence) => result('not applicable', evidence);
const unassessed = (evidence) => result('not assessed', evidence, [], 'low');

function contextFor(analysis, files, patterns) {
  const entries = analysis.files;
  const paths = entries.map((f) => f.path);
  const source = entries.filter((f) => f.sourceLines > 0);
  const readmes = paths.filter((p) => /(^|\/)readme(?:\.[^/]+)?$/i.test(p));
  const rootReadme = readmes.find((p) => !p.includes('/')) || readmes[0];
  const docs = paths.filter((p) => /(^|\/)docs?\/.+\.md$/i.test(p)).slice(0, 20);
  const instructions = paths.filter((p) => /(^|\/)(agents|claude)\.md$|(^|\/)\.cursor\/rules\/.+\.mdc$/i.test(p));
  const text = (list) => list.map((p) => files[p]?.content || '').join('\n');
  const readmeText = text(rootReadme ? [rootReadme] : []);
  const docsText = readmeText + '\n' + text(docs);
  const instructionText = text(instructions);
  const scripts = [];
  for (const manifest of analysis.manifests) {
    try {
      const data = JSON.parse(files[manifest.path]?.content || '{}');
      if (data.scripts && typeof data.scripts === 'object') {
        scripts.push(...Object.keys(data.scripts).map((name) => ({ name, path: manifest.path })));
      }
    } catch { /* An unreadable manifest remains visible as a manifest. */ }
  }
  return { analysis, files, patterns, entries, paths, source, readmes, rootReadme, docs, instructions,
    readmeText, docsText, instructionText, scripts, docPaths: [rootReadme, ...docs].filter(Boolean) };
}

function textRule(textKey, pathsKey, expression, description) {
  return (ctx) => {
    if (!ctx[pathsKey].length) return fail('No relevant documentation file was detected.');
    return expression.test(ctx[textKey]) ? pass(description + ' detected.', ctx[pathsKey])
      : warn(description + ' was not detected by the text heuristic.', ctx[pathsKey]);
  };
}

function rule(id, category, title, description, weight, evaluate, remediation, effort = 'Small', types = ['all']) {
  return { id, category, title, description, weight, evaluate, remediation, effort, types };
}

const instructionRule = (expression, label) => textRule('instructionText', 'instructions', expression, label);
const docRule = (expression, label) => textRule('docsText', 'docPaths', expression, label);

export const RULES = [
  rule('STR01', 'structure', 'Entry points', 'Find conventional or manifest-declared entry points.', 3, (c) => {
    if (!c.source.length) return na('No source files were detected.');
    const found = c.entries.filter((f) => f.entry || /(^|\/)(__main__\.py|main\.(go|rs|java|cpp|cc|py)|app\.py)$/i.test(f.path));
    return found.length ? pass(found.length + ' entry point(s) detected.', found.map((f) => f.path))
      : warn('No conventional entry point was detected. Libraries may use other conventions.', [], 'low');
  }, 'Document the main entry points or public library interface.'),
  rule('STR02', 'structure', 'Project manifest', 'Locate project metadata and package manifests.', 3, (c) => {
    const manifests = c.paths.filter((p) => /(^|\/)(package\.json|pyproject\.toml|cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|gemfile)$/i.test(p));
    return manifests.length ? pass('Project manifest detected.', manifests)
      : c.source.length ? warn('No supported manifest was detected.') : na('No source files were detected.');
  }, 'Document the project setup and its dependency manifest.'),
  rule('STR03', 'structure', 'Responsibility boundaries', 'Look for navigable source organization in larger projects.', 3, (c) => {
    if (c.source.length < 5) return na('Small projects do not require multiple source directories.');
    const dirs = new Set(c.source.map((f) => f.path.split('/').slice(0, -1).join('/')));
    return dirs.size > 1 ? pass(dirs.size + ' source directories detected.')
      : warn('Source files share one directory. Consider documenting their responsibilities.', c.source.slice(0, 5).map((f) => f.path), 'low');
  }, 'Document the responsibilities of major source areas.', 'Medium'),
  rule('STR04', 'structure', 'Dependency discoverability', 'Review unresolved static imports in supported files.', 3, (c) => {
    if (!c.entries.some((f) => f.analysis === 'parsed')) return unassessed('No fully parsed script files are available.');
    const unresolved = c.analysis.unresolved;
    return unresolved.length ? warn(unresolved.length + ' unresolved static import(s).', [...new Set(unresolved.map((u) => u.from))])
      : pass('No unresolved imports in the supported static analysis.');
  }, 'Review unresolved imports and document any nonstandard path mappings.', 'Medium'),
  rule('STR05', 'structure', 'Circular dependencies', 'Use the existing dependency graph to identify cycles.', 3, (c) => {
    if (!c.entries.some((f) => f.analysis === 'parsed')) return unassessed('No fully parsed script files are available.');
    const cycles = c.analysis.findings.filter((f) => f.type === 'Circular dependency');
    return cycles.length ? warn(cycles.length + ' cyclic group(s) detected.', [...new Set(cycles.flatMap((f) => f.files))])
      : pass('No cycles detected in the supported static graph.');
  }, 'Review cyclic imports and clarify module boundaries.', 'Medium'),
  rule('DOC01', 'docs', 'README presence', 'Locate a project README.', 3, (c) => c.rootReadme
    ? pass('README detected.', [c.rootReadme]) : fail('No README detected.'), 'Add a README describing the project.'),
  rule('DOC02', 'docs', 'Project description', 'Look for a substantive README introduction.', 4, (c) => {
    if (!c.rootReadme) return fail('No README available.');
    const prose = c.readmeText.split(/\r?\n/).filter((l) => l.trim() && !/^\s*(#|\x60|[-*]|!|\[)/.test(l)).join(' ');
    return prose.length >= 60 ? pass('README contains descriptive prose.', [c.rootReadme])
      : warn('README has little descriptive prose.', [c.rootReadme], 'low');
  }, 'Describe the project purpose and intended users in the README.'),
  rule('DOC03', 'docs', 'Installation and prerequisites', 'Find setup and prerequisite guidance.', 4,
    docRule(/\b(install|installation|setup|prerequisites?|requirements?)\b|\b(npm|pnpm|pip|cargo)\s+(install|ci|add)\b/i, 'Setup guidance'),
    'Document prerequisites and installation steps.'),
  rule('DOC04', 'docs', 'Development commands', 'Find documented development commands.', 3,
    docRule(/\b(npm|pnpm|yarn|bun|cargo|go|python|make)\s+(run|dev|start|build|test|check|runserver)\b/i, 'Development commands'),
    'Document the commands used to develop and verify the project.'),
  rule('DOC05', 'docs', 'Architecture guidance', 'Find architecture or design documentation.', 3,
    docRule(/\b(architecture|design overview|project structure|directory structure|components)\b/i, 'Architecture guidance'),
    'Describe the main modules and their responsibilities.', 'Medium'),
  rule('DOC06', 'docs', 'Usage examples', 'Find examples or usage guidance.', 3,
    docRule(/\b(usage|examples?|quickstart|getting started)\b|\x60\x60\x60/i, 'Usage guidance'),
    'Add a concise example of the main workflow.'),
  rule('AI01', 'instructions', 'Instruction file', 'Find supported agent instruction files.', 5, (c) => c.instructions.length
    ? pass('Supported instruction file detected.', c.instructions) : fail('No supported instruction file detected.'),
    'Add an AGENTS.md with project-specific guidance.'),
  rule('AI02', 'instructions', 'Verification commands', 'Find build or test instructions.', 4,
    instructionRule(/\b(test|build|lint|verify|verification)\b/i, 'Verification guidance'),
    'Document the project checks agents should run.'),
  rule('AI03', 'instructions', 'Coding conventions', 'Find coding conventions or style guidance.', 4,
    instructionRule(/\b(conventions?|style|formatting|coding rules|naming)\b/i, 'Coding conventions'),
    'Document project-specific coding conventions.'),
  rule('AI04', 'instructions', 'Architecture guidance', 'Find guidance about project boundaries.', 3,
    instructionRule(/\b(architecture|modules?|components?|structure|boundaries)\b/i, 'Architecture guidance'),
    'Describe module boundaries and important entry points.'),
  rule('AI05', 'instructions', 'Modification guidance', 'Find modification and verification expectations.', 2,
    instructionRule(/\b(avoid|do not|must|never|before|after)\b/i, 'Modification guidance'),
    'Describe important modification restrictions and review expectations.'),
  rule('AI06', 'instructions', 'Security guardrails', 'This check requires a separate security assessment.', 2,
    () => unassessed('Security guardrail assessment is unavailable.'), ''),
  rule('AI07', 'instructions', 'Project-specific guidance', 'Look for references to named project areas.', 2, (c) => {
    if (!c.instructions.length) return fail('No supported instruction file detected.');
    if (!c.source.length) return na('No source files detected.');
    const names = c.source.map((f) => f.path.split('/').at(-1).replace(/\.[^.]+$/, '').toLowerCase())
      .filter((n) => n.length > 4 && !['index', 'main', 'app'].includes(n));
    return names.some((n) => c.instructionText.toLowerCase().includes(n))
      ? pass('Instructions reference a source module name.', c.instructions)
      : warn('No source module names were found in the instructions.', c.instructions, 'low');
  }, 'Add concrete references to the project’s important modules.', 'Small'),
  rule('PRV00', 'privacy', 'Security and privacy assessment', 'This category requires a separate assessment.', 20,
    () => unassessed('Security and privacy checks are not assessed by this engine.'), ''),
  rule('TST01', 'tests', 'Test files', 'Discover test files using repository metadata.', 4, (c) => {
    if (!c.source.length) return na('No source files were detected.');
    const tests = c.entries.filter((f) => f.test);
    return tests.length ? pass(tests.length + ' test file(s) detected.', tests.map((f) => f.path))
      : warn('No conventional test files detected.');
  }, 'Add discoverable tests for the main behavior.'),
  rule('TST02', 'tests', 'Test command', 'Find a declared test script or documented command.', 4, (c) => {
    const scripts = c.scripts.filter((s) => /^(test|tests|test:.*)$/i.test(s.name));
    if (scripts.length) return pass('Test script declared.', [...new Set(scripts.map((s) => s.path))]);
    return /\b(npm|pnpm|yarn|bun|cargo|go|pytest|python|make)\s+(test|run test|pytest|-m pytest)\b/i.test(c.docsText)
      ? pass('A test command is documented.', c.docPaths) : warn('No supported test command detected.', c.docPaths);
  }, 'Document how to run tests without executing them during the audit.'),
  rule('TST03', 'tests', 'Test configuration', 'Look for recognizable test configuration when relevant.', 3, (c) => {
    if (!c.entries.some((f) => f.test)) return na('No conventional test files detected.');
    const config = c.paths.filter((p) => /(^|\/)(vitest|jest|playwright|cypress)\.config\.[^/]+$|(^|\/)(pytest\.ini|tox\.ini|conftest\.py)$/i.test(p));
    return config.length ? pass('Recognizable test configuration detected.', config)
      : warn('No separate test configuration detected. Defaults may be sufficient.', [], 'low');
  }, 'Document the test runner and any required configuration.'),
  rule('TST04', 'tests', 'Source-to-test links', 'Check whether static analysis links source files to tests.', 4, (c) => {
    if (!c.entries.some((f) => f.analysis === 'parsed')) return unassessed('No fully parsed script files are available.');
    const linked = c.source.filter((f) => !f.test && f.relatedTests.length);
    return linked.length ? pass(linked.length + ' source file(s) have detectable test links.', linked.map((f) => f.path))
      : warn('No source-to-test links detected by the supported heuristics.', [], 'low');
  }, 'Make test relationships discoverable through imports or naming conventions.', 'Medium'),
  rule('CTX01', 'context', 'Large source files', 'Identify unusually large source files without penalizing repository size.', 3, (c) => {
    if (!c.source.length) return na('No source files were detected.');
    const large = c.source.filter((f) => f.sourceLines >= 400);
    return large.length ? warn(large.length + ' source file(s) have at least 400 nonblank lines.', large.map((f) => f.path))
      : pass('No source files reach the 400-line heuristic threshold.');
  }, 'Consider smaller modules or document the structure of large files.', 'Medium'),
  rule('CTX02', 'context', 'Duplicate content', 'Identify exact duplicate source content.', 3, (c) => {
    if (!c.source.length) return na('No source files were detected.');
    const seen = new Map(), duplicates = [];
    for (const f of c.source) {
      const content = c.files[f.path]?.content;
      if (!content?.trim()) continue;
      if (seen.has(content)) duplicates.push(f.path, seen.get(content));
      else seen.set(content, f.path);
    }
    return duplicates.length ? warn('Exact duplicate source content detected.', [...new Set(duplicates)])
      : pass('No exact duplicate source content detected.');
  }, 'Review duplicate files and document intentional copies.', 'Medium'),
  rule('CTX03', 'context', 'Generated and vendor content', 'Check whether generated or vendor directories entered the eligible set.', 2, (c) => {
    if (!c.entries.length) return na('No eligible files.');
    const generated = c.paths.filter((p) => /(^|\/)(vendor|node_modules|dist|build|generated|coverage)(\/|$)/i.test(p));
    return generated.length ? warn(generated.length + ' generated or vendor path(s) remain eligible.', generated)
      : pass('No recognized generated or vendor paths are eligible.');
  }, 'Review context ignore patterns for generated and vendor directories.'),
  rule('CTX04', 'context', 'Context exclusions', 'Check for configured context exclusions.', 2, (c) => c.patterns.length
    ? pass(c.patterns.length + ' context exclusion pattern(s) configured.')
    : warn('No context exclusion patterns configured.'), 'Configure context exclusions for generated output.'),
  rule('CTX05', 'context', 'Dependency links', 'Check whether source relationships are discoverable.', 2, (c) => {
    if (!c.entries.some((f) => f.analysis === 'parsed')) return unassessed('No fully parsed script files are available.');
    return c.analysis.edges.length ? pass(c.analysis.edges.length + ' internal link(s) detected.')
      : c.source.length < 3 ? na('Small projects may have no internal imports.')
        : warn('No internal links detected. Runtime relationships may be outside the static analysis.', [], 'low');
  }, 'Document important module relationships or entry points.'),
];

export function evaluateRules(analysis, files, patterns = []) {
  const context = contextFor(analysis, files, patterns);
  return RULES.map(({ evaluate, ...definition }) => {
    let evaluation;
    try { evaluation = context.entries.length ? evaluate(context) : unassessed('No eligible files are available.'); }
    catch { evaluation = unassessed('This check could not be evaluated.'); }
    return { ...definition, ...evaluation };
  });
}
