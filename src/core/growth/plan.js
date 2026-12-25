// The plan of a route says which of its queries run, which repeat and which replace each other. It is a list of
// { step }, { loop, body, path, line } and { either: [sides] }. With `fails`, the second side only runs when the first goes wrong.

/** The numbers of all queries in a plan, whichever loop or choice they are in. */
export const stepsIn = (plan) => plan.flatMap((node) => (node.step !== undefined ? [node.step] : (node.either || [node.body]).flatMap(stepsIn)));

/** Every table that a query mentions, however deep. */
export function tablesOf(query, found = new Set()) {
  const include = (items) => items.forEach((item) => { found.add(item.table); include(item.include); });
  const filters = (nodes) => { for (const node of nodes) if (node) { filters(node.all || node.any || (node.not ? [node.not] : [])); for (const inner of [node.exists, node.sub, node.query]) if (inner) tablesOf(inner, found); } };
  for (const item of query.relations) { if (item.table) found.add(item.table); if (item.query) tablesOf(item.query, found); }
  for (const item of query.subs) tablesOf(item.query, found);
  include(query.include);
  filters(query.filter);
  return found;
}

/** Every loop in a plan, the outer ones first. */
export const loopsIn = (plan) => plan.flatMap((node) => (node.loop ? [node, ...loopsIn(node.body)] : (node.either || []).flatMap(loopsIn)));

/** One side or another as a piece of a plan. Sides without queries are left out, unless they show that the other one only runs after a failure. */
export function choice(sides, fails = false) {
  const found = sides.filter((side) => side.length);
  if (fails && sides[1].length) return [{ either: sides, fails }];
  return found.length > 1 ? [{ either: found }] : found[0] || [];
}

/** Takes out queries that do not matter and the empty loops and choices they leave behind. */
export function prune(plan, kept) {
  return plan.flatMap((node) => {
    if (node.step !== undefined) return kept.has(node.step) ? [node] : [];
    if (node.either) return choice(node.either.map((side) => prune(side, kept)), node.fails);
    const body = prune(node.body, kept);
    return body.length ? [{ ...node, body }] : [];
  });
}
