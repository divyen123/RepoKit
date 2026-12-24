import { isSensitiveFilename } from '../ignoreRules.js';
import { SCENARIOS, supportingFiles } from './engine.js';

/** Real files only. An env key leads to .env files, whose values must not reach an AI context. */
export function impactPaths(impact) {
  return impact.findings.filter((f) => !f.virtual && !(impact.kind && isSensitiveFilename(f.path))).map((f) => f.path);
}

export function buildVerification(impact, analysis, files) {
  const byPath = new Map(analysis.files.map((f) => [f.path, f]));
  const scenario = SCENARIOS.find((s) => s.id === impact.scenario);
  const commands = [];
  for (const manifest of analysis.manifests || []) {
    try {
      const scripts = JSON.parse(files[manifest.path]?.content || '{}').scripts || {};
      for (const name of Object.keys(scripts).sort()) {
        if (/^(test|build|lint|typecheck|check)(?::[\w-]+)?$/.test(name)) {
          commands.push({ manifest: manifest.path, command: 'npm run ' + name });
        }
      }
    } catch { /* Unreadable manifests do not supply commands. */ }
  }
  return {
    guidance: scenario?.guidance || impact.guidance || '',
    inspect: impact.findings.filter((f) => f.relationship !== 'test' && !f.virtual).map((f) => f.path),
    tests: impact.findings.filter((f) => f.test).map((f) => f.path),
    interfaces: impact.targets.flatMap((path) => {
      const names = impact.symbol ? [impact.symbol] : byPath.get(path)?.exports || [];
      return names.map((name) => ({ path, name }));
    }),
    commands,
  };
}

export function contextSelection(impact, analysis) {
  return supportingFiles(analysis, impactPaths(impact), 1000, 1);
}

export function checklistText(checklist) {
  return [
    checklist.guidance,
    ...checklist.inspect.map((p) => 'Inspect ' + p),
    ...checklist.tests.map((p) => 'Review test ' + p),
    ...checklist.interfaces.map((i) => 'Preserve or review ' + i.path + ' · ' + i.name),
    ...checklist.commands.map((c) => 'Consider ' + c.command + ' in the directory of ' + c.manifest),
  ];
}

export function impactReport(impact, checklist) {
  const lines = ['# Change impact report', '', 'Scenario: ' + impact.scenario,
    'Targets: ' + impact.targets.join(', '), ...(impact.kind ? [] : ['Symbol: ' + (impact.symbol || 'File level')]),
    'Depth: ' + impact.depth, 'Static parsing coverage: ' + impact.coverage + '% of eligible files',
    'Traversal truncated: ' + (impact.truncated ? 'yes' : 'no'), '',
    'Dependency paths are shown from the changed target toward potential dependents.'];
  const screens = impact.findings.filter((f) => f.screen);
  if (screens.length) lines.push('', '## Screens', ...screens.map((f) => '- ' + f.path + ': ' + f.evidence));
  lines.push('', '## Findings');
  for (const f of impact.findings) lines.push('', '### ' + f.path,
    f.relationship + ' · distance ' + f.distance + ' · ' + f.priority + ' · ' + f.confidence + ' confidence',
    f.reason + ' ' + f.evidence, 'Impact path: ' + f.impactPath.join(' → '),
    'Linked symbols: ' + (f.relatedSymbols.join(', ') || 'None identified'),
    'File symbols: ' + (f.symbols.join(', ') || 'None detected'));
  if (impact.unresolved.length) lines.push('', '## Unresolved imports',
    ...impact.unresolved.map((u) => '- ' + u.path + ' → ' + u.source));
  lines.push('', '## Verification checklist', ...checklistText(checklist).map((s) => '- [ ] ' + s),
    '', 'Static relationships can be incomplete. No repository commands were executed.');
  return lines.join('\n');
}
