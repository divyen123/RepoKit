import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildAttention } from '../src/core/attention.js';
import { buildTraceIndex, traceTarget } from '../src/core/impact/trace.js';
import { followResult, makePin, mentionsPin, pinKey, pinRelation } from '../src/core/pin.js';
import { hashToPlace, placeToHash } from '../src/core/place.js';
import { createRequestLog, describeRequest, groupRequests, otherSites } from '../src/core/requestLog.js';
import { searchItems } from '../src/core/search.js';
import { scanTextForSecrets } from '../src/core/secretLinter.js';
import { HUB_TABS, SUITE_IDS } from '../src/core/suites.js';

describe('place in the address', () => {
  it('turns every page into an address and back', () => {
    const pages = [...HUB_TABS.map((tab) => ({ page: 'hub', tab: tab.id })), ...SUITE_IDS.filter((id) => id !== 'hub').map((page) => ({ page })), ...['home', 'suites', 'backend', 'frontend', 'upload', 'handoff'].map((page) => ({ page }))];
    for (const place of pages) assert.deepEqual(hashToPlace(placeToHash(place)), place);
    assert.equal(new Set(pages.map(placeToHash)).size, pages.length);
  });
  it('opens the home page for an address it does not know, and the first tool for an unknown tool', () => {
    for (const hash of ['', '#', '#/', '#/nope', '#section', undefined]) assert.deepEqual(hashToPlace(hash), { page: 'home' });
    assert.deepEqual(hashToPlace('#/hub/nope'), { page: 'hub', tab: 'overview' });
  });
});

const project = [
  { path: 'db/schema.sql', content: 'CREATE TABLE tickets (id int, category text, summary text);\nCREATE TABLE people (id int, email text);' },
  { path: 'src/prompts.js', content: "export const TRIAGE_PROMPT = `You sort support tickets into one of three categories for the team.`;" },
  { path: 'src/save.js', content: "export function saveTicket(db, t) {\n  return db.query('INSERT INTO tickets (category, summary) VALUES ($1, $2)', [t.category, t.summary]);\n}" },
  { path: 'src/triage.js', content: "import { TRIAGE_PROMPT } from './prompts.js';\nimport { saveTicket } from './save.js';\nexport async function triage(db, text) {\n  const answer = await ask(process.env.MODEL_API_KEY, TRIAGE_PROMPT, text);\n  return saveTicket(db, answer);\n}" },
  { path: 'src/people.js', content: "export const people = (db) => db.query('SELECT email FROM people WHERE id = $1');" },
  { path: '.env.example', content: 'MODEL_API_KEY=\n' },
];
const index = buildTraceIndex(project), analysis = { files: project.map((f) => ({ path: f.path })) };
const trace = (request) => traceTarget(index, analysis, request);
const relatedTo = (request) => trace(request).related.map((r) => `${r.kind} ${r.label}`).sort();

