import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findFields } from '../src/core/page/fields.js';
import { judge } from '../src/core/page/findings.js';
import { hunks } from '../src/core/page/hunks.js';
import { limitsFor, readBinding } from '../src/core/page/links.js';
import { compareNeighbours, joinRepeats, nearColors, toHex } from '../src/core/page/lineup.js';
import { breakRanges, brokenStretches, scanWidths } from '../src/core/page/widths.js';

const box = (id, left, top, width, height, corner = 0, src = '') => ({ id, src, label: `Box ${id}`, corner, box: { left, top, right: left + width, bottom: top + height } });
const nothing = { groups: [], colors: [], texts: [], breaks: [] };

describe('things that are almost the same', () => {
  it('finds heights, edges, corners and gaps that are a little off', () => {
    const row = [box('a', 0, 0, 50, 38, 8), box('b', 58, 1, 50, 36, 8), box('c', 116, 0, 50, 36, 6), box('d', 177, 0, 50, 36, 6)];
    assert.deepEqual(compareNeighbours([row]).found.map(({ kind, ids, values }) => [kind, ids.join(''), ...values]), [['height', 'ab', 38, 36], ['corner', 'bc', 8, 6], ['gap', 'cd', 11, 8]]);
    const column = [box('a', 10, 0, 90, 20), box('b', 12, 30, 60, 20)];
    assert.deepEqual(compareNeighbours([column]).found.map(({ kind, side, off }) => [kind, side, off]), [['edge', 'left', 2]]);
  });
  it('leaves equal and clearly different things alone', () => {
    const { found, fine } = compareNeighbours([[box('a', 0, 0, 50, 40, 8), box('b', 60, 0, 50, 40, 8), box('c', 120, 0, 50, 60, 30)], [box('d', 0, 0, 50, 20), box('e', 0, 30, 90, 20)]]);
    assert.deepEqual([found, fine], [[], { height: 1, edge: 1, corner: 1, gap: 0 }]);
  });
  it('counts a mistake that one line of code repeats only once', () => {
    const card = (n) => [box(`a${n}`, 0, n * 100, 50, 38, 0, 'App.jsx:5:1'), box(`b${n}`, 60, n * 100, 50, 36, 0, 'App.jsx:6:1')];
    const joined = joinRepeats(compareNeighbours([card(1), card(2), card(3)]).found);
    assert.deepEqual([joined.length, joined[0].places.length], [1, 3]);
  });
  it('finds colours that look the same', () => {
    const uses = [{ prop: 'color', color: 'rgb(31, 111, 139)', ids: ['1', '2'] }, { prop: 'color', color: 'rgb(31, 112, 139)', ids: ['3'] }, { prop: 'color', color: 'rgb(200, 0, 0)', ids: ['4'] }, { prop: 'background-color', color: 'rgb(31, 112, 139)', ids: ['5'] }];
    assert.deepEqual(nearColors(uses).map(({ ids, values }) => [ids, values]), [[['3', '1'], ['#1f708b', '#1f6f8b']]]);
    assert.equal(toHex('rgba(0, 0, 0, 0.5)'), 'rgba(0, 0, 0, 0.5)');
  });
  it('tells about a whole family of such colours once, and names the usual one last', () => {
    const uses = ['rgb(20, 40, 60)', 'rgb(20, 40, 61)', 'rgb(20, 41, 62)'].map((color, i) => ({ prop: 'color', color, ids: i ? [`o${i}`] : ['a', 'b', 'c'] }));
    assert.deepEqual(nearColors(uses).map(({ values, count, places }) => [values, count, places]), [[['#14283d', '#14293e', '#14283c'], 2, [['o1'], ['o2']]]]);
  });
});

describe('the lists of wrong and right', () => {
  const text = (id, length, limit, more = {}) => ({ id, src: '', text: 'x'.repeat(length), length, limit, how: limit === null ? '' : 'cut', isCut: false, isControl: false, ...more });
  it('offers both sizes as a fix', () => {
    const { wrong } = judge({ ...nothing, groups: [[box('a', 0, 0, 50, 38), box('b', 58, 1, 50, 36)]] });
    assert.deepEqual(wrong[0].fixes.map(({ text: words, edits }) => [words, edits]), [['Both 38px', [{ target: 'b', prop: 'height', value: '38px' }]], ['Both 36px', [{ target: 'a', prop: 'height', value: '36px' }]]]);
  });
  it('tells a name that one line of code repeats only once', () => {
    const name = (id) => text(id, 10, 18, { link: 'h3.name', canWrap: true }), { wrong } = judge({ ...nothing, texts: [name('a'), name('b'), text('c', 10, 12)] }, { a: { max: 80, from: 'Your database' }, b: { max: 80, from: 'Your database' } });
    assert.deepEqual(wrong.map(({ kind, places, fixes }) => [kind, places, fixes.length]), [['data', [['a'], ['b']], 1], ['tight', [['c']], 0]]);
  });
  it('compares the room for a text with what the data allows', () => {
    const texts = [text('a', 10, 26), text('b', 10, 12), text('c', 10, 9, { isCut: true }), text('d', 10, null), text('e', 10, 200)];
    const { wrong, right } = judge({ ...nothing, texts }, { a: { max: 120, from: 'prompts.name' }, e: { max: 120, from: 'x' } });
    assert.deepEqual(wrong.map(({ kind, ids }) => [kind, ids[0]]), [['data', 'a'], ['tight', 'b'], ['text', 'c']]);
    assert.equal(wrong[0].detail, '“xxxxxxxxxx” has room for 26 letters. prompts.name allows 120.');
    assert.deepEqual(right.map(({ id }) => id), ['room', 'data', 'past', 'overlap']);
  });
  it('tells about a cut text only once', () => {
    assert.deepEqual(judge({ ...nothing, texts: [text('c', 10, 9, { isCut: true })], breaks: [{ kind: 'cut', id: 'c', by: 9 }, { kind: 'past', id: 'z', by: 40 }] }).wrong.map(({ kind }) => kind), ['past', 'text']);
  });
});

