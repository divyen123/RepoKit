// Finds out whether RepoKit's server is running. On a free plan, a hosted server sleeps when nobody uses it and
// takes about a minute to wake up, so silence there means "wait". One on this computer answers at once or never.
const FIRST_TRY_MS = 2_500;
const NEXT_TRY_MS = 20_000;
const PAUSE_MS = 2_000;
const GIVE_UP_MS = 100_000;

export function isHosted(hostname) {
  return Boolean(hostname) && !/^(?:(?:.+\.)?localhost|127\.[\d.]+|\[::1\])$/.test(hostname);
}

/** While a server wakes up, its host holds requests back, shows a "loading" page, or answers 502, 503 or 504. */
export const mayBeWaking = ({ status }) => !status || (status >= 502 && status <= 504);

/** `ask(timeoutMs)` requests the server's health. Resolves to 'online' or 'offline'. */
export async function findServer(ask, { hosted, onWaking, now = Date.now, pause = (ms) => new Promise((done) => { setTimeout(done, ms); }) }) {
  const start = now();
  for (let timeoutMs = FIRST_TRY_MS; ; timeoutMs = NEXT_TRY_MS) {
    try {
      const health = await ask(timeoutMs);
      if (health?.ok) return 'online';
    } catch (error) {
      if (!mayBeWaking(error)) return 'offline';
    }
    if (!hosted || now() - start > GIVE_UP_MS) return 'offline';
    onWaking();
    await pause(PAUSE_MS);
  }
}

/** The words for each state. `hint` starts the sentence "… sign in from the header pill to …". */
export function describeServer(status, hosted) {
  const texts = {
    checking: ['Checking server…', 'One moment'],
    waking: ['The server is waking up…', 'This takes about a minute'],
    online: ['Server connected', 'PostgreSQL sync available'],
    failing: ['Server problem', 'Could not load your account'],
    offline: ['Local mode (offline)', hosted ? 'The server is not answering' : 'Start apps/server on port 3001 to sync'],
  };
  const hints = {
    failing: 'The server has a problem right now. When it is fixed,',
    offline: 'The server is not answering right now. When it is back,',
  };
  const [title, detail] = texts[status];
  if (!hosted) return { title, detail, hint: 'Start apps/server + PostgreSQL and' };
  return { title, detail, hint: hints[status] || 'The server is waking up, which takes about a minute. Then' };
}
