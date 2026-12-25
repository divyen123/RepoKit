import { SERVER } from './switchOff.js';

// The findings of Outage Lab in plain words, and the list of fixes that can be copied.

/** For each way a failure ends: a title, what happens, and how to fix it when the user is not told. */
const ENDS = {
  empty: ['The error is caught and dropped', 'This block handles the failure, but it tells the user nothing.', 'Set an error message here and show it on the screen.'],
  logged: ['The error only goes to the log', 'Nobody sees it without the developer tools or the server log.', 'Keep the log, and also set an error message that the screen shows.'],
  replaced: ['A normal value replaces the error', 'The code gives back an empty or default value, so it looks as if there were no data.', 'Pass the error on instead, and show a message on the screen.'],
  quiet: ['The failure is noticed, but not told', 'The code checks for the failure and then only stops or skips a step.', 'Set an error message where the check fails.'],
  unshown: ['The error is stored, but never shown', 'The code sets {name}, but nothing on the screen reads it.', 'Show {name} on the screen.'],
  unchecked: ['The reply is never checked', 'An error reply does not throw, so the code uses it as if it were data.', 'Check the reply (such as res.ok) before you use it, and show a message when it failed.'],
  ignored: ['The returned error is never read', 'This call gives back an error next to the data, and the code never looks at it.', 'Read the error from the result and handle it.'],
  floating: ['Nothing waits for this call', 'The code goes on as if it had worked.', 'Await the call inside try/catch and set an error message.'],
  uncaught: ['Nothing catches this error', 'The error ends up in the console, and the screen stays as it was.', 'Put the call in try/catch and set an error message.'],
  query: ['The screen ignores the error of {name}', 'The hook knows that the request failed, but the screen never looks at it.', 'Read the error from {name} and show a message.'],
  blank: ['The screen goes blank', 'An error while drawing removes everything from the screen, and nothing catches it.', 'Check for the error before you use the data, or add an error boundary.'],
  server: ['The server hides the failure', 'The route answers as if nothing had happened, so the screen cannot know.', 'Send an error status such as 500 from the route.'],
  waiting: ['The server never answers', 'The route handles the failure but sends no reply, so the screen keeps waiting.', 'Send an error reply here.'],
  message: ['The screen shows an error message', 'The failure is stored in a message that the screen shows.'],
  toast: ['A pop-up tells the user', 'The code opens a message on top of the screen.'],
  page: ['The screen shows that it failed', 'Something else is drawn when the request fails.'],
  boundary: ['An error boundary takes over', 'The error is caught while drawing, and a message takes the place of the screen.'],
  errorPage: ['The framework shows its error page', 'It is clear that something failed, but the page is a general one.'],
  console: ['The tool prints the error', 'The person who runs it can read what went wrong.'],
  crash: ['The tool stops with the error', 'The person who runs it sees that it failed.'],
  handed: ['The error goes to {name}', 'That code could not be followed, so check by hand whether it tells the user.'],
  long: ['This code is too long to follow', 'Check by hand whether the user is told.'],
  client: ['It depends on {name}', 'It is not known whether it throws when a request fails.'],
  component: ['This file type is not followed yet', 'Vue and Svelte files make the request, but only the call was read.'],
  address: ['The address could not be read', 'This request probably goes here, but its address is only known when the app runs.'],
};
const ROUTES = {
  down: ['The server is off', 'No request gets an answer.'],
  reply: ['Answers with an error', 'The browser can see that the request failed.'],
  soft: ['Answers with an error, but with status 200', 'Code that only checks the status thinks that the request worked.'],
  crash: ['The whole server stops', 'Nothing catches this error, so the server process ends and no other request gets an answer.'],
  hang: ['Never answers', 'The failure is handled, but no reply is sent, so the browser keeps waiting.'],
  hidden: ['Answers as if nothing had happened', 'The browser gets a normal answer, so no screen can tell the user.'],
  works: ['Keeps working', 'The route does without it.'],
};
export const STATE_TEXT = { hides: 'Hides the failure', unsure: 'Not sure', shows: 'Tells the user', fine: 'Not affected' };

const fill = (text, name) => text?.replaceAll('{name}', name ? `“${name}”` : 'other code');

export function explainEnd({ why, name }) {
  const [title, text, fix = ''] = ENDS[why] || ENDS.long;
  return { title: fill(title, name), text: fill(text, name), fix: fill(fix, name) };
}
export function explainRoute({ how, status }) {
  const [title, text] = ROUTES[how];
  return { title: status && how === 'reply' ? `${title} (${status})` : title, text };
}

