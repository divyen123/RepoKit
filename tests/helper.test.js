import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CALM, changeLevers, createChaos, isData, leversFor, operationOf } from '../src/core/helper/chaos.js';
import { failedOf, promptOf } from '../src/core/helper/report.js';
import { asFetch, hideSecrets, lineChange, retryStatus, verdictsOf } from '../src/core/helper/requests.js';

const json = (value) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
const search = (word) => ({ method: 'GET', url: `http://localhost/api/search?q=${word}` });
const setup = (levers) => { const chaos = createChaos({ fail: () => { throw new TypeError('Failed to fetch'); }, timer: (done, ms) => setTimeout(done, ms / 50) }); chaos.set(levers); return chaos; };

describe('network chaos', () => {
  it('leaves everything alone when the levers are calm, and never touches code or styles', async () => {
    const answer = json({ ok: true });
    assert.equal(await setup(CALM).handle(search('a'), () => answer), answer);
    assert.deepEqual(['http://x/api/a', 'http://x/src/App.jsx', 'http://x/@vite/client', 'blob:http://x/1'].map(isData), [true, false, false, false]);
    assert.deepEqual(leversFor(search('a'), { ...CALM, answer: '500', only: 'login' }), []);
  });
  it('delivers the first answer of a series last', async () => {
    const chaos = setup({ order: 'swapped' }), order = [];
    await Promise.all(['s', 'sh', 'sho'].map((word) => chaos.handle(search(word), async () => json(word)).then(async (res) => order.push(await res.json()))));
    assert.deepEqual(order, ['sh', 'sho', 's']);
  });
  it('lets a single request go after a while', async () => { assert.equal(await (await setup({ order: 'swapped' }).handle(search('s'), async () => json(1))).json(), 1); });
  it('holds an answer until it is released', async () => {
    const chaos = setup({ wait: 'pin' });
    let isDone = false;
    const waiting = chaos.handle(search('s'), async () => json(1)).then(() => { isDone = true; });
    await new Promise((done) => { setTimeout(done, 20); });
    assert.equal(isDone, false);
    chaos.release(); await waiting;
    assert.equal(isDone, true);
  });
  it('breaks answers, and does not ask the server when it refuses', async () => {
    let asked = 0;
    const answer = async (kind) => setup({ answer: kind }).handle(search('s'), async () => { asked += 1; return json({ rooms: [1, 2, 3] }); });
    for (const kind of ['cut', 'broken']) await assert.rejects(async () => (await answer(kind)).json(), SyntaxError);
    assert.equal(asked, 2);
    assert.deepEqual([(await answer('429')).status, (await answer('429')).headers.get('retry-after'), (await answer('500')).status], [429, '30', 500]);
    await assert.rejects(() => answer('offline'), TypeError);
    await assert.rejects(() => setup({ wait: 'timeout' }).handle(search('s'), () => json(1)), TypeError);
    assert.equal(asked, 2);
  });
  it('finds GraphQL queries by their name', () => {
    assert.equal(operationOf('{"query":"query Rooms($id: ID) { rooms }"}'), 'Rooms');
    assert.equal(operationOf('{"operationName":"Book","query":"mutation Book { x }"}'), 'Book');
    assert.equal(operationOf('{"name":"x"}'), '');
    assert.deepEqual(leversFor({ method: 'POST', url: 'http://x/graphql', operation: 'Rooms' }, { ...CALM, answer: '500', only: 'rooms' }), ['answer']);
  });
});

