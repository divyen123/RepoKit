import { form } from './form.js';
import { contains, coreOf, find, findIn, isControl, isShell, mainOf, moveTo, partName, place, setAttrs, setTag, takeOut, unitOf, unwrap } from './tree.js';

// Finds parts that lie in the wrong place on a new page, and how to put them right. A problem is { id, group, kind, ids, title, detail, fixes, isQuiet }.
// `ids` are all parts that belong to it, the one to move first. A fix is { text, run(tree) }. `isQuiet` is for things that are normal while
// a page is being made, such as a heading that nothing follows yet: they are listed, but nobody is stopped for them.

const isNode = (item) => typeof item !== 'string';
const isHeading = (node) => /^h[1-6]$/.test(node.tag), level = (node) => Number(node.tag[1]);
const isSubmit = (node) => node.attrs.type === 'submit' && /^(?:button|input)$/.test(node.tag);
const isField = (node) => isControl(node) && !/^(?:submit|button|reset|image|hidden)$/.test(node.attrs.type);
const isCard = (node) => node.group === 'Cards' || node.name === 'Card' || node.tag === 'article';
/** The top or the end of the page, not the head of a card. */
const isPagePart = (item, tag) => item.node.tag === tag && (item.path.length === 1 || item.node.group === 'Sections');

/** Every element with what is around it, in reading order. */
function listOf(tree) {
  const list = [], walk = (node, path) => { list.push({ node, path }); for (const child of node.children) if (isNode(child)) walk(child, [...path, node]); };
  for (const child of tree.children) if (isNode(child)) walk(child, [tree]);
  return list;
}
const isIn = (item, test) => item.path.some(test), nameIn = (tree, id) => { const found = find(tree, id); return found ? partName(found.node) : 'the part'; };
/** Moves a part behind another one. */
const moveBehind = (tree, id, other) => { const at = find(tree, unitOf(tree, other)); return at?.parent ? moveTo(tree, unitOf(tree, id), { parent: at.parent.id, index: at.index + 1 }) : tree; };
/** Puts a form around the parts of a box that need one: from the first of them to the last. */
function putInForm(tree, homeId, ids) {
  const home = find(tree, homeId)?.node;
  if (!home) return tree;
  const spots = home.children.map((child, i) => (isNode(child) && ids.some((id) => contains(child, id)) ? i : -1)).filter((i) => i >= 0), from = Math.min(...spots), around = form([]), moved = home.children.slice(from, Math.max(...spots) + 1).filter(isNode);
  return moved.reduce((next, node, i) => moveTo(next, node.id, { parent: around.id, index: i }), place(tree, { parent: home.id, index: from }, around));
}