describe('following one thing', () => {
  it('finds what the same code uses, from either end', () => {
    assert.deepEqual(relatedTo({ kind: 'column', table: 'tickets', column: 'category' }), ['env MODEL_API_KEY', 'prompt TRIAGE_PROMPT']);
    assert.deepEqual(relatedTo({ kind: 'env', key: 'MODEL_API_KEY' }), ['prompt TRIAGE_PROMPT']);
    assert.deepEqual(relatedTo({ kind: 'column', table: 'people', column: 'email' }), []);
  });
  it('ties nothing together through a helper that everything calls', () => {
    const callers = Array.from({ length: 6 }, (_, i) => ({ path: `src/c${i}.js`, content: `import { saveTicket } from './save.js';\nexport const f${i} = (db) => saveTicket(db, process.env.OTHER_KEY_${i});` }));
    const wide = buildTraceIndex([...project, ...callers]);
    assert.deepEqual(traceTarget(wide, analysis, { kind: 'column', table: 'tickets', column: 'category' }).related, []);
  });
  it('gives one key to the same thing, however it was picked', () => {
    const column = { kind: 'column', schema: 'public', table: 'tickets', column: 'category', name: 'tickets.category' };
    for (const other of [{ id: 'column:tickets.category' }, { kind: 'column', table: 'tickets', column: 'category' }, makePin(column), makePin({ id: 'column:tickets.category', kind: 'column', label: 'tickets.category' })]) assert.equal(pinKey(other), pinKey(column));
    assert.deepEqual(makePin({ id: 'column:audit.logs.actor', kind: 'column' }), { kind: 'column', name: 'audit.logs.actor', schema: 'audit', table: 'logs', column: 'actor' });
    assert.equal(pinKey({ kind: 'env', name: 'A_KEY', key: 'A_KEY' }), pinKey({ id: 'env:A_KEY' }));
    assert.notEqual(pinKey({ kind: 'column', schema: 'audit', table: 'tickets', column: 'category' }), pinKey(column));
    assert.equal(pinKey({ id: 'prompt:src/a.js:4:SYSTEM' }), pinKey({ id: 'prompt:src/a.js:90:SYSTEM' }));
  });
  it('still finds a prompt after the lines above it move', () => {
    assert.equal(trace({ id: 'prompt:src/prompts.js:44:TRIAGE_PROMPT' }).missing, undefined);
    assert.equal(trace({ id: 'prompt:src/prompts.js:44:OTHER' }).missing, true);
  });
  it('tells the pin, related things and everything else apart', () => {
    const pin = makePin({ kind: 'column', table: 'tickets', column: 'category' }), { related, files } = followResult(trace(pin));
    assert.equal(pinRelation(pin, related, { kind: 'column', schema: 'public', table: 'tickets', column: 'category' }), 'pinned');
    assert.equal(pinRelation(pin, related, { kind: 'env', key: 'MODEL_API_KEY' }), 'related');
    assert.equal(pinRelation(pin, related, { kind: 'env', key: 'PORT' }), '');
    assert.equal(pinRelation(null, related, { kind: 'env', key: 'MODEL_API_KEY' }), '');
    assert.deepEqual([...files.keys()].sort(), ['db/schema.sql', 'src/save.js', 'src/triage.js']);
    assert.deepEqual([...followResult({ missing: true }).files], []);
  });
  it('notices the name in a prompt, but not a short word used by accident', () => {
    const column = (name) => makePin({ kind: 'column', table: 't', column: name });
    assert.ok(mentionsPin(column('due_date'), 'Return dueDate as a date.'));
    assert.ok(mentionsPin(column('category'), 'Pick a category.'));
    assert.ok(!mentionsPin(column('name'), 'Write down the name of the customer.'));
    assert.ok(mentionsPin(column('name'), '{"name": "..."}'));
    assert.ok(!mentionsPin(column('category'), 'Pick subcategory_id.'));
    assert.ok(!mentionsPin({ kind: 'prompt', name: 'v1' }, 'v1'));
  });
});

const load = (files) => Object.fromEntries(Object.entries(files).map(([path, content]) => [path, { path, content, secrets: scanTextForSecrets(content, path), isSecretFile: /^\.env(?!\.example)/.test(path.split('/').pop()) }]));

