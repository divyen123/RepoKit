import { METHODS } from './scenario.js';

export function readFixture(text) {
  if (typeof text !== 'string' || text.length > 100_000) throw new Error('Use at most 100,000 characters.');
  let root;
  try { root = JSON.parse(text); } catch { throw new Error('Enter valid JSON. Captured responses may be truncated.'); }
  let count = 0;
  function inspect(value, depth) {
    if (depth > 24 || ++count > 5000) throw new Error('Use at most 5,000 values and 24 nested levels.');
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Use finite numbers.');
    if (value && typeof value === 'object') Object.values(value).forEach((child) => inspect(child, depth + 1));
  }
  inspect(root, 0);
  return root;
}

export function fixtureError(fixture) {
  if (!METHODS.includes(fixture?.method)) return 'Choose an HTTP method.';
  try {
    const url = new URL(fixture.url);
    if (!/^https?:$/.test(url.protocol) || url.origin + url.pathname !== fixture.url) throw new Error();
  } catch { return 'Enter an HTTP URL with an exact path. Omit credentials, query and fragment.'; }
  try { readFixture(fixture.body); } catch (err) { return err.message; }
  return '';
}

export function matchesFixture({ method, url }, fixture) {
  const target = new URL(url);
  return method === fixture.method && target.origin + target.pathname === fixture.url;
}

export function changeField(text, path, action, value) {
  let root = readFixture(text);
  let target = root, parent;
  for (const key of path) {
    if (!target || typeof target !== 'object' || !Object.hasOwn(target, key)) throw new Error('Select an existing field.');
    parent = target;
    target = target[key];
  }
  const key = path.at(-1);
  if (action === 'remove') {
    if (!parent) throw new Error('Select a field inside the response.');
    if (Array.isArray(parent)) parent.splice(Number(key), 1); else delete parent[key];
  } else {
    let replacement;
    if (action === 'repeat') {
      if (!Array.isArray(target) || !target.length || JSON.stringify(target).length > 10000) throw new Error('Choose a nonempty array under 10,000 characters.');
      replacement = Array.from({ length: 10 }, () => target).flat();
    } else replacement = readFixture(value);
    if (parent) parent[key] = replacement; else root = replacement;
  }
  const body = JSON.stringify(root);
  readFixture(body);
  return body;
}

export function playwrightFixture(fixture) {
  const error = fixtureError(fixture);
  if (error) throw new Error(error);
  return [
    '// Install before navigation in a Playwright test. All query strings match.',
    'await page.route(url => url.origin + url.pathname === ' + JSON.stringify(fixture.url) + ', async route => {',
    '  if (route.request().method() !== ' + JSON.stringify(fixture.method) + ') return route.fallback();',
    '  return route.fulfill({ status: 200, contentType: "application/json", body: ' + JSON.stringify(fixture.body) + ' });',
    '});',
  ].join('\n');
}
