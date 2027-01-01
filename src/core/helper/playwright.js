import { scenarioRoute } from './scenario.js';

export const MAX_ACTIONS = 50;
const METHODS = ['click', 'fill', 'selectOption', 'check', 'uncheck', 'press'];
export const KEYS = ['Enter', 'Escape', 'Tab', 'Shift+Tab'];
const localPath = (path) => typeof path === 'string' && !/[^\x21-\x7e]/.test(path) && /^\/(?!\/)[^?#\s\\]{0,300}$/.test(path);

// Only suggest ordinary page slugs. Leave account identifiers, reset links and other dynamic URLs for manual entry.
export function startPath(url) {
  try {
    const { pathname } = new URL(url, 'https://example.test');
    return localPath(pathname) && pathname.split('/').every((part) => !part || /^[a-z][a-z_-]{0,25}$/.test(part)) && !/\/(?:auth|invite|reset|verify|token|secret|magic)/i.test(pathname) ? pathname : '/';
  } catch { return '/'; }
}

// Actions contain no field values. One fill per edit, even when a browser sends an input event for every letter.
export function appendAction(actions, action) {
  if (actions.length >= MAX_ACTIONS || !METHODS.includes(action?.method)) return actions;
  const { method, selector, key } = action;
  if (typeof selector !== 'string' || !selector || selector.length > 1024) return actions;
  if (method === 'press' && !KEYS.includes(key)) return actions;
  const previous = actions.at(-1);
  if (previous?.selector === selector && method === 'fill' && previous.method === 'fill') return actions;
  return [...actions, method === 'press' ? { method, selector, key } : { method, selector }];
}

export function testIssue({ path, assertion, expected, target, checkpoints = [], actions = [] }) {
  if (!localPath(path)) return 'Enter a path starting with / without the host, query or fragment.';
  if (checkpoints.length > 12) return 'Use up to 12 additional checks.';
  for (const [i, check] of checkpoints.entries()) {
    if (!Number.isInteger(check.after) || check.after < 0 || check.after > actions.length) return 'Choose a recorded action.';
    const issue = testIssue({ path, assertion: check.assertion, expected: check.expected, target: check.target });
    if (issue) return `Check ${i + 1} · ${issue}`;
  }
  if (assertion === 'text') return expected.trim() ? '' : 'Enter the exact text you expect on the page.';
  if (!['visible', 'hidden', 'contains'].includes(assertion) || !target.trim()) return 'Enter the CSS selector to check.';
  if (assertion === 'contains' && !expected.trim()) return 'Enter the text you expect in the selected element.';
  return '';
}

const quote = JSON.stringify;
function assertionLine({ assertion, target, expected }) {
  if (assertion === 'text') return `await expect(page.getByText(${quote(expected.trim())}, { exact: true })).toBeVisible();`;
  const check = assertion === 'contains' ? `toContainText(${quote(expected.trim())})` : assertion === 'hidden' ? 'toBeHidden()' : 'toBeVisible()';
  return `await expect(page.locator(${quote(target.trim())})).${check};`;
}

/** Generate source only. The editor never evaluates user input or includes captured report data. */
export function playwrightTest(config) {
  const issue = testIssue(config);
  if (issue) throw new Error(issue);
  const { title, actions, path, scenario } = config;
  const lines = [];
  let fields = 0;
  function checkAfter(index) {
    for (const [i, check] of (config.checkpoints || []).entries()) {
      if (check.after === index) lines.push(`await test.step('Check ${i + 1} after ${index ? 'action ' + index : 'navigation'}', async () => { ${assertionLine(check)} });`);
    }
  }
  checkAfter(0);
  for (const [i, { method, selector, key }] of actions.entries()) {
    if (!METHODS.includes(method) || (method === 'press' && !KEYS.includes(key))) throw new Error('Invalid action');
    const parameter = ['fill', 'selectOption'].includes(method) ? `input${++fields}` : method === 'press' ? quote(key) : '';
    lines.push(`await test.step('Action ${i + 1} · ${method}', async () => { await page.locator(${quote(selector)}).${method}(${parameter}); });`);
    checkAfter(i + 1);
  }
  const setup = [];
  for (let i = 1; i <= fields; ++i) {
    setup.push(`const input${i} = process.env.REPOKIT_INPUT_${i};`, `if (input${i} === undefined) throw new Error('Set REPOKIT_INPUT_${i} to a test value');`);
  }
  if (scenario) setup.push(scenarioRoute(scenario));
  const body = [...setup, `await page.goto(${quote(path)});`, ...lines, `await test.step('Final check', async () => { ${assertionLine(config)} });`];
  if (scenario) body.push('expect(stepIndex).toBe(scenario.steps.length);');
  return [
    "import { test, expect } from '@playwright/test';",
    '',
    '// Configure baseURL for your test app before running this test.',
    `test(${quote(title.trim() || 'Regression test')}, async ({ page }) => {`,
    ...body.join('\n').split('\n').map((line) => '  ' + line),
    '});', '',
  ].join('\n');
}
