// Slows down password guessing: after five wrong passwords in a row, an email address has to wait 15 minutes.
// It counts per email address because visitors can change or make up their network address. The counts are kept
// in memory, so a restart clears them. A free server only sleeps after 15 quiet minutes, when they are over anyway.
const MAX_WRONG = 5;
const WAIT_MINUTES = 15;
const MAX_EMAILS = 100_000; // so made-up email addresses can't fill the memory

export function createSignInLimit() {
  const counts = new Map(); // email → { wrong, until }, the oldest first

  /** The reply for an email address that has to wait, or null if it may try. */
  function refusal(email) {
    const { wrong, until } = counts.get(email) || { wrong: 0, until: 0 };
    const waitMs = until - Date.now();
    if (wrong < MAX_WRONG || waitMs <= 0) return null;
    const minutes = Math.ceil(waitMs / 60_000);
    return {
      status: 429,
      error: `Too many wrong passwords for this email. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      retryAfter: Math.ceil(waitMs / 1000),
    };
  }

  /** Counts a wrong password and returns the reply for it. */
  function countWrong(email) {
    const now = Date.now();
    for (const [oldest, { until }] of counts) {
      if (until > now && counts.size < MAX_EMAILS) break;
      counts.delete(oldest);
    }
    const wrong = (counts.get(email)?.wrong || 0) + 1;
    counts.delete(email); // added again at the end, so the oldest stays first
    counts.set(email, { wrong, until: now + WAIT_MINUTES * 60_000 });

    const left = MAX_WRONG - wrong;
    const warning = left <= 2 ? ` ${left} ${left === 1 ? 'try' : 'tries'} left before a ${WAIT_MINUTES}-minute wait.` : '';
    return refusal(email) || { status: 401, error: `Invalid email or password.${warning}` };
  }

  return { refusal, countWrong, clear: (email) => counts.delete(email) };
}