describe('fail once and observe recovery', () => {
  it('consumes only the first match, even with concurrent requests, and never resends it', async () => {
    const refused = [], sent = [];
    const chaos = createChaos({ onOnce: (req) => refused.push(req) });
    const graph = (operation) => ({ method: 'POST', url: 'https://shop.example/graphql', operation });
    const run = (req) => chaos.handle(req, async () => { sent.push(req); return json({ ok: true }); });
    chaos.set({ answer: 'once', only: 'Rooms' });
    assert.equal((await run(graph('Checkout'))).status, 200);
    assert.equal(chaos.levers.answer, 'once');
    const pair = await Promise.all([run(graph('Rooms')), run(graph('Rooms'))]);
    assert.deepEqual(pair.map((res) => res.status), [500, 200]);
    assert.equal(chaos.levers.answer, 'normal');
    assert.deepEqual(sent, [graph('Checkout'), graph('Rooms')]);
    assert.deepEqual(refused, [graph('Rooms')]);
    chaos.set({ answer: 'once' });
    assert.equal((await run(search('a'))).status, 500);
    assert.equal((await run(search('a'))).status, 200);
  });

  it('resets timing and order when armed, keeps the filter and cancels on other simulations', () => {
    const armed = changeLevers({ ...CALM, only: 'orders', order: 'swapped', wait: 'pin' }, { answer: 'once' });
    assert.deepEqual(armed, { ...CALM, only: 'orders', answer: 'once' });
    assert.equal(changeLevers(armed, { only: 'users' }).answer, 'once');
    assert.equal(changeLevers(armed, { wait: 'timeout' }).answer, 'normal');
  });

  const first = { ...search('room'), sentAt: 1, endAt: 20, status: 500, failedOnce: true, touched: ['answer'] };
  const retry = { ...search('room'), sentAt: 350, endAt: 620, status: 200 };
  it('skips other methods, searches, operations, bodies, concurrent requests and simulations', () => {
    for (const change of [{ method: 'POST' }, search('food'), { operation: 'Other' }, { body: 'other' }, { sentAt: 2 }, { touched: ['answer'] }]) {
      assert.equal(retryStatus([first, { ...retry, ...change }]).title, 'Waiting for a retry');
    }
    assert.equal(retryStatus([], false), null);
    assert.equal(retryStatus([first, retry], true).title, 'Waiting for a match');
  });

  it('reports the first successful response and elapsed time separately from the page outcome', () => {
    assert.deepEqual(verdictsOf({ ...first, retriedImmediately: true, after: { isSeen: false } }), []);
    assert.equal(verdictsOf({ ...first, retriedImmediately: true, after: { isBlank: true } })[0].tone, 'wrong');
    const errors = { ...retry, status: 503 };
    assert.equal(retryStatus([first, { ...retry, endAt: undefined }]).title, 'Retry in progress');
    assert.equal(retryStatus([first, errors]).tone, 'wrong');
    assert.equal(retryStatus([first, { ...retry, isAborted: true }]).tone, 'wrong');
    assert.equal(retryStatus([first, { ...retry, after: { isBlank: true } }]).tone, 'wrong');
    assert.equal(retryStatus([first, { ...retry, thrown: ['error'] }]).tone, 'wrong');
    const result = retryStatus([first, errors, { ...retry, sentAt: 650, endAt: 820, after: { isSeen: true } }, errors]);
    assert.equal(result.title, 'Retry returned 200 · 800 ms after the 500');
    assert.match(result.text, /page changed/);
    assert.equal(result.tone, 'right');
    assert.equal(retryStatus([first, { ...retry, endAt: 1300 }, retry]).title, 'Retry returned 200 · 600 ms after the 500');
  });
});

