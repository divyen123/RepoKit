// The browser's own functions, kept before the page gets others in their place.

export const real = {
  fetch: window.fetch.bind(window), now: performance.now.bind(performance), Date: window.Date, Observer: window.MutationObserver,
  setTimeout: window.setTimeout.bind(window), setInterval: window.setInterval.bind(window), frame: window.requestAnimationFrame.bind(window),
};
export const HOME = 'https://page.invalid';
export const tell = (message) => parent.postMessage({ rk: 'run', ...message }, '*');
export const pause = (ms) => new Promise((resolve) => { real.setTimeout(resolve, ms); });
/** The next frame. A hidden tab draws nothing, so it does not wait for ever. */
export const frame = () => Promise.race([new Promise((resolve) => { real.frame(resolve); }), pause(80)]);

/** What the page is still doing: requests on their way, when the last one was answered, and when the page last changed. */
export const busy = { requests: 0, answeredAt: 0, changedAt: real.now(), errors: [] };
export const changed = () => { busy.changedAt = real.now(); };
export const noteError = (text) => { if (text && busy.errors.length < 20 && !busy.errors.includes(text)) busy.errors.push(String(text)); };
export async function counted(work) { busy.requests += 1; try { return await work(); } finally { busy.requests -= 1; busy.answeredAt = real.now(); changed(); } }

const questions = new Map();
let next = 1;
/** Asks RepoKit for something that was not needed at the start. */
export const ask = (message) => counted(() => new Promise((resolve, reject) => { const id = next++; questions.set(id, { resolve, reject }); tell({ ...message, ask: id }); }));
export function answered({ ask: id, error, ...answer }) { const question = questions.get(id); questions.delete(id); if (error) question?.reject(new Error(error)); else question?.resolve(answer); }
