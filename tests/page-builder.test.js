import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fieldFor, findFields, tablesOf } from '../src/core/page/fields.js';
import { formFor, readable } from '../src/core/page/form.js';
import { box, contains, duplicate, element, emptyPage, find, holds, insert, move, pathTo, remove, setStyle, setWords, toHtml, wordsOf } from '../src/core/page/tree.js';
import { componentName, placeFor, slugOf, writeElement, writePage } from '../src/core/page/writePage.js';
import { parseSource } from '../src/core/repository/sourceAnalysis.js';
import { PAGE_EXAMPLE } from '../src/data/pageExample.js';

const names = (node) => node.children.map((child) => child.attrs?.name || child.tag || child);
const button = (name) => element('button', { name, class: 'btn' }, [name]);

describe('building a page', () => {
  const a = button('a'), b = button('b'), c = button('c'), row = box('row', [b, c]);
  const page = insert(insert(emptyPage(), emptyPage().id, 0, a), 'none', 0, b), root = emptyPage(), tree = insert(insert(root, root.id, 0, a), root.id, 1, row);
  it('puts parts in, moves them and takes them out', () => {
    assert.equal(page.children.length, 0, 'an unknown place changes nothing');
    assert.deepEqual(names(tree), ['a', 'div']);
    assert.deepEqual(names(find(move(tree, a.id, row.id, 1), row.id).node), ['b', 'a', 'c']);
    assert.deepEqual(names(find(move(tree, b.id, row.id, 2), row.id).node), ['c', 'b']);
    assert.equal(move(tree, row.id, row.id, 0), tree, 'a row can’t go into itself');
    assert.equal(move(tree, b.id, row.id, 1), tree, 'nothing moved');
    assert.deepEqual(names(remove(tree, a.id)), ['div']);
    assert.deepEqual(pathTo(tree, c.id).map(({ tag }) => tag), ['main', 'div', 'button']);
  });
  it('copies with new ids, and never changes the old tree', () => {
    const before = JSON.stringify(tree), done = duplicate(tree, row.id);
    assert.equal(done.tree.children.length, 3);
    assert.ok(!contains(tree, done.id));
    setStyle(tree, a.id, { width: '10px' }); setWords(tree, a.id, 'x');
    assert.equal(JSON.stringify(tree), before);
  });
  it('knows what can hold parts', () => assert.deepEqual([holds(row), holds(a), holds(element('div', {}, [button('x')])), holds(element('div', {}, ['text'])), holds(box('row'))], [true, false, true, false, true]));
  it('finds the words between icons', () => {
    const icon = element('button', {}, [element('svg'), ' Save ']);
    assert.equal(wordsOf(icon), 'Save');
    assert.match(toHtml(setWords(icon, icon.id, 'A < B')), /<\/svg>A &lt; B<\/button>$/);
  });
});

describe('writing the page as code', () => {
  const tree = { ...emptyPage(), children: [box('row', [element('label', { for: 'x', class: 'field' }, ['Name']), element('input', { type: 'text', value: 'Jo "J"', maxlength: '80', required: '' })]), element('svg', { viewBox: '0 0 1 1' }, [element('path', { 'stroke-width': '2', d: 'M0 0' })]), element('p', {}, ['Use {braces} & more ', element('b', {}, ['now'])])] };
  it('writes JSX that can be read', () => {
    const code = writePage({ tree, title: 'My new page', path: 'src/pages/MyNewPage.jsx', format: 'jsx', isTailwind: true });
    assert.deepEqual(parseSource(code, 'a.jsx').errors || [], []);
    for (const piece of ['export default function MyNewPage() {', '<main className="flex flex-col gap-6 p-8">', '<div className="flex flex-wrap items-center gap-4">', 'htmlFor="x"', 'defaultValue={"Jo \\"J\\""}', 'maxLength="80" required />', 'strokeWidth="2"', '{"Use {braces} & more "}<b>now</b>']) assert.ok(code.includes(piece), piece);
  });
  it('writes styles onto the tag without Tailwind', () => assert.match(writeElement(tree.children[0], { isJsx: true, isTailwind: false }), /style=\{\{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: '16px' \}\}/));
  it('writes a plain HTML page with the head of the old one', () => {
    const page = { source: 'example', url: PAGE_EXAMPLE.page }, code = writePage({ tree, title: 'Gift cards', path: 'gift-cards.html', format: 'html', files: PAGE_EXAMPLE.files, page });
    assert.match(code, /<title>Gift cards<\/title>\n {2}<link rel="stylesheet" href="styles\.css">/);
    assert.match(code, /<html lang="en">[^]*<body>\n {2}<main style="display: flex; /);
  });
  it('finds a place for the new file', () => {
    const page = { source: 'bookmark', url: 'x' }, at = (...paths) => placeFor(Object.fromEntries(paths.map((path) => [path, ''])), page, 'Gift cards!');
    assert.deepEqual(at('src/App.jsx', 'src/pages/Home.jsx'), { path: 'src/pages/GiftCards.jsx', format: 'jsx' });
    assert.deepEqual(at('app/page.tsx', 'app/shop/page.tsx'), { path: 'app/gift-cards/page.tsx', format: 'jsx' });
    assert.deepEqual(at('src/views/Home.vue'), { path: 'src/views/GiftCards.vue', format: 'vue' });
    assert.deepEqual(placeFor({}, { source: 'folder', url: 'site/index.html' }, 'Über uns'), { path: 'site/uber-uns.html', format: 'html' });
    assert.deepEqual([componentName('2nd try'), slugOf('  ')], ['Page2ndTry', 'new-page']);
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
