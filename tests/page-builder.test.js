import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fieldFor, findFields, tablesOf } from '../src/core/page/fields.js';
import { formFor, readable } from '../src/core/page/form.js';
import { box, contains, duplicate, element, emptyPage, find, holds, isBlank, linesOf, mainOf, moveTo, partName, pathTo, place, section, setBox, setLines, setStyle, setWords, step, takeOut, toHtml, unitOf, unwrap, wordsOf, wrapIn } from '../src/core/page/tree.js';
import { componentName, placeFor, slugOf, writeElement, writePage } from '../src/core/page/writePage.js';
import { parseSource } from '../src/core/repository/sourceAnalysis.js';
import { PAGE_EXAMPLE } from '../src/data/pageExample.js';
import { createPacer } from '../src/hooks/useHiddenFrame.js';
import { collectParts } from '../src/page/parts.js';

const names = (node) => node.children.map((child) => child.attrs?.name || child.tag || child);
const button = (name) => element('button', { name, class: 'btn' }, [name]);
/** A page with these parts in its first section. */
const pageOf = (...parts) => parts.reduce((tree, part) => place(tree, { parent: mainOf(tree).children[0].id, index: mainOf(tree).children[0].children.length }, part), emptyPage());
const inside = (tree, id) => names(find(tree, id).node);