export const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** The detail tells two parts with the same name apart, such as two connections to PostgreSQL. */
export const nameOfPart = ({ name, detail }) => (detail ? `${name} (${detail})` : name);
/** Part names for the middle of a sentence. */
export const namesOf = (parts) => parts.map((part) => (part.id === SERVER ? 'the server' : nameOfPart(part)));
export const listNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** How a failure travels from a part to a screen, step by step. */
export function explainWay(map, state, found) {
  const route = map.routes.find(({ id }) => id === found.route), { how, path, line } = state.routes.get(found.route) || {};
  const steps = [{ text: `${nameOfPart(map.parts.find(({ id }) => id === found.part))} is off.` }], place = { path: found.path, line: found.line };
  if (!route) return [...steps, { text: 'The screen calls it directly.', ...place }];
  const code = `${route.method} ${route.address}`;
  if (how === 'down') return [...steps, { code, text: found.mode === 'gateway' ? 'gets the error page of the host.' : 'gets no answer.', ...place }];
  const answer = explainRoute(state.routes.get(found.route)).title;
  return [...steps, { code, text: `${answer[0].toLowerCase()}${answer.slice(1)}.`, path: path || route.path, line: line || route.line }, { text: 'The screen sends this request.', ...place }];
}

/** What would happen without a part, shown before anyone switches it off. */
export function preview({ counts }) {
  if (counts.hides) return { isBad: true, text: `${plural(counts.hides, 'screen')} would hide it` };
  if (counts.shows) return { isBad: false, text: 'The user would be told' };
  return { isBad: false, text: counts.unsure ? `${plural(counts.unsure, 'screen')} not sure` : 'No screen needs it' };
}

/** One line on what the current switches do. */
export function summarize(map, off, { counts }) {
  const names = namesOf(map.parts.filter(({ id }) => off.includes(id)));
  if (!names.length) return 'Everything is on.';
  const start = `With ${listNames(names)} off`, broken = counts.hides + counts.unsure + counts.shows;
  if (!broken) return `${start}, no screen is affected.`;
  const parts = [[counts.hides, 'hides it', 'hide it'], [counts.shows, 'tells the user', 'tell the user'], [counts.unsure, 'could not be judged', 'could not be judged']]
    .filter(([count]) => count).map(([count, one, many], i) => `${i ? count : plural(count, 'screen')} ${count === 1 ? one : many}`);
  return `${start}, ${listNames(parts)}.`;
}

/** The places in the code where a failure is hidden, each once, with the screens and requests that end there. */
export function findProblems(map, { screens }, verdict = 'hides') {
  const places = new Map();
  for (const { id, name } of map.screens) for (const found of screens.get(id).cases) for (const end of found.ends) {
    if (end.verdict !== verdict) continue;
    const key = `${end.path}:${end.line}${end.why}`;
    if (!places.has(key)) places.set(key, { key, end, screens: new Map(), requests: new Map() });
    places.get(key).screens.set(id, name);
    places.get(key).requests.set(found.id, found);
  }
  return [...places.values()].sort((a, b) => b.screens.size - a.screens.size || a.end.path.localeCompare(b.end.path) || a.end.line - b.end.line);
}

/** The hidden failures as a Markdown checklist. The same place is listed once, with every request that ends there. */
export function fixList(map, off, state, project = '') {
  const names = namesOf(map.parts.filter(({ id }) => off.includes(id)));
  const lines = [`# Hidden failures${project ? ` in ${project}` : ''}`, '', `These screens do not tell the user when ${listNames(names)} ${names.length > 1 ? 'are' : 'is'} down.`];
  const problems = findProblems(map, state);
  for (const names of new Set(problems.map((problem) => listNames([...problem.screens.values()])))) {
    lines.push('', `## ${names}`, '');
    for (const { end, screens, requests } of problems) {
      if (listNames([...screens.values()]) !== names) continue;
      const { title, fix } = explainEnd(end);
      lines.push(`- [ ] **${end.path}:${end.line}**: ${title}. ${fix} Affects ${listNames([...requests.values()].map(({ label, path, line }) => `\`${label}\` (${path}:${line})`))}.`);
    }
  }
  return `${lines.join('\n')}\n`;
}
