import { MODEL_CATALOG } from './promptEval.js';

// Whole millionths of a dollar. Always round up at the boundary of each call.
export const OUTPUT_LIMIT = 1024;
export const dollars = (micros) => '$' + (micros / 1e6).toFixed(6);
export const sampleCost = (model, input, output) => Math.ceil(input * model.inputPer1M + output * model.outputPer1M);

// Both client and server quote the rendered prompts. Limit expansion before building very large strings.
export function quoteSample(prompt, modelId, variables) {
  const model = MODEL_CATALOG.find(({ id }) => id === modelId);
  if (!model) return { problem: 'Choose a model with known pricing.' };
  let remaining = 64_000, missing = false;
  const render = (template) => template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    const value = Object.hasOwn(variables, key) ? variables[key] : '';
    if (!value) missing = true;
    remaining -= value.length;
    return remaining < 0 ? '' : value;
  });
  const systemPrompt = render(prompt.systemPrompt || ''), userPrompt = render(prompt.userTemplate);
  if (missing || !userPrompt.trim()) return { problem: 'Fill in the prompt and all its variables.' };
  const bytes = new TextEncoder().encode(systemPrompt + '\n' + userPrompt).length;
  if (remaining < 0 || bytes > 64_000) return { problem: 'Keep the rendered prompt within 64 KB.' };
  // Allow one input token per UTF-8 byte plus message framing and the entire output allowance.
  const reserve = sampleCost(model, bytes + 256, OUTPUT_LIMIT);
  return { systemPrompt, userPrompt, model, reserve };
}
