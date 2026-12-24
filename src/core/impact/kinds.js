/** What the impact map can trace besides files. */
export const TRACE_KINDS = [
  { id: 'column', label: 'Columns', noun: 'Column', guidance: 'Review each query, the API responses that return this column, and the screens that show it. Change the database and the code together.' },
  { id: 'env', label: 'Env keys', noun: 'Env key', guidance: 'Update the key in every environment first, then review the code that reads it.' },
  { id: 'prompt', label: 'Prompts', noun: 'Prompt', guidance: 'Run the evaluation again, then review the code that reads the model output.' },
];
