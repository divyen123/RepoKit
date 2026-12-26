import { linesOf } from './sources.js';

// Keeps what went wrong in the page, from the moment it opens.

const MOST = 40, LONGEST = 1500, errors = [];
const words = (value) => { if (value instanceof Error) return `${value.name}: ${value.message}`; if (typeof value === 'string') return value; try { return JSON.stringify(value) ?? String(value); } catch { return String(value); } };
/** Fills the %s of a console message, the way the console does. */
function sentence([first, ...rest]) {
  if (typeof first !== 'string') return [first, ...rest].map(words).join(' ');
  const text = first.replace(/%[sdifoOc]/g, (mark) => { if (!rest.length) return mark; const value = rest.shift(); return mark === '%c' ? '' : words(value); });
  return [text, ...rest.map(words)].join(' ');
}

function add(kind, text, stack) {
  const last = errors.at(-1);
  if (last && last.text === text.slice(0, LONGEST)) { last.times += 1; last.at = performance.now(); return; }
  errors.push({ kind, text: text.slice(0, LONGEST), stack: stack || '', at: performance.now(), times: 1 });
  if (errors.length > MOST) errors.shift();
}

export function watchErrors() {
  window.addEventListener('error', (event) => { if (event.message) add('crash', event.message.replace(/^Uncaught (?:\(in promise\) )?/, ''), event.error?.stack); });
  window.addEventListener('unhandledrejection', ({ reason }) => add('crash', words(reason), reason?.stack));
  const { error } = console;
  console.error = function repokitError(...parts) { try { add('console', sentence(parts), parts.find((part) => part instanceof Error)?.stack || new Error().stack); } catch { /* the message still goes to the console */ } return error.apply(console, parts); };
}

export const crashesSince = (since) => errors.filter(({ kind, at }) => kind === 'crash' && at >= since).map(({ text }) => text);
/** The last errors with their lines in the project: [{ kind, text, times, lines }]. */
export const lastErrors = (count = 5) => Promise.all(errors.slice(-count).map(async ({ kind, text, times, stack }) => ({ kind, text, times, lines: (await linesOf(stack)).slice(0, 4) })));
