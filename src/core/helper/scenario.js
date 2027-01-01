export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const RESPONSES = ['429', '503', '500', 'offline', 'pass'];
export const MAX_STEPS = 8;
export const stepFor = (answer) => ({ answer, delay: 0, retry: answer === '429' ? 3 : 0 });
export const defaultScenario = () => ({ method: 'GET', path: '/api/weather', steps: ['429', '503', 'pass'].map(stepFor) });

export function scenarioError(plan) {
  if (!METHODS.includes(plan?.method)) return 'Select an HTTP method.';
  if (typeof plan.path !== 'string' || !/^\/(?!\/)[^?#\s\\]{0,240}$/.test(plan.path)) return 'Enter an exact path starting with / and omit the host, query and fragment.';
  if (!Array.isArray(plan.steps) || !plan.steps.length || plan.steps.length > MAX_STEPS) return 'Use one to eight steps.';
  for (const step of plan.steps) {
    if (!RESPONSES.includes(step?.answer)) return 'Choose a response for each step.';
    if (!Number.isInteger(step.delay) || step.delay < 0 || step.delay > 10000) return 'Delay must be between 0 and 10,000 ms.';
    if (!Number.isInteger(step.retry) || step.retry < 0 || step.retry > 120) return 'Retry-After must be between 0 and 120 seconds.';
  }
  return '';
}

export const matchesScenario = (request, plan) => request.method === plan.method && new URL(request.url).pathname === plan.path;

export function scenarioResults(run, requests) {
  const calls = requests.filter((item) => item.scenario?.id === run.id);
  return run.steps.map((step, i) => {
    const call = calls.find((item) => item.scenario.index === i);
    if (!call) return { status: 'Waiting' };
    const previous = calls.find((item) => item.scenario.index === i - 1);
    const done = call.endAt != null;
    const status = !done ? 'Pending' : call.isAborted ? 'Cancelled' : call.error ? 'Offline' : String(call.status);
    const notes = [];
    if (previous) {
      const gap = call.sentAt - previous.endAt;
      if (!Number.isFinite(gap) || gap < 0) notes.push(call.method === 'GET' ? 'Overlapping requests' : 'Overlapping write attempts');
      else {
        notes.push(`${Math.round(gap)} ms after previous response`);
        if (previous.url === call.url && previous.body === call.body && previous.operation === call.operation) {
          const expected = run.steps[i - 1].retry;
          if (expected && previous.status === 429) notes.push(gap >= expected * 1000 ? 'Retry-After respected' : 'Earlier than Retry-After');
          if (call.method !== 'GET') notes.push('Repeated write attempt');
        } else notes.push('Different request data');
      }
    }
    if (done && !call.isAborted) {
      if (step.answer === 'pass' && call.status >= 200 && call.status < 300) notes.push('Server returned success');
      if (call.after) notes.push(call.after.isSeen ? 'Page changed' : 'No visible change observed');
    }
    return { status, notes: notes.join(' · ') };
  });
}

// A self-contained Playwright route for a development app. The developer supplies interactions.
export function scenarioRoute(plan) {
  if (scenarioError(plan)) throw new Error('Invalid scenario');
  const data = JSON.stringify({ method: plan.method, path: plan.path, steps: plan.steps.map(({ answer, delay, retry }) => ({ answer, delay, retry })) });
  return `const scenario = ${data};
let stepIndex = 0;
await page.route(url => url.pathname === scenario.path, async route => {
  if (route.request().method() !== scenario.method || stepIndex >= scenario.steps.length) return route.fallback();
  const step = scenario.steps[stepIndex++];
  if (step.answer === 'pass' && !step.delay) return route.continue();
  const response = step.answer === 'pass' ? await route.fetch({ maxRedirects: 0 }) : null;
  if (step.delay) await new Promise(resolve => setTimeout(resolve, step.delay));
  if (response) return route.fulfill({ response });
  if (step.answer === 'offline') return route.abort('failed');
  const headers = step.answer === '429' ? { 'retry-after': String(step.retry) } : {};
  const error = step.answer === '429' ? 'Too many requests' : step.answer === '503' ? 'Service unavailable' : 'Something went wrong on the server';
  return route.fulfill({ status: Number(step.answer), headers, json: { error } });
});`;
}
