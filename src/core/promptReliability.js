import { caseProblem, inputsFor, matchingPrompt } from './promptCases.js';
import { extractPromptVariables, runEvaluator } from './promptEval.js';
import { readSchema } from './jsonSchema.js';
import { quoteSample } from './sampleCost.js';

export function trialPlan({ versions, saved, modelId, item, evaluator, repeats, budget }) {
  if (!item) return { problem: 'Add a test case in the matrix first.' };
  if (!Number.isInteger(repeats) || repeats < 2 || repeats > 10) return { problem: 'Choose 2 to 10 trials per version.' };
  const issue = evaluator.type === 'json_schema' ? readSchema(evaluator.schema).problem : '';
  if (issue) return { problem: issue };
  const group = [];
  for (const version of versions) {
    const names = extractPromptVariables(version.systemPrompt + '\n' + version.userTemplate);
    const problem = caseProblem(item, names, evaluator);
    if (problem) return { problem: version.id + ' · ' + problem };
    const variables = inputsFor(item.input, names);
    const quote = quoteSample(version, modelId, variables);
    if (quote.problem) return { problem: version.id + ' · ' + quote.problem };
    const promptId = matchingPrompt(saved, version)?.id;
    group.push({ id: version.id, reserve: quote.reserve, body: { promptId, variables, model: modelId, provider: quote.model.provider, budgetMicros: quote.reserve } });
  }
  const trials = Array.from({ length: repeats }, () => group).flat();
  const reserve = trials.reduce((sum, trial) => sum + trial.reserve, 0);
  const limit = Math.floor(Number(budget) * 1e6 + 1e-8);
  const missing = group.filter(({ body }) => !body.promptId).map(({ id }) => id);
  const blocked = !Number.isSafeInteger(limit) || limit <= 0 ? 'Set a positive spending limit.' :
    limit < reserve ? 'The full test exceeds the spending limit.' :
    missing.length ? 'Use Save Version for ' + missing.join(' and ') + ' before testing live.' : '';
  return { trials, reserve, limit, blocked };
}

// Interleave the versions and await one response at a time. Never retry a possibly paid call.
export async function runTrials(plan, send, stopped, progress) {
  if (plan.problem || plan.blocked) return { error: plan.problem || plan.blocked, rows: [] };
  let spent = 0;
  const rows = [];
  for (const { id, body, reserve } of plan.trials) {
    if (stopped()) return { rows, stopped: true };
    if (spent + reserve > plan.limit) return { rows, error: 'Spending limit reached.' };
    let response;
    try { response = await send(body); }
    catch (err) {
      return { rows, error: err.status === 400 ? 'Check the saved project key, model and prompt.' :
        err.status === 403 ? 'You need permission to run evaluations.' : 'Request failed. The last call may have incurred a charge.' };
    }
    const sample = response?.sample;
    if (typeof sample?.text !== 'string' || !Number.isSafeInteger(sample.costMicros) || sample.costMicros < 1 || sample.cached) {
      return { rows, error: 'Fresh usage could not be verified. Check provider charges.' };
    }
    rows.push({ id, text: sample.text, latencyMs: sample.latencyMs, costMicros: sample.costMicros });
    spent += sample.costMicros;
    progress(rows.length, spent);
    if (sample.costMicros > reserve) return { rows, error: 'Reported usage exceeded the estimate. Check provider charges.' };
  }
  return { rows };
}

// A stable wrong answer is still wrong. Keep exact agreement and evaluator success separate.
export function summarizeTrials(rows, ids, evaluator, expected) {
  return ids.map((id) => {
    const samples = rows.filter((row) => row.id === id);
    const answers = new Map();
    const outcomes = samples.map(({ text }) => {
      const answer = text.trim();
      if (answer) answers.set(answer, (answers.get(answer) || 0) + 1);
      return !!answer && runEvaluator(evaluator, text, expected).pass;
    });
    const total = samples.length;
    const passed = outcomes.filter(Boolean).length;
    const times = samples.map((row) => row.latencyMs).filter(Number.isFinite);
    return { id, total, passed, outcomes, distinct: answers.size,
      passRate: total ? Math.round(100 * passed / total) : null,
      agreement: total < 2 ? null : Math.round(100 * Math.max(0, ...answers.values()) / total),
      costMicros: samples.reduce((sum, row) => sum + (row.costMicros || 0), 0),
      latencyMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null };
  });
}
