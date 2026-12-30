// What happens on the map when parts are switched off. It runs in the page on every click, so it only reads the map.

export const SERVER = 'server';
const WEIGHT = { shows: 1, unsure: 2, hides: 3 };
/** How a route can answer, from quiet to clear. A clear error wins over a quiet one. */
export const ORDER = ['works', 'hidden', 'hang', 'soft', 'crash', 'reply'];
/** How a request fails for each way its route can fail. A route that crashes gives no answer. */
const MODE = { reply: 'reply', soft: 'soft', crash: 'silence' };

const GENERIC = /^(?:\+?(?:index|page|layout|route|server)|default|screen|view)$/i;
/** A short name for a file. One such as `index.jsx` says little, so it gets its folder too. */
export function nameOfFile(path) {
  const parts = path.split('/'), name = parts.pop().replace(/\.[^.]+$/, ''), folder = parts.filter((part) => !/^[(@]/.test(part)).at(-1);
  return GENERIC.test(name) && folder ? `${folder}/${name}` : name;
}

const worst = (ends) => ends.reduce((most, { verdict }) => Math.max(most, WEIGHT[verdict]), 0);

/** Every screen that a request matters to: those that send it and those that show how it ended. */
export const screensOf = ({ screens, ends }) => new Set([...screens, ...Object.values(ends).flat().flatMap((end) => end.screens)]);

/** The parts that a screen cannot do without. */
export function needsOf(map, screen) {
  const found = new Set(), breaks = new Map(map.routes.map((route) => [route.id, route.breaks]));
  for (const request of map.requests) {
    if (!screensOf(request).has(screen)) continue;
    found.add(SERVER);
    for (const route of request.routes) for (const [part, { how }] of Object.entries(breaks.get(route) || {})) if (how !== 'works') found.add(part);
  }
  for (const { part, ends } of map.direct) if (ends.some((end) => end.screens.includes(screen))) found.add(part);
  return map.parts.filter(({ id }) => found.has(id));
}

/** `off` is a list of part ids. Gives each route its state (or null) and each screen its state and what leads to it. */
export function switchOff(map, off) {
  const isOff = new Set(off), isDown = isOff.has(SERVER);
  const routes = new Map(map.routes.map((route) => {
    const broken = Object.entries(route.breaks).filter(([part]) => isOff.has(part)).map(([part, state]) => ({ part, ...state }));
    const [state = null] = broken.sort((a, b) => ORDER.indexOf(b.how) - ORDER.indexOf(a.how));
    return [route.id, isDown ? { how: 'down', part: SERVER } : state];
  }));
  const screens = new Map(map.screens.map(({ id }) => [id, { state: 'fine', cases: [] }]));

  /** One request on one screen: how it ends there, with the worst first. */
  function add(id, found) {
    const screen = screens.get(id);
    if (!screen || !found.ends.length) return;
    screen.cases.push({ ...found, ends: [...found.ends].sort((a, b) => WEIGHT[b.verdict] - WEIGHT[a.verdict]) });
  }
  function addEnds(ends, found) {
    for (const id of new Set(ends.flatMap((end) => end.screens))) add(id, { ...found, ends: ends.filter((end) => end.screens.includes(id)) });
  }

  for (const request of map.requests) {
    const { id, label, path, line } = request, from = { id, label, path, line };
    if (isDown) {
      // Without a server there is either no answer or the error page of the host. The worse one counts.
      const [mode, ends] = ['silence', 'gateway'].map((way) => [way, request.ends[way] || []]).sort((a, b) => worst(b[1]) - worst(a[1]))[0];
      addEnds(ends, { ...from, mode, part: SERVER, route: request.routes[0] || null });
      continue;
    }
    for (const route of request.routes) {
      const state = routes.get(route);
      if (!state || state.how === 'works') continue;
      const found = { ...from, route, part: state.part, mode: MODE[state.how] || state.how };
      if (MODE[state.how]) { addEnds(request.ends[MODE[state.how]] || [], found); continue; }
      const { path: file, line: start, to } = state;
      for (const screen of request.screens) add(screen, { ...found, ends: [{ verdict: 'hides', why: state.how === 'hang' ? 'waiting' : 'server', path: file, line: start, to }] });
    }
  }
  for (const { part, path, line, ends } of map.direct) if (isOff.has(part)) addEnds(ends, { id: `${part} ${path}:${line}`, label: part, path, line, part, route: null, mode: 'silence' });

  for (const screen of screens.values()) {
    screen.cases.sort((a, b) => worst(b.ends) - worst(a.ends));
    screen.state = ['fine', 'shows', 'unsure', 'hides'][Math.max(0, ...screen.cases.map(({ ends }) => worst(ends)))];
  }
  const states = [...screens.values()].map(({ state }) => state), count = (state) => states.filter((s) => s === state).length;
  return { routes, screens, counts: { routes: [...routes.values()].filter((state) => state && state.how !== 'works').length,
    hides: count('hides'), unsure: count('unsure'), shows: count('shows'), fine: count('fine') } };
}

/** Try one switch at a time. Restoring the server can uncover a second failure on the same route. */
export function recoveryOptions(map, off, current = switchOff(map, off)) {
  const parts = map.parts.filter(({ id }) => off.includes(id));
  if (parts.length < 2 || current.counts.fine === map.screens.length) return [];
  return parts.map((part) => {
    const next = switchOff(map, off.filter((id) => id !== part.id));
    const restored = [], affected = [];
    for (const screen of map.screens) {
      if (next.screens.get(screen.id).state !== 'fine') affected.push(screen);
      else if (current.screens.get(screen.id).state !== 'fine') restored.push(screen);
    }
    return { part, restored, affected };
  }).sort((a, b) => b.restored.length - a.restored.length || a.affected.length - b.affected.length);
}
