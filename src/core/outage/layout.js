import { nameOfFile, needsOf, screensOf, SERVER } from './switchOff.js';

// Where everything stands on the map: parts on the left, API routes grouped by file in the middle, screens on the
// right. The order never depends on the switches, so nothing jumps when one is used.

const WIDE = { part: { x: 0, width: 224, height: 68 }, routes: { x: 354, width: 236, height: 62 }, screen: { x: 720, width: 232, height: 68 } };
/** A phone has no room for the routes, so there each part is joined to the screens that need it. */
const NARROW = { part: { x: 0, width: 178, height: 60 }, screen: { x: 234, width: 186, height: 60 } };
const GAP = 16, LIGHTS_IN_ROW = 14, LIGHT_ROW = 14, ROUTE_ROW = 24;
const WEIGHT = { fine: 0, shows: 1, unsure: 2, hides: 3 };

/** The routes of the project by file. Those of a server outside the project come last, in a group of their own. */
export function groupRoutes(map) {
  const groups = new Map();
  for (const route of map.routes) {
    if (!groups.has(route.path)) groups.set(route.path, { id: `routes:${route.path}`, path: route.path, name: route.path ? nameOfFile(route.path) : 'Another server', routes: [] });
    groups.get(route.path).routes.push(route);
  }
  return [...groups.values()].sort((a, b) => !a.path - !b.path || a.path.localeCompare(b.path));
}

const groupsByRoute = (groups) => new Map(groups.flatMap((group) => group.routes.map((route) => [route.id, group.id])));

/** What one part, route file or screen has to do with, itself included. */
export function relatedTo(map, groups, id) {
  const groupOf = groupsByRoute(groups), found = new Set([id]);
  const senders = map.requests.map((request) => ({ groups: request.routes.map((route) => groupOf.get(route)), screens: screensOf(request) }));
  const group = groups.find((other) => other.id === id);
  if (group) {
    for (const part of [SERVER, ...group.routes.flatMap((route) => Object.keys(route.breaks))]) found.add(part);
    for (const sender of senders) if (sender.groups.includes(id)) for (const screen of sender.screens) found.add(screen);
  } else if (map.screens.some((screen) => screen.id === id)) {
    for (const part of needsOf(map, id)) found.add(part.id);
    for (const sender of senders) if (sender.screens.has(id)) for (const other of sender.groups) found.add(other);
  } else {
    for (const other of groups) if (id === SERVER || other.routes.some((route) => route.breaks[id])) found.add(other.id);
    for (const screen of map.screens) if (needsOf(map, screen.id).some((part) => part.id === id)) found.add(screen.id);
  }
  return found;
}

/** Every connection on the map, whatever is switched off. */
function wiresOf(map, groups, isNarrow) {
  const wires = new Map(), groupOf = groupsByRoute(groups);
  const add = (from, to) => wires.set(`${from}→${to}`, { id: `${from}→${to}`, from, to });
  if (isNarrow) {
    for (const screen of map.screens) for (const part of needsOf(map, screen.id)) add(part.id, screen.id);
    return [...wires.values()];
  }
  for (const { id, routes } of groups) for (const route of routes) {
    add(SERVER, id);
    for (const part of Object.keys(route.breaks)) add(part, id);
  }
  for (const request of map.requests) for (const route of request.routes) for (const screen of screensOf(request)) add(groupOf.get(route), screen);
  for (const { part, ends } of map.direct) for (const screen of ends.flatMap((end) => end.screens)) add(part, screen);
  return [...wires.values()];
}

/** Puts connected things at a similar height, which keeps most lines from crossing. */
function order(items, wires, places, side, other) {
  const middle = (id) => {
    const found = wires.filter((wire) => wire[side] === id && places.has(wire[other])).map((wire) => places.get(wire[other]));
    return found.length ? found.reduce((sum, place) => sum + place, 0) / found.length : Infinity;
  };
  const ranks = new Map(items.map((item) => [item.id, middle(item.id)]));
  return [...items].sort((a, b) => (ranks.get(a.id) === ranks.get(b.id) ? 0 : ranks.get(a.id) - ranks.get(b.id)));
}
const placesOf = (items) => new Map(items.map((item, i) => [item.id, i]));

function heightOf(group, isOpen) {
  return WIDE.routes.height + (isOpen ? group.routes.length * ROUTE_ROW + 6 : Math.ceil(group.routes.length / LIGHTS_IN_ROW) * LIGHT_ROW);
}

/** The state of each wire: null while nothing goes wrong on it. */
function stateOf(wire, state, off, groupOf) {
  if (state.screens.has(wire.to)) {
    const cases = state.screens.get(wire.to).cases.filter((found) => found.part === wire.from || groupOf.get(found.route) === wire.from);
    const ends = cases.flatMap((found) => found.ends);
    return ends.length ? ends.reduce((worst, { verdict }) => (WEIGHT[verdict] > WEIGHT[worst] ? verdict : worst), 'fine') : null;
  }
  return off.includes(wire.from) ? 'down' : null;
}

/** `open` lists the route files that show their addresses, and `onlyBroken` leaves out what still works. */
export function layoutMap(map, { state, off = [], open = [], onlyBroken = false, isNarrow = false }) {
  const all = isNarrow ? [] : groupRoutes(map), groupOf = groupsByRoute(all), size = isNarrow ? NARROW : WIDE;
  const lines = wiresOf(map, all, isNarrow).map((wire) => ({ ...wire, state: stateOf(wire, state, off, groupOf) }));
  const isShown = onlyBroken && off.length ? new Set([...off, ...lines.filter((wire) => wire.state).flatMap((wire) => [wire.from, wire.to])]) : null;
  const keep = (items) => (isShown ? items.filter(({ id }) => isShown.has(id)) : items);
  const wires = isShown ? lines.filter((wire) => isShown.has(wire.from) && isShown.has(wire.to)) : lines;

  const parts = keep(map.parts.filter((part) => part.isLinked));
  let groups = order(keep(all), wires.filter((wire) => wire.from !== SERVER), placesOf(parts), 'to', 'from');
  const screens = order(keep(map.screens), wires, placesOf(isNarrow ? parts : groups), 'to', 'from');
  groups = order(groups, wires.filter((wire) => wire.from !== SERVER), new Map([...placesOf(parts), ...placesOf(screens)]), 'to', 'from');

  const columns = [['part', parts], ['routes', groups], ['screen', screens]].map(([type, items]) => {
    const heights = items.map((item) => (type === 'routes' ? heightOf(item, open.includes(item.id)) : size[type].height));
    return { type, items, heights, total: heights.reduce((sum, height) => sum + height + GAP, -GAP) };
  });
  const tallest = Math.max(...columns.map(({ total }) => total));
  const nodes = columns.flatMap(({ type, items, heights, total }) => {
    let y = (tallest - total) / 2;
    return items.map((item, i) => {
      const node = { id: item.id, type, x: size[type].x, y, width: size[type].width, height: heights[i], item };
      y += heights[i] + GAP;
      return node;
    });
  });
  return { nodes, wires };
}