describe('where a page breaks', () => {
  it('joins widths into stretches', () => {
    const scan = [[320, 'a', 'b'], [330, 'a'], [340], [350, 'b']].map(([width, ...ids]) => ({ width, breaks: ids.map((id) => ({ kind: 'cut', id, by: width / 10 })) }));
    assert.deepEqual(breakRanges(scan).map(({ id, from, to, by }) => [id, from, to, by]), [['a', 320, 330, 33], ['b', 350, 350, 35], ['b', 320, 320, 32]]);
    assert.deepEqual(brokenStretches(scan), [{ from: 320, to: 330, count: 2 }, { from: 350, to: 350, count: 1 }]);
    assert.ok(scanWidths().length < 60);
  });
});

describe('showing what changed in a file', () => {
  const long = Array.from({ length: 3000 }, (_, i) => `line ${i}`);
  it('finds a few changes in a long file', () => {
    const next = [...long];
    next[10] = 'new'; next.splice(2500, 1); next.splice(2000, 0, 'more');
    assert.deepEqual(hunks(long.join('\n'), next.join('\r\n'), 1).map(({ line, rows }) => [line, rows.map(({ type, text }) => `${type[0]} ${text}`)]), [
      [10, ['s line 9', 'r line 10', 'a new', 's line 11']], [2000, ['s line 1999', 'a more', 's line 2000']], [2500, ['s line 2499', 'r line 2500', 's line 2501']]]);
  });
  it('puts both files back together for any small change', () => {
    const samples = [['', 'a'], ['a', ''], ['a\nb\nc', 'b\nc\nd'], ['a\nb', 'b\na'], ['x\nx\nx', 'x\nx'], ['a\nb\nc\nd', 'a\nc\nb\nd']];
    for (const [before, after] of samples) {
      const rows = hunks(before, after, 99).flatMap((group) => group.rows), side = (skip) => rows.filter(({ type }) => type !== skip).map(({ text }) => text).join('\n');
      assert.deepEqual([side('add'), side('remove')], [before, after]);
    }
  });
});

describe('the data behind a text', () => {
  const files = {
    'db/schema.sql': { content: "CREATE TABLE rooms (id serial PRIMARY KEY, name varchar(80) NOT NULL, about text);\nCREATE TABLE prompt_versions (id serial, label varchar(200), state varchar(20) CHECK (state IN ('draft', 'published')));" },
    'server/routes.js': { content: "const createPromptVersion = { type: 'object', properties: { label: { type: 'string', maxLength: 120 } } };" },
    'src/Room.jsx': { content: 'export const Room = ({ room, promptVersion }) => (\n  <article>\n    <h3 className="name">{room.name}</h3>\n    <p>{room.about ?? \'-\'}</p>\n    <b>{promptVersion.label}</b>\n    <i>{promptVersion.state}</i>\n    <u>{room.name.trim()} m</u>\n  </article>\n);\n' },
  };
  const fields = findFields(files), at = (id, line) => ({ id, src: `/src/Room.jsx:${line}:5`, link: `/src/Room.jsx:${line}:5` });
  const limits = (texts, chosen) => Object.entries(limitsFor({ files, fields, texts, chosen })).map(([id, { max, field }]) => [id, max, field?.id]);
  it('is found in the code when the name and its owner fit a column', () => {
    assert.deepEqual(limits([at('a', 3), at('b', 4), at('c', 5), at('d', 6), at('e', 7)]), [['a', 80, 'rooms.name'], ['b', Infinity, 'rooms.about'], ['c', 120, 'prompt_versions.label'], ['d', 9, 'prompt_versions.state']]);
  });
  it('is found quickly in files with very long words', () => {
    const start = performance.now(), fields = findFields({ 'server/art.js': { content: `const art = "${'a'.repeat(400_000)}";\nconst body = { nick: { type: 'string', maxLength: 30 } };` } });
    assert.deepEqual(fields.map(({ name, max }) => [name, max]), [['nick', 30]]);
    assert.ok(performance.now() - start < 1500);
  });
  it('is what a person says, when they say it', () => {
    const texts = [at('a', 3), { id: 'x', src: 'index.html:4:2', link: 'h3.name' }, { id: 'y', src: '', link: 'p.note' }];
    assert.deepEqual(limits(texts, { '/src/Room.jsx:3:5': '', 'h3.name': 'rooms.name', 'p.note': 40 }), [['x', 80, 'rooms.name'], ['y', 40, undefined]]);
  });
  it('reads templates of other frameworks', () => {
    assert.deepEqual([readBinding('{{ booking.guest_name }}'), readBinding('{props.room?.name}'), readBinding('{name}'), readBinding('Hello {room.name}')], [{ owner: 'booking', name: 'guest_name' }, { owner: 'room', name: 'name' }, null, null]);
  });
});