export function misplaced(tree) {
  const list = listOf(tree), found = [], main = mainOf(tree), say = (kind, ids, title, detail, fixes, more) => found.push({ id: `place ${kind} ${ids[0]}`, group: 'place', kind, ids, title, detail, fixes, ...more });
  const remove = (id, text = 'Remove it') => ({ text, run: (now) => takeOut(now, unitOf(now, id)) });

  for (const [tag, where, spot] of [['header', 'at the top', 0], ['footer', 'at the end', tree.children.length - 1]]) {
    const [first, ...more] = list.filter((item) => isPagePart(item, tag)), at = first && find(tree, unitOf(tree, first.node.id));
    if (at && (at.parent.id !== tree.id || at.index !== spot)) {
      const beyond = at.parent.id === tree.id ? tree.children.filter((child, i) => (tag === 'header' ? i < at.index : i > at.index)).map(({ id }) => id) : [];
      say(tag, [first.node.id, ...beyond], `The ${tag} is not ${where}`, tag === 'header' ? 'People look for it there first.' : 'Everything below it is easily missed.', [{ text: `Move it ${tag === 'header' ? 'to the top' : 'to the end'}`, run: (now) => moveTo(now, unitOf(now, first.node.id), { parent: now.id, index: tag === 'header' ? 0 : now.children.length }) }]);
    }
    for (const { node } of more) say('twice', [node.id, first.node.id], `The page has two ${tag}s`, 'One is enough.', [remove(node.id, 'Remove this one')]);
  }

  // The headings of the content. A logo in the header does not count.
  const headings = list.filter((item) => isHeading(item.node) && !isIn(item, ({ tag }) => /^(?:header|footer|nav|aside)$/.test(tag))), [title, ...titles] = headings.filter(({ node }) => node.tag === 'h1');
  for (const { node } of titles) say('titles', [node.id, title.node.id], 'The page has two main titles', `The first one is ${partName(title.node)}. Search engines and screen readers expect one.`, [{ text: 'Make it a smaller heading', run: (now) => setTag(now, node.id, 'h2') }]);
  if (title && headings[0] !== title) say('late', [title.node.id, headings[0].node.id], 'The main title comes after another heading', `${partName(headings[0].node)} stands above it.`, [{ text: 'Make it a smaller heading', run: (now) => setTag(now, title.node.id, 'h2') }]);
  headings.forEach(({ node }, i) => { const above = headings[i - 1]?.node; if (above && level(node) > level(above) + 1) say('level', [node.id], 'A heading of the size between is missing', `After a heading of level ${level(above)} comes level ${level(above) + 1}. This one is level ${level(node)}.`, [{ text: `Make it level ${level(above) + 1}`, run: (now) => setTag(now, node.id, `h${level(above) + 1}`) }], { isQuiet: true }); });

  // Forms, their fields and the button that sends them.
  const loose = list.filter((item) => (isField(item.node) || isSubmit(item.node)) && !isIn(item, ({ tag }) => /^(?:form|header|footer)$/.test(tag)));
  for (const [home, items] of Map.groupBy(loose, ({ path }) => path.findLast((node, i) => isCard(node) || path[i - 1] === main)?.id)) {
    const ids = items.map(({ node }) => node.id), send = items.find(({ node }) => isSubmit(node)), fixes = [{ text: `Put a form around ${ids.length > 1 ? 'them' : 'it'}`, run: (now) => putInForm(now, home, ids) }];
    if (send) say('submit', [send.node.id, ...ids.filter((id) => id !== send.node.id)], 'This button sends a form, but it is not in one', 'Pressing it would do nothing.', [...fixes, { text: 'Make it a normal button', run: (now) => setAttrs(now, send.node.id, { type: 'button' }) }]);
    else say('field', ids, ids.length > 1 ? `${ids.length} fields are not in a form` : 'This field is not in a form', 'Then Enter does not send it, and browsers do not offer to fill it in.', fixes, { isQuiet: true });
  }
  for (const { node } of list.filter((item) => item.node.tag === 'form')) {
    const inner = listOf(node), at = inner.findIndex((item) => isSubmit(item.node)), late = at >= 0 && inner.slice(at + 1).filter((item) => isField(item.node));
    if (late?.length) say('order', [late[0].node.id, inner[at].node.id], 'This field comes after the button that sends the form', 'People press the button before they see it.', [{ text: 'Move the button below it', run: (now) => { const kid = node.children.find((child) => isNode(child) && contains(child, late.at(-1).node.id)); return moveBehind(now, inner[at].node.id, kid.id); } }]);
    for (const item of inner.filter((other) => other.node.tag === 'form')) say('forms', [item.node.id, node.id], 'A form lies in another form', 'Browsers leave the inner one out.', [{ text: 'Move it out', run: (now) => moveBehind(now, item.node.id, node.id) }]);
  }

  for (const item of list) {
    const { node, path } = item, home = path.at(-1), outer = isCard(node) && path.findLast(isCard);
    if (outer) say('cards', [node.id, outer.id], 'A card lies in a card', 'Boxes in boxes make it hard to see what belongs together.', [{ text: 'Move it out', run: (now) => moveBehind(now, node.id, outer.id) }, ...(node.box && node.name === 'Card' ? [{ text: 'Take the inner card away', run: (now) => unwrap(now, node.id) }] : [])]);
    if (node.box && !node.children.length && !node.isAuto && node !== main) say('empty', [node.id], `This ${node.name?.toLowerCase() || 'box'} is empty`, 'It would leave a gap on the page.', [remove(node.id)], { isQuiet: true });
    if (!home.box || home.box === 'row' || isShell(home)) continue;
    const kids = home.children.filter(isNode), at = kids.indexOf(node), next = kids[at + 1];
    if (isHeading(node) && !next && home.box === 'column' && kids.length > 0) say('alone', [node.id], 'Nothing stands below this heading', `${nameIn(tree, home.id)} ends with it.`, [], { isQuiet: true });
    if (node.tag === 'hr' && (!at || !next || coreOf(next).tag === 'hr')) say('line', [node.id], 'This divider separates nothing', at ? (next ? 'Another one follows.' : 'Nothing comes after it.') : 'Nothing comes before it.', [remove(node.id)], { isQuiet: true });
    const below = node.tag === 'button' && !kids.slice(0, at).some((kid) => findIn(kid, isHeading)) && kids.slice(at + 1).find((kid) => isHeading(coreOf(kid)));
    if (below) say('early', [node.id, below.id], 'This button stands above the title', 'People read the title first, and only then know what the button is for.', [{ text: 'Move it below', run: (now) => { const kid = kids[kids.indexOf(below) + 1]; return moveBehind(now, node.id, kid && coreOf(kid).tag === 'p' ? kid.id : below.id); } }], { isQuiet: true });
  }
  return found;
}

const ABOUT = { header: ['It belongs at the top of the page', 'It would stand above the header'], footer: ['It belongs at the end of the page', 'It would stand below the footer'] };
/** What would be wrong if a part was put here, or null. `after` is the page as it would be then. */
export function warningFor(before, after, id) {
  if (after === before) return null;
  const known = new Set(misplaced(before).map((problem) => problem.id)), next = misplaced(after).find((problem) => !problem.isQuiet && !known.has(problem.id)), about = next && ABOUT[next.kind];
  return next ? (about ? about[find(after, id) && contains(find(after, id).node, next.ids[0]) ? 0 : 1] : next.title) : null;
}
