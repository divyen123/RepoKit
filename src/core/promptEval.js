import { evaluateJsonSchema } from './jsonSchema.js';
import { estimateTokens } from './tokenEstimator.js';

export const MODEL_CATALOG = [
  { id: 'gpt-6-luna', provider: 'openai', label: 'GPT-6 Luna', inputPer1M: 0.1, outputPer1M: 0.5 },
  { id: 'claude-sonnet-5-6', provider: 'anthropic', label: 'Claude Sonnet 5.6', inputPer1M: 2.0, outputPer1M: 10.0 },
  { id: 'gemini-3.5-flash-lite', provider: 'google', label: 'Gemini 3.5 Flash-Lite', inputPer1M: 0.3, outputPer1M: 2.5 },
];

export const SAMPLE_PROMPT_WORKSPACE = {
  versions: [
    {
      id: 'v1',
      label: 'v1 — Baseline',
      systemPrompt: 'Classify the support ticket and return valid JSON.',
      userTemplate: 'Ticket: {{ticket}}\n\nRespond with JSON containing category, priority, and summary.',
    },
    {
      id: 'v2',
      label: 'v2 — Strict JSON Schema',
      systemPrompt: 'You are a triage assistant. Return ONLY raw JSON with no Markdown fences.',
      userTemplate:
        'Classify this ticket:\n{{ticket}}\n\nAllowed categories: billing, bug, security, feature.\nAllowed priority: low, medium, high.\nOutput: {"category": "...", "priority": "...", "summary": "..."}',
    },
  ],
  evaluator: {
    type: 'json_schema',
    pattern: '',
    schema: JSON.stringify(
      {
        type: 'object',
        required: ['category', 'priority', 'summary'],
        properties: {
          category: { type: 'string', enum: ['billing', 'bug', 'security', 'feature'] },
          priority: { type: 'string', enum: ['low', 'medium', 'high'] },
          summary: { type: 'string', minLength: 8 },
        },
      },
      null,
      2,
    ),
  },
  cases: [
    {
      id: 'c1',
      input: { ticket: 'Charged twice on invoice #4821 after upgrading our team plan.' },
      expected: 'billing',
      outputs: {
        'v1|gpt-6-luna': { text: '```json\n{"category":"billing","priority":"high","summary":"Duplicate charge"}\n```', latencyMs: 620 },
        'v2|gpt-6-luna': { text: '{"category":"billing","priority":"high","summary":"Duplicate charge on invoice 4821."}', latencyMs: 540 },
        'v2|claude-sonnet-5-6': { text: '{"category":"billing","priority":"high","summary":"Customer billed twice after plan upgrade."}', latencyMs: 910 },
        'v2|gemini-3.5-flash-lite': { text: '{"category":"billing","priority":"high","summary":"Double charge on invoice 4821."}', latencyMs: 410 },
      },
    },
    {
      id: 'c2',
      input: { ticket: 'API token leaked in a public gist; please revoke immediately.' },
      expected: 'security',
      outputs: {
        'v1|gpt-6-luna': { text: '{"category":"urgent","priority":"high","summary":"Token leak"}', latencyMs: 590 },
        'v2|gpt-6-luna': { text: '{"category":"security","priority":"high","summary":"Leaked API token requires revocation."}', latencyMs: 480 },
        'v2|claude-sonnet-5-6': { text: '{"category":"security","priority":"high","summary":"Exposed API token in public gist needs revocation."}', latencyMs: 840 },
        'v2|gemini-3.5-flash-lite': { text: '{"category":"security","priority":"high","summary":"Revoke leaked API token immediately."}', latencyMs: 390 },
      },
    },
    {
      id: 'c3',
      input: { ticket: 'CSV export drops UTF-8 characters when downloading on Windows.' },
      expected: 'bug',
      outputs: {
        'v1|gpt-6-luna': { text: '{"category":"bug","priority":"medium","summary":"UTF-8"}', latencyMs: 510 },
        'v2|gpt-6-luna': { text: '{"category":"bug","priority":"medium","summary":"CSV export strips UTF-8 characters on Windows."}', latencyMs: 520 },
        'v2|claude-sonnet-5-6': { text: '{"category":"bug","priority":"medium","summary":"Windows CSV export corrupts UTF-8 characters."}', latencyMs: 870 },
        'v2|gemini-3.5-flash-lite': { text: '{"category":"bug","priority":"medium","summary":"CSV download drops UTF-8 on Windows."}', latencyMs: 430 },
      },
    },
  ],
};

export function extractPromptVariables(template = '') {
  const seen = new Set();
  const vars = [];
  const re = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match;
  while ((match = re.exec(String(template || ''))) !== null) {
    if (!seen.has(match[1])) {
      seen.add(match[1]);
      vars.push(match[1]);
    }
  }
  return vars;
}