describe('building a page', () => {
  it('cancels before measuring a frame removed just before the scan starts', async () => {
    const doc = { defaultView: null };
    await assert.rejects(collectParts(doc, createPacer(new AbortController().signal, doc)), { name: 'AbortError' });
  });

  const [a, b, c] = ['a', 'b', 'c'].map(button), row = box('row', [b, c]), tree = pageOf(a, row), home = mainOf(tree).children[0];
  it('starts with one empty section, which stays when everything is taken out', () => {
    assert.ok(isBlank(emptyPage()) && !isBlank(tree));
    assert.ok(isBlank(takeOut(takeOut(tree, a.id), row.id)));
  });
  it('puts parts in, moves them and takes them out', () => {
    assert.deepEqual(inside(tree, home.id), ['a', 'div']);
    assert.deepEqual(inside(moveTo(tree, a.id, { parent: row.id, index: 1 }), row.id), ['b', 'a', 'c']);
    assert.deepEqual(inside(moveTo(tree, b.id, { parent: row.id, index: 2 }), row.id), ['c', 'b'], 'places count as they are before the move');
    assert.equal(moveTo(tree, b.id, { parent: row.id, index: 1 }), tree, 'nothing moved');
    assert.equal(moveTo(tree, row.id, { parent: row.id, index: 0 }), tree, 'a row can’t go into itself');
    assert.equal(moveTo(tree, row.id, { wrap: { id: b.id, kind: 'column' } }), tree, 'nor beside what it holds');
    assert.deepEqual(inside(takeOut(tree, a.id), home.id), ['div']);
    assert.deepEqual(pathTo(tree, c.id).map(({ tag }) => tag), ['div', 'main', 'section', 'div', 'button']);
  });
  it('makes a row for two parts side by side, and takes it away when one is left', () => {
    const beside = place(tree, { wrap: { id: a.id, kind: 'row', isBefore: true } }, button('x')), made = find(beside, a.id).parent;
    assert.deepEqual([made.box, made.isAuto, names(made)], ['row', true, ['x', 'a']]);
    assert.deepEqual(inside(takeOut(beside, made.children[0].id), home.id), ['a', 'div']);
    assert.deepEqual(names(find(takeOut(tree, b.id), c.id).parent), ['c'], 'a row that somebody made stays');
  });
  it('gives a part a section of its own between two others', () => {
    const more = place(tree, { parent: mainOf(tree).id, index: 1, isNewSection: true }, button('x'));
    assert.deepEqual(mainOf(more).children.map(names), [['a', 'div'], ['x']]);
    assert.equal(mainOf(takeOut(more, mainOf(more).children[1].children[0].id)).children.length, 1);
  });
  it('goes on in the next box with the keys', () => {
    assert.deepEqual(inside(step(tree, b.id, 1), row.id), ['c', 'b']);
    assert.deepEqual(inside(step(tree, b.id, -1), home.id), ['a', 'b', 'div']);
    assert.equal(step(tree, home.id, 1), tree, 'the only section has nowhere to go');
  });
  it('fits parts to the box they come into', () => {
    const text = element('p', {}, ['Hi']), wide = pageOf(box('row', [text])), narrow = moveTo(wide, text.id, { parent: mainOf(wide).children[0].id, index: 0 });
    assert.deepEqual([find(wide, text.id).node.style.flex, find(narrow, text.id).node.style.flex], ['1 1 240px', undefined]);
    assert.equal(find(tree, a.id).node.style['align-self'], 'flex-start', 'a button is not as wide as its column');
    // An empty box would have no room at all where parts keep to the middle.
    const middle = section([box('column')], { style: { 'align-items': 'center' } }), plain = moveTo({ ...tree, children: [{ ...mainOf(tree), children: [home, middle] }] }, middle.children[0].id, { parent: home.id, index: 0 });
    assert.deepEqual([middle.children[0].style['align-self'], find(plain, middle.children[0].id).node.style['align-self']], ['stretch', undefined]);
    assert.equal(section([box('row')], { style: { 'align-items': 'center' } }).children[0].style['justify-content'], 'center');
  });
  it('leaves room below a header that lies over the page', () => {
    const header = element('header', {}, ['Shop'], { clear: 80 }), covered = place(tree, { parent: tree.id, index: 0 }, header);
    assert.deepEqual([mainOf(covered).style, mainOf(takeOut(covered, header.id)).style], [{ 'padding-top': '80px' }, {}]);
  });
  it('takes the wrapper that gives a part its look along', () => {
    const shell = element('div', { class: 'card' }, [button('x')], { style: { display: 'contents' } }), more = pageOf(a, shell), core = shell.children[0].id;
    assert.equal(unitOf(more, core), shell.id);
    assert.equal(partName(shell), 'Button “x”');
  });
  it('puts a box around a part and takes it away again', () => {
    const around = wrapIn(tree, a.id, box('row')), made = find(around, a.id).parent;
    assert.deepEqual([made.box, inside(unwrap(around, made.id), home.id)], ['row', ['a', 'div']]);
    const grid = find(setBox(setStyle(tree, row.id, { gap: '9px' }), row.id, 'grid'), row.id).node;
    assert.deepEqual([grid.name, grid.style.display, grid.style.gap, grid.style['flex-wrap']], ['Grid', 'grid', '9px', undefined]);
  });
  it('copies with new ids, and never changes the old tree', () => {
    const before = JSON.stringify(tree), done = duplicate(tree, row.id);
    assert.equal(find(done.tree, home.id).node.children.length, 3);
    assert.ok(!contains(tree, done.id));
    setStyle(tree, a.id, { width: '10px' }); setWords(tree, a.id, 'x'); takeOut(tree, a.id);
    assert.equal(JSON.stringify(tree), before);
  });
  it('knows what can hold parts', () => assert.deepEqual([holds(row), holds(a), holds(element('div', {}, [button('x')])), holds(element('div', {}, ['text'])), holds(box('row')), holds(element('ul', {}, [element('li')]))], [true, false, true, false, true, false]));
  it('finds the words between icons, and the lines of a list', () => {
    const icon = element('button', {}, [element('svg'), ' Save ']), list = element('ul', {}, ['One', 'Two'].map((line) => element('li', { class: 'k' }, [line])));
    assert.equal(wordsOf(icon), 'Save');
    assert.match(toHtml(setWords(icon, icon.id, 'A < B')), /<\/svg>A &lt; B<\/button>$/);
    assert.deepEqual([linesOf(list), linesOf(setLines(list, list.id, ['1', '2', '3']))], [['One', 'Two'], ['1', '2', '3']]);
    assert.match(toHtml(setLines(list, list.id, ['1', '2', '3'])), /class="k">3<\/li><\/ul>$/, 'a new line looks like the first');
  });
  it('shows what was set by hand, also in projects that mark their styles', () => assert.match(toHtml(element('p', {}, [], { style: { color: 'red', transition: 'none' } })), /style="color: red !important; transition: none"/));
});

