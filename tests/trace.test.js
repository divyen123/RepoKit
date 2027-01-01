import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { debugDraft, inspectFrame, traceFrames } from '../src/core/smartContext/trace.js';

const paths = ['src/utils/a.js', 'tests/a.js', 'app.py', '.env', 'a.test.js'];
const files = Object.fromEntries(paths.map((p) => [p, { content: 'function load() {\n  return 1;\n}' }]));
const analysis = { files: paths.map((path) => ({ path, symbols: [{ name: 'load', line: 1 }], incoming: ['src/app.js'],
  outgoing: ['./lib.js'], relatedTests: ['a.test.js', '.env'] })) };
const parse = (trace) => traceFrames(trace, analysis, files);
describe('debug from a stack trace', () => {
  it('understands Windows, browser, Node and Python locations without exporting the log', () => {
    const input = 'TypeError: password=hidden\n' +
      'at load (C:\\my app\\src\\utils\\a.js:2:8)\nload@https://localhost/src/utils/a.js?t=hidden:2:7\n' +
      'at file:///tmp/src/utils/a.js:1:9\n  File "/tmp/app.py", line 2, in load';
    const frames = parse(input);
    assert.deepEqual(frames.map((f) => f.path), [...Array(3).fill(paths[0]), 'app.py']);
    const result = debugDraft(input, frames, analysis, files);
    assert.deepEqual(result.paths, [paths[0], 'app.py', 'a.test.js']);
    assert.match(result.task, /TypeError.*\n- src\/utils\/a.js:2:8 near load/);
    assert.doesNotMatch(result.task, /hidden|localhost|\.env|my app/);
    assert.equal(inspectFrame(frames[0], analysis, files).excerpt[1].text, '  return 1;');
  });
  it('lets the developer resolve ambiguous names, skips dependencies and checks line ranges', () => {
    const frames = parse('at a.js:7\nat a.js:7\nat node_modules/pkg/a.js:7\nat .env:4\nat %zz.js:4\nat src/utils/a.js:999:2');
    assert.equal(frames.length, 2);
    assert.equal(frames[0].path, null);
    assert.deepEqual(frames[0].options, paths.slice(0, 2));
    assert.equal(inspectFrame(frames[1], analysis, files).excerpt.length, 0);
    assert.match(debugDraft('', frames, analysis, files).task, /outside this version/);
    assert.deepEqual(parse('Error: unknown'), []);
  });
});