describe('needs attention', () => {
  const fake = `ghp_${'a1B2'.repeat(6)}`;
  it('has nothing to report for a tidy project, and says what it did not check', () => {
    const result = buildAttention({ files: load({ 'a.js': 'export const a = 1;', '.env': 'A_KEY=1', '.env.example': 'A_KEY=' }), targets: [{ kind: 'env', label: 'A_KEY', defined: 2, uses: 1 }, { kind: 'env', label: 'NODE_ENV', defined: 0, uses: 3 }] });
    assert.deepEqual([result.groups, result.total, result.urgent], [[], 0, false]);
    assert.deepEqual(result.clear, ['No secrets found in the text of 2 files', '1 secret file, such as .env, is left out of exports unless you tick it', 'Every env key is set wherever it’s expected']);
    assert.deepEqual(result.waiting.map((text) => text.split(':')[0]), ['Agent changes', 'Prompt answers']);
  });
  it('lists secrets by file, without showing them', () => {
    const result = buildAttention({ files: load({ 'b.js': `const t = '${fake}';\nconst u = '${fake}';` }), targets: [] });
    assert.deepEqual(result.groups.map((g) => [g.id, g.items.length]), [['secrets', 1]]);
    assert.equal(result.groups[0].items[0].detail, 'Line 1: Looks like a GitHub personal access token. And 1 more.');
    assert.ok(!JSON.stringify(result).includes(fake) && result.urgent);
  });
  it('compares .env files that belong together, and code with all of them', () => {
    const files = load({ '.env': 'A=1\nB=\nC=3', '.env.production': 'A=1\nB=2', '.env.example': 'A=\nB=\nC=', 'web/.env': 'ONLY_WEB=1' });
    const [group] = buildAttention({ files, targets: [{ kind: 'env', label: 'API_TOKEN', defined: 0, uses: 2 }, { kind: 'column', label: 'x.y', defined: 0, uses: 2 }] }).groups;
    assert.deepEqual(group.items.map((i) => [i.label, i.detail]), [['API_TOKEN', 'Read in 2 files, but no .env file sets it.'], ['B', 'Not set in .env.'], ['C', 'Not set in .env.production.']]);
  });
  it('waits for the code to be read, and never calls it clear before that', () => {
    const result = buildAttention({ files: load({ '.env': 'A=1' }), targets: null });
    assert.ok(result.waiting.some((text) => /still reading/.test(text)) && !result.clear.some((text) => /env key/.test(text)));
  });
  it('puts protected files and prompt problems first', () => {
    const scope = { changes: [{ path: 'x.js', level: 'outside', change: 'edited' }, { path: '.env', level: 'protected', change: 'edited' }, { path: 'ok.js', level: 'planned', change: 'edited' }] };
    const prompt = { table: 'tickets', rows: [{ field: 'summary', text: 'Too long.', level: 'risk' }] };
    const result = buildAttention({ files: {}, targets: [], scope, prompt });
    assert.deepEqual(result.groups.map((g) => [g.id, g.items.length]), [['scope', 2], ['prompt', 1]]);
    assert.equal(result.groups[0].items[1].detail, 'Protected. Edited.');
    assert.ok(buildAttention({ files: {}, targets: [], scope: { changes: [] }, prompt: { table: 'tickets', rows: [] } }).clear.length === 3);
  });
  it('moves a group with a problem ahead of one that only needs a look', () => {
    const scope = { changes: [{ path: 'x.js', level: 'outside', change: 'edited' }] };
    const prompt = { table: 'tickets', rows: [{ field: 'category', text: 'Rejected.', level: 'problem' }] };
    assert.deepEqual(buildAttention({ files: {}, targets: [], scope, prompt }).groups.map((g) => g.id), ['prompt', 'scope']);
  });
});

