import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { basicsOf, boxesOf, kitFor, sectionsOf, STARTS } from '../src/core/page/blocks.js';
import { contrast, inkFor } from '../src/core/page/contrast.js';
import { form } from '../src/core/page/form.js';
import { misplaced, warningFor } from '../src/core/page/misplaced.js';
import { shortSelector } from '../src/core/page/names.js';
import { box, coreOf, element, emptyPage, find, findIn, mainOf, place, section, textIn, toHtml } from '../src/core/page/tree.js';

const title = (words, level = 1) => element(`h${level}`, {}, [words]), text = (words) => element('p', {}, [words]), field = (name) => element('input', { type: 'text', name }), send = () => element('button', { type: 'submit' }, ['Send']);
const card = (...parts) => box('column', parts, { name: 'Card', group: 'Cards' });
/** A page with these parts below each other, each { header, main, footer } a list. */
const pageOf = ({ above = [], main = [], below = [] }) => { const tree = emptyPage(), body = mainOf(tree); return { ...tree, children: [...above, { ...body, children: main.map((part) => (part.tag === 'section' ? part : section([part]))) }, ...below] }; };
const loud = (tree) => misplaced(tree).filter(({ isQuiet }) => !isQuiet).map(({ kind }) => kind), quiet = (tree) => misplaced(tree).filter(({ isQuiet }) => isQuiet).map(({ kind }) => kind);
/** The page after the first fix that is offered for a problem. */
const fixed = (tree, kind) => misplaced(tree).find((problem) => problem.kind === kind).fixes[0].run(tree);

describe('parts in the wrong place', () => {
  it('leaves a good page alone', () => {
    const tree = pageOf({ above: [element('header', {}, [title('Shop')])], main: [section([title('Boats'), text('For a day.')]), section([title('Prices', 2), text('From 20.'), form([field('name'), send()])])], below: [element('footer', {}, ['Pier 4'])] });
    assert.deepEqual(misplaced(tree), []);
  });
  it('wants the header at the top and the footer at the end, once each', () => {
    const header = () => element('header', {}, ['Shop'], { group: 'Sections' }), footer = () => element('footer', {}, ['Pier 4'], { group: 'Sections' }), body = [section([title('Boats'), text('For a day.')])];
    assert.deepEqual(loud(pageOf({ main: body, below: [header()] })), ['header']);
    assert.deepEqual(loud(pageOf({ above: [footer()], main: body })), ['footer']);
    assert.deepEqual(loud(pageOf({ above: [header(), header()], main: body })), ['twice']);
    const right = fixed(pageOf({ main: body, below: [header()] }), 'header');
    assert.deepEqual([right.children.map(({ tag }) => tag), misplaced(right)], [['header', 'main'], []]);
    assert.deepEqual(misplaced(fixed(pageOf({ above: [header(), header()], main: body }), 'twice')), []);
    assert.deepEqual(loud(pageOf({ main: [section([card(element('header', {}, ['Boat']), title('Boats'), text('x'))])] })), [], 'the head of a card is not the header of the page');
  });
  it('wants one main title, before the other headings', () => {
    const two = pageOf({ main: [section([title('Boats'), text('x'), title('Rooms'), text('y')])] }), late = pageOf({ main: [section([title('Rooms', 2), text('x'), title('Boats'), text('y')])] });
    assert.deepEqual([loud(two), loud(late)], [['titles'], ['late']]);
    assert.deepEqual([misplaced(fixed(two, 'titles')), misplaced(fixed(late, 'late'))], [[], []]);
    assert.deepEqual(quiet(pageOf({ main: [section([title('Boats'), text('x'), title('Small', 4), text('y')])] })), ['level']);
  });
  it('knows where fields and their button belong', () => {
    const loose = pageOf({ main: [section([field('name'), send()])] }), late = pageOf({ main: [section([form([field('name'), send(), field('email')])])] });
    assert.deepEqual([loud(loose), loud(late)], [['submit'], ['order']]);
    const around = fixed(loose, 'submit'), made = findIn(around, ({ tag }) => tag === 'form');
    assert.deepEqual([made.children.map(({ tag }) => tag), misplaced(around)], [['input', 'button'], []]);
    assert.deepEqual(findIn(fixed(late, 'order'), ({ tag }) => tag === 'form').children.map(({ tag, attrs }) => attrs.name || tag), ['name', 'email', 'button']);
    assert.deepEqual(quiet(pageOf({ main: [section([field('name')])] })), ['field']);
    assert.deepEqual(loud(pageOf({ main: [section([form([field('name'), form([field('email')]), send()])])] })), ['forms']);
  });
  it('finds a card in a card, and quietly what is not finished yet', () => {
    const nested = pageOf({ main: [section([card(text('x'), card(text('y')))])] });
    assert.deepEqual(loud(nested), ['cards']);
    assert.deepEqual(loud(fixed(nested, 'cards')), []);
    assert.deepEqual(quiet(pageOf({ main: [section([title('Boats'), box('row')])] })), ['empty']);
    assert.deepEqual(quiet(pageOf({ main: [section([text('x'), title('Boats')])] })), ['alone']);
    assert.deepEqual(quiet(pageOf({ main: [section([text('x'), element('hr')])] })), ['line']);
    assert.deepEqual(quiet(pageOf({ main: [section([element('button', {}, ['Go']), title('Boats'), text('x')])] })), ['early']);
  });
  it('warns before a part is let go, but not about what was wrong before', () => {
    const before = pageOf({ main: [section([title('Boats'), text('x')])] }), home = mainOf(before).children[0], more = title('Rooms'), after = place(before, { parent: home.id, index: 2 }, more);
    assert.equal(warningFor(before, after, more.id), 'The page has two main titles');
    const words = text('y');
    assert.equal(warningFor(after, place(after, { parent: home.id, index: 3 }, words), words.id), null);
    assert.equal(warningFor(before, before, more.id), null);
    const header = element('header', {}, ['Shop'], { group: 'Sections' });
    assert.equal(warningFor(before, place(before, { parent: before.id, index: 1 }, header), header.id), 'It belongs at the top of the page');
  });
});