export function renderPromptTemplate(template = '', variables = {}) {
  const missing = [];
  const rendered = String(template || '').replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    if (Object.hasOwn(variables, key) && variables[key] !== undefined && variables[key] !== '') {
      return String(variables[key]);
    }
    missing.push(key);
    return `{{${key}}}`;
  });
  return { rendered, missing: Array.from(new Set(missing)) };
}

export function estimateCostUsd(modelId, inputTokens, outputTokens) {
  const model = MODEL_CATALOG.find((m) => m.id === modelId) || MODEL_CATALOG[0];
  return (inputTokens / 1_000_000) * model.inputPer1M + (outputTokens / 1_000_000) * model.outputPer1M;
}

export function runEvaluator(evaluator, actual = '', expected = '') {
  const type = evaluator?.type || 'json_valid';
  const raw = String(actual ?? '');
  if (type === 'exact') {
    const pass = raw.trim() === String(expected ?? '').trim();
    return { pass, reason: pass ? 'Exact match' : 'Output differs from expected value' };
  }
  if (type === 'contains') {
    const needle = String(expected ?? '').trim().toLowerCase();
    const pass = Boolean(needle) && raw.toLowerCase().includes(needle);
    return { pass, reason: pass ? `Contains "${expected}"` : `Missing "${expected}"` };
  }
  if (type === 'regex') {
    const pattern = String(evaluator?.pattern || expected || '').trim();
    if (!pattern) return { pass: false, reason: 'Empty regex pattern' };
    try {
      const re = new RegExp(pattern, 'i');
      const pass = re.test(raw);
      return { pass, reason: pass ? `Matches /${pattern}/i` : `No match for /${pattern}/i` };
    } catch (err) {
      return { pass: false, reason: `Invalid regex: ${err.message}` };
    }
  }
  if (type === 'json_valid') {
    try {
      JSON.parse(raw);
      return { pass: true, reason: 'Valid JSON' };
    } catch {
      return { pass: false, reason: 'Invalid JSON' };
    }
  }
  if (type === 'json_schema') {
    let schema;
    try {
      schema = typeof evaluator?.schema === 'string' ? JSON.parse(evaluator.schema) : evaluator?.schema;
    } catch {
      return { pass: false, reason: 'Invalid evaluator JSON Schema' };
    }
    return evaluateJsonSchema(schema, raw);
  }
  return { pass: false, reason: `Unsupported evaluator: ${type}` };
}

export function recordedAnswer(item, version, modelId) {
  const cell = item.outputs?.[`${version.id}|${modelId}`];
  if (!cell) return null;
  // Example answers belong to the original prompts, even after editing a version in place.
  const original = cell.version || SAMPLE_PROMPT_WORKSPACE.versions.find(({ id }) => id === version.id);
  if (original && (original.systemPrompt !== version.systemPrompt || original.userTemplate !== version.userTemplate)) return null;
  return cell;
}

export function evaluateVersionModel({ version, modelId, cases = [], evaluator }) {
  const rows = cases.map((testCase) => {
    const { rendered, missing } = renderPromptTemplate(version.userTemplate, testCase.input || {});
    const system = renderPromptTemplate(version.systemPrompt, testCase.input);
    const fullPrompt = `${system.rendered}\n${rendered}`;
    const missingVariables = [...new Set([...system.missing, ...missing])];
    const cell = recordedAnswer(testCase, version, modelId);
    const tested = !!cell && missingVariables.length === 0;
    const actual = cell?.text || '';
    const evalResult = tested && actual ? runEvaluator(evaluator, actual, testCase.expected) :
      { pass: false, reason: missingVariables.length ? `Missing ${missingVariables.join(', ')}` : tested ? 'Empty response' : 'No output recorded' };
    const inputTokens = cell?.inputTokens ?? estimateTokens(fullPrompt);
    const outputTokens = cell?.outputTokens ?? estimateTokens(actual);
    const costUsd = estimateCostUsd(modelId, inputTokens, outputTokens);
    return {
      caseId: testCase.id,
      input: testCase.input,
      expected: testCase.expected,
      actual,
      tested,
      source: cell && (cell.source || 'Example'),
      latencyMs: cell?.latencyMs ?? null,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      costUsd,
      missingVariables,
      pass: evalResult.pass,
      reason: evalResult.reason,
    };
  });

  const passed = rows.filter((r) => r.pass).length;
  const totalTokens = rows.reduce((acc, r) => acc + r.totalTokens, 0);
  const totalCostUsd = rows.reduce((acc, r) => acc + r.costUsd, 0);
  const tested = rows.filter((row) => row.tested).length;
  const timed = rows.filter((row) => row.latencyMs !== null);
  const avgLatencyMs = timed.length
    ? Math.round(timed.reduce((acc, r) => acc + r.latencyMs, 0) / timed.length)
    : 0;
  return {
    versionId: version.id,
    modelId,
    rows,
    passed,
    total: rows.length,
    tested,
    passRate: tested ? Math.round((passed / tested) * 100) : 0,
    totalTokens,
    totalCostUsd,
    avgLatencyMs,
  };
}