describe('what the page did with an answer', () => {
  const base = { ...search('sh'), sentAt: 0, endAt: 9, status: 200, touched: [] }, tones = (more) => verdictsOf({ ...base, ...more }).map(({ tone, fix }) => `${tone}${fix ? ` ${fix}` : ''}`);
  it('knows a race from an old answer that was ignored or stopped', () => {
    assert.deepEqual(tones({ isLate: true, after: { was: 'Shoes', now: 'Shirts' } }), ['wrong race']);
    assert.deepEqual(tones({ isLate: true, after: { was: '', now: '' } }), ['right']);
    assert.deepEqual(tones({ isLate: true, isAborted: true }), ['right']);
  });
  it('notices pages that say nothing', () => {
    assert.deepEqual(tones({ status: 500, touched: ['answer'], after: { now: '', isSeen: false } }), ['wrong catch']);
    assert.deepEqual(tones({ status: 500, touched: ['answer'], after: { now: 'Try again', isSeen: true } }), ['right']);
    assert.deepEqual(tones({ touched: ['answer'], thrown: ['Unexpected end of JSON input'], after: { now: '', isSeen: true } }), ['wrong catch']);
    assert.deepEqual(tones({ touched: ['wait'], endAt: undefined, waiting: { isSeen: false } }), ['wrong']);
    assert.deepEqual(tones({ touched: ['wait'], waiting: { isSeen: true, text: 'Loading' }, after: {}, jump: { score: 0.3, parts: [] } }), ['right', 'wrong jump']);
  });
  it('writes the request as code, without keys when others will read it', () => {
    const request = { method: 'POST', url: "http://x/a?b='", headers: { authorization: 'Bearer abc', 'content-type': 'application/json' }, body: '{"a":1}' };
    assert.match(asFetch(request), /^await fetch\('http:\/\/x\/a\?b=\\'', \{\n {2}method: 'POST',\n {2}headers: \{\n {4}'authorization': 'Bearer abc'/);
    assert.match(asFetch(request, true), /'authorization': '\[hidden\]'/);
    assert.equal(hideSecrets('{"name":"Ann","password":"hunt\\"er2","access_token":"abc","room":7}'), '{"name":"Ann","password":"[hidden]","access_token":"[hidden]","room":7}');
    assert.equal(hideSecrets('http://x/a?q=1&api_key=abc&b=2'), 'http://x/a?q=1&api_key=[hidden]&b=2');
  });
  it('tells which words on the screen changed', () => { assert.deepEqual(lineChange(['Rooms', 'Shoes'], ['Rooms', 'Shirts']), { was: 'Shoes', now: 'Shirts' }); });
});

describe('the prompt of a bug report', () => {
  const report = {
    name: 'Button “Pay now”', component: 'PayButton', file: 'src/parts/PayButton.jsx', line: 8, parents: [{ name: 'Stay', file: 'src/pages/Stay.jsx', line: 14 }], selector: '#pay', html: '<button id="pay">Pay  now</button>',
    page: { url: '/stay?token=abc', width: 390, height: 844 }, box: { x: 20, y: 300, width: 90, height: 46, padding: [11, 18, 11, 18], border: [0, 0, 0, 0], margin: [0, 0, 0, 4], styles: [['display', 'flex']] },
    area: { x: 10, y: 290, width: 120, height: 60, names: ['Text “€ 1,398”'] }, classes: 'px-4 py-2', isTailwind: true,
    errors: [{ kind: 'crash', text: 'TypeError: paid.booking is undefined', times: 2, lines: [{ name: 'pay', file: 'src/parts/PayButton.jsx', line: 5 }] }],
    requests: [{ method: 'POST', url: 'http://localhost/api/pay', status: 500, body: '{"room":7,"password":"x1"}', answer: '{"error":"no price"}', by: { file: 'src/parts/PayButton.jsx', line: 3 } }],
  };
  it('has the code, the sizes, the classes, the errors and the failed requests, but no secrets', () => {
    const text = promptOf(report, 'It fails without a word');
    for (const part of ['Fix this bug in the user interface: It fails without a word\n\nCode: src/parts/PayButton.jsx:8, component PayButton\n', 'Used in: Stay (src/pages/Stay.jsx:14)', 'Padding 11 18, border 0, margin 0 0 0 4.', 'Tailwind classes: px-4 py-2', '\n\nConsole:\n- TypeError: paid.booking is undefined (2 times)\n  at pay src/parts/PayButton.jsx:5\n', '\n\nFailed requests:\n- POST localhost/api/pay: 500, sent in src/parts/PayButton.jsx:3\n  sent: {"room":7,"password":"[hidden]"}', '/stay?token=[hidden] at 390 × 844px', 'Marked area: 120 × 60px at x 10, y 290. It also covers Text “€ 1,398”']) assert.ok(text.includes(part), `${part}\n---\n${text}`);
    assert.ok(text.length < 1100);
  });
  it('renumbers pasted steps and puts the two outcomes before the selected evidence', () => {
    const text = promptOf(report, {
      steps: '  3. Open the room\r\n\r\n• Select 2.5 nights\n- Pay\n7) Check the page  ',
      expected: ' A booking number appears. ', actual: 'No number.\r\nThe price overflows.',
    }, ['html', 'requests']);
    assert.ok(text.startsWith('Fix this bug in the user interface.\n\nSteps to reproduce\n1. Open the room\n2. Select 2.5 nights\n3. Pay\n4. Check the page\n\nExpected behavior\nA booking number appears.\n\nActual behavior\nNo number.\nThe price overflows.\n\nCode: src/parts/PayButton.jsx:8'));
    assert.match(text, /Console:\n- TypeError/);
    assert.doesNotMatch(text, /HTML:|Failed requests:/);
  });
  it('leaves blank fields out and still supports a report without notes', () => {
    assert.equal(promptOf(report, { steps: ' \n- \n', expected: '\t' }), promptOf(report));
    const text = promptOf(report, { actual: 'The button disappears.' });
    assert.match(text, /Actual behavior\nThe button disappears\.\n\nCode:/);
    assert.doesNotMatch(text, /Expected behavior|Steps to reproduce/);
  });
  it('masks credentials in all the report fields as well as short notes', () => {
    const text = promptOf(report, {
      steps: 'Open /pay?token=private-url&room=7\nEnter password="private pass phrase"',
      expected: 'Authorization: Bearer private-header', actual: 'It shows {"apiKey":"private-key"}',
    });
    assert.ok(text.includes('1. Open /pay?token=[hidden]&room=7\n2. Enter password=[hidden]'));
    assert.ok(text.includes('Authorization: Bearer [hidden]'));
    assert.ok(text.includes('{"apiKey":"[hidden]"}'));
    assert.doesNotMatch(text, /private|pass phrase/);
    assert.doesNotMatch(promptOf(report, 'Go to /stay?session=private-link'), /private-link/);
  });
  it('leaves parts out, and says so when the file is not known', () => {
    const text = promptOf({ ...report, file: '', component: '' }, '', ['errors', 'requests', 'html', 'classes', 'box']);
    assert.match(text, /^Fix this bug in the user interface: see the marked part\.\n\nCode: the file is not known\. Find it by the selector and the HTML\.\nPart: /);
    assert.doesNotMatch(text, /Console|requests|Box|classes|HTML:/);
  });
  it('takes only requests that failed', () => { assert.deepEqual(failedOf([{ id: 1, endAt: 1, status: 200 }, { id: 2, endAt: 1, status: 500 }, { id: 3, endAt: 1, isAborted: true, error: 'x' }, { id: 4 }]).map(({ id }) => id), [2]); });
});