describe('words on a colour', () => {
  it('measures how well they can be read', () => {
    assert.equal(Math.round(contrast([0, 0, 0], [255, 255, 255])), 21);
    assert.equal(contrast([9, 9, 9], [9, 9, 9]), 1);
  });
  it('takes a colour of the page that can be read, or else white or a dark one', () => {
    assert.deepEqual(inkFor([255, 255, 255], [[230, 230, 230], [20, 40, 90]]), [20, 40, 90]);
    assert.deepEqual([inkFor([10, 10, 20]), inkFor([250, 250, 240], [[240, 240, 240]])], [[255, 255, 255], [17, 24, 39]]);
  });
});

describe('ready-made parts', () => {
  const part = (group, node, more = {}) => ({ group, node, name: '', count: 1, ink: [20, 20, 20], paper: null, behind: [255, 255, 255], ...more });
  const styleOf = (node) => coreOf(node).style;
  it('are there also for a page that has none of its own', () => {
    const kitOn = kitFor(), sections = sectionsOf(kitOn), all = [...boxesOf(kitOn), ...basicsOf(kitOn), ...sections].map((item) => item.slice(0, 4).find((value) => typeof value === 'function')());
    for (const node of all) assert.ok(toHtml(node).startsWith(`<${node.tag}`));
    const ids = sections.map(([id]) => id);
    for (const [, wanted] of STARTS) for (const id of wanted) assert.ok(ids.includes(id), id);
  });
  it('make whole pages with nothing in a wrong place', () => {
    const kitOn = kitFor(), sections = new Map(sectionsOf(kitOn).map(([id, , make, kind]) => [id, { make, kind }]));
    for (const [name, ids] of STARTS) {
      const tree = ids.reduce((now, id) => { const { make, kind } = sections.get(id), node = make(); return kind === 'page' ? place(now, { parent: now.id, index: node.tag === 'header' ? 0 : now.children.length }, node) : place(now, { parent: mainOf(now).id, index: mainOf(now).children.length }, node); }, emptyPage());
      assert.deepEqual(misplaced(tree).map(({ title: words }) => words), [], name);
    }
  });
  it('look like the parts of the page, with new words and without its data', () => {
    const own = element('button', { class: 'btn', 'data-rk-link': 'a:1:1', 'aria-label': 'Buy', title: 'Buy' }, [element('svg'), 'Buy now']), kit = kitFor({ parts: [part('Buttons', own, { paper: [0, 60, 200], ink: [255, 255, 255] })] })([255, 255, 255]), made = kit.button('Start');
    assert.deepEqual([made.attrs.class, made.attrs.type, made.attrs['aria-label'], made.attrs.title, made.children], ['btn', 'button', undefined, undefined, ['Start']]);
    assert.match(made.attrs['data-rk-link'], /^new /);
    assert.equal(own.children.length, 2, 'the one on the page stays as it is');
  });
  it('turn a link that looks like a button into one that can send a form', () => {
    const link = element('a', { class: 'btn', href: '/buy' }, ['Buy']), kit = kitFor({ parts: [part('Buttons', link, { paper: [0, 60, 200], ink: [255, 255, 255] })] })([255, 255, 255]);
    assert.deepEqual([kit.button('Go').tag, kit.button('Go').attrs.href, kit.button('Go', 'submit').tag, kit.button('Go', 'submit').attrs], ['a', '#', 'button', { type: 'submit', class: 'btn' }]);
  });
  it('drop what only fitted the old place', () => {
    const wide = element('button', {}, ['Pay now']), kit = kitFor({ parts: [part('Buttons', wide, { paper: [0, 60, 200], ink: [255, 255, 255], isWide: true, isTight: true, isApart: true })] })([255, 255, 255]);
    assert.deepEqual(styleOf(kit.button('Go')), { width: 'auto', padding: '10px 18px', margin: '0' });
    const faint = kitFor({ parts: [part('Texts', element('p', {}, ['Some words here']), { isBody: true, isFaint: true })] })([255, 255, 255]);
    assert.equal(styleOf(faint.text('x')).opacity, '1');
  });
  it('make two buttons beside each other equally high', () => {
    const blue = part('Buttons', element('button', { class: 'a' }, ['Buy']), { paper: [0, 60, 200], ink: [255, 255, 255], height: 40, canGrow: true, corners: '9px' }), grey = part('Buttons', element('button', { class: 'b' }, ['More']), { paper: [200, 200, 200], height: 34, canGrow: true });
    const sides = (parts) => kitFor({ parts })([255, 255, 255]).pair('One', 'Two').map((node) => styleOf(node)['align-self']);
    assert.deepEqual(sides([blue, grey]), ['stretch', 'stretch']);
    assert.deepEqual(sides([blue, { ...grey, height: 40 }]), [undefined, undefined]);
    assert.deepEqual(sides([blue, { ...grey, canGrow: false }]), ['stretch', undefined], 'one with a fixed height keeps it');
    const alone = kitFor({ parts: [blue] })([255, 255, 255]).quiet('Two');
    assert.deepEqual([alone.style['border-radius'], alone.style['min-height']], ['9px', '38px']);
  });
  it('never put words on a colour where nobody can read them', () => {
    const white = part('Titles', element('h2', { class: 'big' }, ['Hello']), { ink: [255, 255, 255], behind: [10, 10, 30] }), look = { ink: [255, 255, 255], paper: [10, 10, 30] }, kitOn = kitFor({ parts: [white], look });
    assert.equal(kitOn().heading('Hi').style.color, undefined, 'on the dark page it stays as it is');
    assert.equal(kitOn([255, 255, 255]).heading('Hi').style.color, '#111827');
    assert.equal(kitOn([255, 255, 255]).divider().tag, 'hr');
    const light = kitFor({ parts: [part('Cards', element('div', { class: 'card' }, [text('x')]), { paper: [250, 250, 250], tone: [255, 255, 255] })], look })(), made = light.card((on) => [on.text('Hi')]);
    assert.equal(coreOf(made).style.color, '#141414', 'white words of the page would vanish on its white card');
  });
  it('leave out words and drawings of the old part', () => {
    const own = element('a', { href: '/x', class: 'link' }, [element('span', {}, ['Read']), ' the ', element('b', {}, ['news']), element('img', { src: 'x' })]), kit = kitFor({ parts: [part('Links', own)] })();
    assert.equal(textIn(kit.link('Go on')), 'Go on');
    assert.ok(!findIn(kit.link('Go on'), ({ tag }) => tag === 'img'));
  });
  it('give a table room to scroll on a phone', () => assert.equal(kitFor()().table([['Name'], ['One']]).style['overflow-x'], 'auto'));
  it('can be found again on the page', () => { const tree = emptyPage(), node = kitFor()().title('New'), more = place(tree, { parent: mainOf(tree).children[0].id, index: 0 }, node); assert.ok(find(more, node.id)); });
});

describe('long selectors', () => {
  it('are named by their first part', () => {
    assert.equal(shortSelector('.btn'), '.btn');
    assert.equal(shortSelector('button,input,select,textarea,a.button'), 'button and 4 more');
    assert.equal(shortSelector('.a-very-long-name-of-a-class-that-goes-on', 20), '.a-very-long-name-o…');
    assert.equal(shortSelector(':is(.first, .second, .third, .fourth)', 20), ':is(.first, .second…');
  });
});
