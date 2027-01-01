import { screensOf, SERVER } from './switchOff.js';
import { MAX_STEPS, METHODS, stepFor } from '../helper/scenario.js';

export const fields = [
  ['delay', 'Service delay (ms)', 8000, 0, 60000],
  ['timeout', 'Timeout per attempt (ms)', 5000, 1, 60000],
  ['retries', 'Retries', 2, 0, 5],
  ['wait', 'Pause before retry (ms)', 250, 0, 10000],
  ['every', 'Fail every Nth attempt (0 disables)', 0, 0, 100],
  ['deadline', 'Screen timeout (ms)', 12000, 1, 300000],
];
export const initialSlow = Object.fromEntries(fields.map(([key, , initial]) => [key, String(initial)]));

export function delayedRoutes(map, id) {
  const names = new Map(map.screens.map((screen) => [screen.id, screen.name]));
  const linked = new Map();
  for (const request of map.requests) {
    const screens = screensOf(request);
    for (const route of request.routes) {
      if (!linked.has(route)) linked.set(route, new Set());
      for (const screen of screens) if (names.has(screen)) linked.get(route).add(names.get(screen));
    }
  }
  return map.routes.filter((route) => id === SERVER || Object.hasOwn(route.breaks, id)).map((route) => {
    const outcome = id === SERVER ? 'down' : route.breaks[id].how;
    return { method: route.method, path: route.address, outcome, screens: [...(linked.get(route.id) || [])] };
  });
}

export function slowRequests(values, route) {
  for (const [key, label, , min, max] of fields) {
    if (!/^\d+$/.test(String(values[key])) || Number(values[key]) < min || Number(values[key]) > max) return { error: label + ' must be a whole number from ' + min + ' to ' + max + '.' };
  }
  const { delay, timeout, retries, wait, every, deadline } = Object.fromEntries(fields.map(([key]) => [key, Number(values[key])]));
  let count = 0;
  const runs = Array.from({ length: MAX_STEPS }, () => {
    const attempts = [];
    let elapsed = 0;
    for (let i = 0; i <= retries; i++) {
      if (i) elapsed += wait;
      const start = elapsed;
      count++;
      elapsed += Math.min(timeout, delay);
      const status = delay >= timeout ? 'Timeout' : every && count % every === 0 ? 'Failure' : 'Success';
      attempts.push({ start, end: elapsed, status });
      if (status === 'Success') break;
    }
    const last = attempts.at(-1).status;
    const outcome = elapsed >= deadline ? 'Screen timeout' : last === 'Success' ? 'Response' :
      route.outcome === 'works' ? 'Fallback' : ({ hidden: 'Hidden failure', hang: 'No response', soft: 'Partial response', reply: 'Error response' })[route.outcome] || 'No response';
    return { attempts, elapsed, outcome, visible: ['Screen timeout', 'No response'].includes(outcome) ? deadline : elapsed };
  });
  const longest = Math.max(...runs.map((r) => r.elapsed));
  return { runs, count, timeouts: runs.filter((r) => r.visible === deadline).length, longest, span: Math.max(1, longest, ...runs.map((r) => r.visible)) };
}

// Model the browser-facing response once per request, never replay the service's internal retries.
export function slowScenario(route, result) {
  if (!METHODS.includes(route.method) || !route.path.startsWith('/') || result.error) return null;
  const steps = result.runs.map(({ outcome, visible }) => {
    const answer = ['Response', 'Fallback'].includes(outcome) ? 'pass' :
      ['Screen timeout', 'No response'].includes(outcome) ? 'offline' : '500';
    return { ...stepFor(answer), delay: Math.min(visible, 10000) };
  });
  const path = /[:*{[\]?#]/.test(route.path) ? '' : route.path;
  return { path, method: route.method, steps };
}