describe('writing the page as code', () => {
  const words = element('p', {}, ['Use {braces} & more ', element('b', {}, ['now'])]);
  const tree = { ...emptyPage(), children: [element('main', {}, [section([box('row', [element('label', { for: 'x', class: 'field' }, ['Name']), element('input', { type: 'text', value: 'Jo "J"', maxlength: '80', required: '' })]), element('svg', { viewBox: '0 0 1 1' }, [element('path', { 'stroke-width': '2', d: 'M0 0' })]), words])])] };
  const isRead = (code) => assert.deepEqual(parseSource(code, 'a.jsx').errors || [], []);
  it('writes JSX that can be read', () => {
    const code = writePage({ tree, title: 'My new page', path: 'src/pages/MyNewPage.jsx', format: 'jsx', tailwind: 4 });
    isRead(code);
    for (const piece of ['export default function MyNewPage() {', '<section className="flex flex-col gap-6 p-8">', '<div className="flex flex-wrap items-center gap-4">', 'htmlFor="x"', 'defaultValue={"Jo \\"J\\""}', 'maxLength="80" required />', 'strokeWidth="2"', '{"Use {braces} & more "}<b>now</b>']) assert.ok(code.includes(piece), piece);
  });
  it('writes styles onto the tag without Tailwind', () => assert.match(writeElement(box('row'), { isJsx: true, tailwind: 0 }), /style=\{\{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: '16px' \}\}/));
  it('leaves out a section that nothing was put into', () => {
    const page = { source: 'folder', url: 'index.html' }, only = emptyPage(), code = writePage({ tree: place(only, { parent: only.id, index: 0 }, element('header', {}, ['Shop'])), title: 'x', path: 'x.html', format: 'html', files: {}, page });
    assert.match(code, /<body>\n {2}<header>Shop<\/header>\n<\/body>/);
  });
  it('writes a plain HTML page with the head of the old one', () => {
    const page = { source: 'example', url: PAGE_EXAMPLE.page }, code = writePage({ tree, title: 'Gift cards', path: 'gift-cards.html', format: 'html', files: PAGE_EXAMPLE.files, page });
    assert.match(code, /<title>Gift cards<\/title>\n {2}<link rel="stylesheet" href="styles\.css">/);
    assert.match(code, /<html lang="en">[^]*<body>\n {2}<main>\n {4}<section style="display: flex; /);
  });
  it('names pictures by their place in the project', () => {
    const picture = element('img', { src: 'blob:1', 'data-rk-file': 'web/src/art/sea view.png' }), open = element('img', { src: 'blob:2', 'data-rk-file': 'web/public/boat.png' }), room = element('div', {}, [], { style: { background: 'url("blob:x#rk=web/src/art/room.jpg")' } });
    const files = { 'web/package.json': '{}' }, page = { source: 'folder', isApp: true, url: 'web/index.html' }, at = (format, path) => writePage({ tree: pageOf(picture, open, room), title: 'New', path, format, files, page });
    const jsx = at('jsx', 'web/src/pages/New.jsx');
    isRead(jsx);
    for (const piece of ["import seaView from '../art/sea view.png';", "import room from '../art/room.jpg';", 'src={seaView}', 'src="/boat.png"', 'background: `url(${room})`']) if (!/^src=\{|background/.test(piece) || !jsx.includes(piece)) assert.ok(jsx.includes(piece), `${piece}\n${jsx}`);
    assert.match(at('html', 'web/new.html'), /src="src\/art\/sea%20view\.png"/);
  });
  it('writes !important where the project does, because nothing else would win', () => {
    const loudIn = (node) => (node.tag === 'button' ? ['color'] : []), red = pageOf(element('button', { class: 'btn' }, ['Go'], { style: { color: '#f00', gap: '4px' } })), at = (format, tailwind) => writePage({ tree: red, title: 'New', path: `new.${format}`, format, tailwind, loudIn, files: {}, page: { source: 'folder', url: 'index.html' } });
    assert.match(at('html', 0), /<button class="btn" style="color: #f00 !important; gap: 4px/);
    assert.match(at('jsx', 4), /className="btn text-\[#f00\]!"/);
    assert.match(at('jsx', 3), /className="btn !text-\[#f00\]"/);
    const plain = at('jsx', 0);
    isRead(plain);
    assert.match(plain, /\.new-1:not\(#_\) \{ color: #f00 !important; \}/);
    assert.match(plain, /className="btn new-1"/);
  });
  it('finds a place for the new file', () => {
    const page = { source: 'bookmark', url: 'x' }, at = (...paths) => placeFor(Object.fromEntries(paths.map((path) => [path, ''])), page, 'Gift cards!');
    assert.deepEqual(at('src/App.jsx', 'src/pages/Home.jsx'), { path: 'src/pages/GiftCards.jsx', format: 'jsx' });
    assert.deepEqual(at('app/page.tsx', 'app/shop/page.tsx'), { path: 'app/gift-cards/page.tsx', format: 'jsx' });
    assert.deepEqual(at('src/views/Home.vue'), { path: 'src/views/GiftCards.vue', format: 'vue' });
    assert.deepEqual(at('.claude/worktrees/old/src/pages/Home.tsx', 'src/pages/Home.jsx').path, 'src/pages/GiftCards.jsx', 'hidden folders hold copies of the project');
    assert.deepEqual(placeFor({}, { source: 'folder', url: 'site/index.html' }, 'Über uns'), { path: 'site/uber-uns.html', format: 'html' });
    assert.deepEqual([componentName('2nd try'), slugOf('  ')], ['Page2ndTry', 'new-page']);
  });
  it('stays in the app that the parts came from', () => {
    const files = Object.fromEntries(['admin/src/pages/Home.tsx', 'shop/index.html', 'shop/src/pages/Home.jsx'].map((path) => [path, '']));
    assert.equal(placeFor(files, { source: 'folder', isApp: true, url: 'shop/index.html' }, 'New').path, 'shop/src/pages/New.jsx');
  });
});

describe('what the data can hold', () => {
  const files = {
    'db/schema.sql': PAGE_EXAMPLE.files['db/schema.sql'],
    'src/db/schema.ts': { content: "export const guests = pgTable('guests', { id: serial('id').primaryKey(), fullName: varchar('full_name', { length: 60 }).notNull(), plan: text('plan', { enum: ['free', 'pro'] }), bio: text('bio') });" },
    'prisma/schema.prisma': { content: 'model Boat {\n  id Int @id\n  title String @db.VarChar(40)\n  note String?\n}' },
    'server/routes.js': { content: "const promptBody = z.object({ name: z.string().trim().min(1).max(120), n: z.number().max(5) });\nconst schema = { body: { nick: { type: 'string', maxLength: 30 } } };" },
  };
  const fields = findFields(files), get = (id) => fields.find((item) => item.id === id);
  it('reads SQL, Drizzle, Prisma and the server’s own checks', () => {
    assert.deepEqual(['rooms.name', 'guests.full_name', 'Boat.title', 'promptBody.name', 'schema.nick', 'guests.bio'].map((id) => get(id)?.max), [80, 60, 40, 120, 30, null]);
    assert.deepEqual([get('bookings.status').values, get('bookings.wishes').kind, get('rooms.sleeps').most, get('guests.plan').kind], [['open', 'paid', 'cancelled'], 'long', 8, 'choice']);
    assert.deepEqual(['rooms.id', 'guests.id', 'Boat.id', 'rooms.name'].map((id) => get(id).isAuto), [true, true, true, false]);
  });
  it('finds the column behind a name in the code', () => assert.deepEqual([fieldFor(fields, 'room', 'name')?.id, fieldFor(fields, 'guest', 'fullName')?.id, fieldFor(fields, 'thing', 'name')], ['rooms.name', 'guests.full_name', null]));
  it('makes a form with the limits of the table', () => {
    const table = tablesOf(fields).find(({ name }) => name === 'bookings'), html = toHtml(formFor(table, { label: 'field', button: 'btn', isInside: true })).replace(/ data-rk(?:-box)?="[^"]*"/g, '');
    for (const piece of ['<label class="field">Guest name<input type="text" name="guest_name" required="" maxlength="120"></label>', '<input type="email" name="email"', '<input type="date" name="arrives_on"', '<option value="paid">Paid</option>', '<textarea rows="4" name="wishes">', '<input type="checkbox" name="wants_breakfast"> Wants breakfast', '<button type="submit" class="btn"']) assert.ok(html.includes(piece), piece);
    assert.ok(!html.includes('name="id"'));
    assert.deepEqual(['room_id', 'fullName', 'id'].map(readable), ['Room', 'Full name', 'Id']);
  });
});