describe('what left the page', () => {
  it('describes a request without any of its content', () => {
    const log = createRequestLog(() => 1000), secret = 'hunter2-secret-value';
    log.start({ method: 'PUT', path: `/api/projects/p1/env/production/STRIPE_KEY`, body: { value: secret }, size: 40, host: 'localhost' })('ok', { value: secret });
    log.start({ method: 'POST', path: '/api/auth/login', body: { email: 'a@b.c', password: secret } })('refused', null);
    log.start({ method: 'POST', path: '/api/projects/p1/db/connections', body: { connectionUrl: secret } })('ok');
    assert.ok(!/hunter2|a@b\.c|STRIPE_KEY/.test(JSON.stringify(log.read())));
    assert.deepEqual(log.read().map((e) => [e.text, e.status, e.sends]), [['Sent 1 secret to be encrypted and stored', 'ok', true], ['Sent your email and password to sign in', 'refused', true], ['Sent 1 database address to be encrypted and stored', 'ok', true]]);
  });
  it('names the model provider, and takes out answers that came from the cache', () => {
    const run = (provider, results) => { const log = createRequestLog(); log.start({ method: 'POST', path: '/api/projects/p/evals/run', body: { provider, cases: [{}, {}, {}] } })('ok', { run: { results } }); return log.read()[0].text; };
    assert.equal(run('openai', [{}, {}, {}]), '3 prompts sent to OpenAI');
    assert.equal(run('anthropic', [{ cached: true }, {}, {}]), '2 prompts sent to Anthropic, 1 answered from the server’s cache');
    assert.equal(run('google', [{ cached: true }, { cached: true }, { cached: true }]), '3 answered from the server’s cache');
  });
  it('still records a request it has no words for', () => {
    assert.deepEqual(describeRequest('POST', '/api/new-thing', { a: 1 }), { text: 'POST request', sends: true, beyond: '' });
  });
  it('tells listeners, keeps the newest 200 and folds repeated checks', () => {
    const log = createRequestLog(); let calls = 0;
    const stop = log.subscribe(() => { calls += 1; });
    for (let i = 0; i < 205; i++) log.start({ method: 'GET', path: '/api/health' })('failed');
    assert.deepEqual([calls, log.read().length], [410, 200]);
    stop(); log.start({ method: 'POST', path: '/api/projects', body: {} })('ok'); log.start({ method: 'POST', path: '/api/projects', body: {} })('ok');
    assert.equal(calls, 410);
    assert.deepEqual(groupRequests(log.read()).map((g) => g.times), [1, 1, 198]);
  });
  it('spots other sites, but not the app itself or a browser extension', () => {
    const urls = ['http://localhost:5173/a.js', 'https://api.example.com/v1', 'https://cdn.example.net/x', 'https://cdn.example.net/y', 'chrome-extension://abc/z.js', 'data:text/plain,hi', 'blob:http://localhost/1'];
    assert.deepEqual(otherSites(urls, ['http://localhost:5173/', 'https://api.example.com', '']), [{ host: 'cdn.example.net', times: 2 }]);
  });
  it('has words for every request in the app', async () => {
    const { readFile, readdir } = await import('node:fs/promises');
    const root = new URL('../src/', import.meta.url), found = [];
    for (const name of await readdir(root, { recursive: true })) {
      if (!/\.jsx?$/.test(name)) continue;
      const text = await readFile(new URL(name.replaceAll('\\', '/'), root), 'utf8');
      for (const m of text.matchAll(/apiRequest\(\s*(['`])(\/api.*?)\1([\s\S]{0,140})/g)) found.push([m[3].match(/^\s*,\s*\{\s*method: '(\w+)'/)?.[1] || 'GET', m[2].replace(/\$\{(?:[^{}]|\{[^}]*\})*\}/g, 'x')]);
    }
    assert.ok(found.length >= 20, String(found.length));
    for (const [method, path] of found) assert.notEqual(describeRequest(method, path, {}).text, `${method} request`, `${method} ${path}`);
  });
});

describe('search', () => {
  const items = [
    { id: 1, kind: 'action', label: 'Open Team .env' }, { id: 2, kind: 'file', label: 'src/core/price.js' }, { id: 3, kind: 'file', label: 'src/price/index.js' },
    { id: 4, kind: 'column', label: 'orders.price' }, { id: 5, kind: 'env', label: 'PRICE_API_KEY' }, { id: 6, kind: 'prompt', label: 'SYSTEM', detail: 'src/price/index.js:4' },
  ];
  const found = (query) => searchItems(query, items).flatMap((group) => group.items.map((item) => item.id));
  it('shows the actions before anything is typed', () => { assert.deepEqual(found('  '), [1]); });
  it('needs every word, in any order and any case', () => {
    assert.deepEqual(found('KEY price'), [5]);
    assert.deepEqual(found('price nope'), []);
  });
  it('puts names before folders and details', () => {
    const groups = searchItems('price', items);
    assert.deepEqual(groups.map((g) => g.id), ['file', 'env', 'column', 'prompt']);
    assert.deepEqual(groups[0].items.map((i) => i.id), [2, 3]);
    assert.equal(searchItems('open', items)[0].items[0].id, 1);
  });
  it('treats special characters as plain text and says how many more there are', () => {
    assert.deepEqual(found('.env'), [1]);
    assert.deepEqual(found('(['), []);
    const many = Array.from({ length: 20 }, (_, i) => ({ id: i, kind: 'file', label: `f${i}.js` }));
    assert.deepEqual(searchItems('f', many).map((g) => [g.items.length, g.more]), [[7, 13]]);
  });
});
