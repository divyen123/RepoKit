import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { judgeBudget, TARGETS, textureMemory, usedBy } from '../src/core/assets/budget.js';
import { compare, hardestPlaces, LOOKS_SAME, smallestQuality } from '../src/core/assets/damage.js';
import { countModel, packGltf, picturesOf, readGlb, replacePictures, writeGlb } from '../src/core/assets/glb.js';
import { savedText, sizeText, sortFiles } from '../src/core/assets/kinds.js';
import { asComponent, digitsFor, shrinkSvg } from '../src/core/assets/svg.js';
import { readPath, shortenPath } from '../src/core/assets/svgPath.js';
import { curveAt, curveCode, gradientCode, gradientCss, shaderCode, SHADERS } from '../src/core/assets/tuner.js';

/** Where a path goes, as whole coordinates, with every short form written out. */
function walk(d) {
  let x = 0, y = 0, sx = 0, sy = 0, handle = null;
  return readPath(d).map(({ letter, values }) => {
    const kind = letter.toUpperCase(), isRelative = letter !== kind, dx = isRelative ? x : 0, dy = isRelative ? y : 0;
    let points = kind === 'Z' ? [sx, sy] : kind === 'H' ? [values[0] + dx, y] : kind === 'V' ? [x, values[0] + dy] : kind === 'A' ? [...values.slice(0, 5), values[5] + dx, values[6] + dy] : values.map((value, i) => value + (i % 2 ? dy : dx));
    if (kind === 'S') points = [handle?.kind === 'C' ? 2 * x - handle.x : x, handle?.kind === 'C' ? 2 * y - handle.y : y, ...points];
    if (kind === 'T') points = [handle?.kind === 'Q' ? 2 * x - handle.x : x, handle?.kind === 'Q' ? 2 * y - handle.y : y, ...points];
    handle = /[CS]/.test(kind) ? { kind: 'C', x: points[2], y: points[3] } : /[QT]/.test(kind) ? { kind: 'Q', x: points[0], y: points[1] } : null;
    [x, y] = points.slice(-2);
    if (kind === 'M') [sx, sy] = [x, y];
    return points;
  });
}
const isSamePath = (before, after, room) => { const [a, b] = [walk(before), walk(after)]; assert.equal(b.length, a.length, after); a.forEach((points, i) => points.forEach((value, j) => assert.ok(Math.abs(value - b[i][j]) <= room, `${before}\n${after}\nstep ${i}: ${points} and ${b[i]}`))); };

describe('drawings', () => {
  it('shortens paths without moving anything', () => {
    for (const d of ['M 10.123456 20.654321 L 30.5 20.654321 L 30.5 40 C 30.5 45.5 26 50 20.5 50 C 15 50 10.5 45.5 10.5 40 Z M 5 5 h 3.33333 v 0.5 l -0.25 -0.75', 'm1 1 2 2 3-3zm5 5a1 1 0 0110 10 2 2 0 1 0-4-4z', 'M0 0Q5 10 10 0Q15-10 20 0T40 0', 'M100 100c.1.2.3.4.5.6s.7.8.9 1', 'M.5.5.75.75-.25-.25']) {
      const short = shortenPath(d, 2);
      assert.ok(short.length <= d.length, `${d} → ${short}`);
      isSamePath(d, short, 0.0101);
    }
    assert.equal(shortenPath('M 10 10 L 20 10 L 20 20 L 10 20 Z'), 'M10 10h10v10H10z');
  });
  it('does not let roundings add up', () => { const d = `M0 0${'l0.333333 0.333333'.repeat(300)}`; isSamePath(d, shortenPath(d, 1), 0.0501); });
  it('leaves out what editors wrote, and keeps words, styles and names', () => {
    const svg = `<?xml version="1.0"?>\n<!-- made by hand -->\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://x" xmlns:rdf="http://y" xmlns:sodipodi="http://z" viewBox="0 0 24 24" version="1.1">\n  <metadata><rdf:RDF><a/></rdf:RDF></metadata>\n  <sodipodi:namedview id="v"><inkscape:grid/></sodipodi:namedview>\n  <title>A sun</title>\n  <g inkscape:label="Layer"></g>\n  <circle cx="12.00001" cy="12" r="4.123456" fill="#FFCC00"></circle>\n  <text x="1">two  words</text>\n</svg>`;
    assert.equal(shrinkSvg(svg), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><title>A sun</title><circle cx="12" cy="12" r="4.12" fill="#FC0"/><text x="1">two  words</text></svg>');
    assert.deepEqual([1, 24, 1000].map(digitsFor), [4, 2, 1]);
    assert.throws(() => shrinkSvg('<html></html>'), /no drawing/);
  });
  it('goes by what a short name stands for, and keeps shares exact', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/1999/xlink" xmlns:i="http://ns.adobe.com/Illustrator" viewBox="0 0 5000 5000"><radialGradient id="a" cx="22.764%" r=".13579"/><use x:href="#b" i:layer="1"/><g transform="scale(100)"><path d="M1.12345 2.5L3 4"/></g></svg>';
    assert.equal(shrinkSvg(svg), '<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/1999/xlink" viewBox="0 0 5000 5000"><radialGradient id="a" cx="22.764%" r=".1358"/><use x:href="#b"/><g transform="scale(100)"><path d="M1.12 2.5 3 4"/></g></svg>');
    assert.equal(shrinkSvg('<!DOCTYPE svg [<!ENTITY ns "http://www.w3.org/2000/svg">]><svg xmlns="&ns;" viewBox="0 0 9 9"/>'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"/>');
  });
  it('writes a React component', () => {
    const code = asComponent('<svg xmlns="http://x" class="icon" viewBox="0 0 1 1"><path stroke-width="2" style="fill:red;stroke-linecap:round" d="M0 0"/></svg>', 'arrow-left 2.svg');
    assert.equal(code, 'export function ArrowLeft2(props) {\n  return (\n    <svg xmlns="http://x" className="icon" viewBox="0 0 1 1" {...props}><path strokeWidth="2" style={{ fill: "red", strokeLinecap: "round" }} d="M0 0"/></svg>\n  );\n}\n');
  });
});

describe('3D files', () => {
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }], nodes: [{ mesh: 0, children: [2] }, { mesh: 0 }, { mesh: 1 }], meshes: [{ name: 'Wall', primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }, { primitives: [{ attributes: { POSITION: 0 }, material: 0, mode: 5 }] }], accessors: [{ bufferView: 0, count: 8 }, { bufferView: 1, count: 36 }], bufferViews: [{ buffer: 0, byteLength: 5 }, { buffer: 0, byteOffset: 8, byteLength: 4 }], buffers: [{ uri: 'data.bin', byteLength: 12 }], images: [{ uri: 'tex/a%20b.png' }], textures: [{ source: 0 }], materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }] };
  const files = { 'data.bin': Uint8Array.from([1, 2, 3, 4, 5, 0, 0, 0, 9, 8, 7, 6]), 'tex/a b.png': Uint8Array.from([42, 43, 44]) };
  const pack = () => packGltf(json, async (path) => files[path] || null);
  it('counts triangles and draw calls the way the scene uses them', () => { const { triangles, drawCalls, joined, parts } = countModel({ json }); assert.deepEqual([triangles, drawCalls, joined, parts[0]], [30, 3, 2, { name: 'Wall', triangles: 24, drawCalls: 2, times: 2 }]); });
  it('joins loose files, writes and reads them again', async () => {
    const { json: packed, bin } = readGlb(writeGlb((await pack()).model)), [picture] = picturesOf({ json: packed, bin });
    assert.deepEqual([[...picture.bytes], picture.type, picture.roles], [[42, 43, 44], 'image/png', ['colour']]);
    assert.deepEqual([...bin.subarray(8, 12)], [9, 8, 7, 6]);
    await assert.rejects(() => packGltf(json, async () => null), /data\.bin, tex\/a%20b\.png is missing|data\.bin/);
  });
  it('replaces a picture and keeps everything else', async () => {
    const next = replacePictures((await pack()).model, new Map([[0, { bytes: Uint8Array.from([1, 1]), type: 'image/webp' }]])), views = next.json.bufferViews, part = (i) => [...next.bin.subarray(views[i].byteOffset, views[i].byteOffset + views[i].byteLength)];
    assert.deepEqual([part(0), part(1), part(2)], [[1, 2, 3, 4, 5], [9, 8, 7, 6], [1, 1]]);
    assert.deepEqual([next.json.textures[0], next.json.extensionsRequired], [{ extensions: { EXT_texture_webp: { source: 0 } } }, ['EXT_texture_webp']]);
    const back = replacePictures(next, new Map([[0, { bytes: Uint8Array.from([2]), type: 'image/jpeg' }]]));
    assert.equal(back.json.textures[0].source, 0);
  });
  it('says no to other files', () => { assert.throws(() => readGlb(new Uint8Array(40)), /not a \.glb/); });
});

describe('pictures, budgets and the tuner', () => {
  const noise = (seed) => Uint8ClampedArray.from({ length: 64 * 64 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (Math.imul(i + seed, 2654435761) >>> 24)));
  it('finds the place that is damaged most', () => {
    const before = noise(1), after = before.slice();
    assert.equal(compare(before, after, 64, 64).worst.score, 1);
    for (let y = 40; y < 56; y += 1) for (let x = 36; x < 60; x += 1) for (let c = 0; c < 3; c += 1) after[(y * 64 + x) * 4 + c] = 128;
    const { worst, average } = compare(before, after, 64, 64);
    assert.deepEqual([worst.x, worst.y, worst.score < 0.8, average > worst.score], [32, 32, true, true]);
    assert.deepEqual(hardestPlaces(compare(before, after, 64, 64), 32, 1).map(({ x, y }) => [x, y]), [[32, 32]]);
  });
  it('looks for the smallest quality that looks the same', async () => { assert.equal((await smallestQuality(async (quality) => ({ damage: { worst: { score: quality >= 61 ? LOOKS_SAME : 0.5 } } }), { steps: 8 })).quality, 61); });
  it('adds up a page and says what is over', () => {
    const used = usedBy([{ drawCalls: 30, triangles: 1000, memory: 20e6, bytes: 1e6, times: 4 }]), [calls, , memory] = judgeBudget(used, TARGETS[0].limits);
    assert.deepEqual([calls.used, calls.isOver, memory.used], [120, true, 20]);
    assert.equal(Math.round(textureMemory({ width: 1024, height: 1024 }) / 1e6), 6);
  });
  it('sorts files and writes sizes', () => {
    const file = (name, size = 1) => ({ name, size }), sorted = sortFiles([file('a.PNG'), file('b.txt'), file('c.svg', 9e6), file('m.gltf'), file('m.bin')]);
    assert.deepEqual([sorted.assets.map(({ kind }) => kind), sorted.tooBig, [...sorted.others.keys()]], [['picture', 'model'], ['c.svg'], ['a.PNG', 'b.txt', 'c.svg', 'm.bin']]);
    assert.deepEqual([sizeText(999), sizeText(1500), sizeText(2.5e6), savedText(100, 39), savedText(100, 120)], ['999 B', '1.5 KB', '2.5 MB', '61% smaller', '20% bigger']);
  });
  it('writes code that can be pasted', () => {
    assert.ok(Math.abs(curveAt([0, 0, 1, 1], 0.3) - 0.3) < 0.001);
    assert.match(curveCode({ points: [0.16, 1, 0.3, 1], duration: 400 })[1][1], /duration-400 ease-\[cubic-bezier\(0\.16,1,0\.3,1\)\]/);
    const gradient = { kind: 'linear', angle: 135, space: 'oklch', stops: [{ color: '#fff000', at: 100 }, { color: '#000fff', at: 0 }] };
    assert.equal(gradientCss(gradient), 'linear-gradient(135deg in oklch, #000fff 0%, #fff000 100%)');
    assert.match(gradientCode(gradient)[1][1], /"bg-linear-135\/oklch from-\[#000fff\] from-0% to-\[#fff000\] to-100%"/);
    assert.match(gradientCode({ ...gradient, kind: 'radial' })[1][1], /"bg-radial-\[circle_at_center_in_oklch\] from-/);
    const source = "import { color } from 'three/tsl';\n\nexport const flow = color;\n", [, [, three], [, react]] = shaderCode(SHADERS[0], source);
    assert.match(three, /^import \* as THREE from 'three\/webgpu';\nimport \{ color \} from 'three\/tsl';\n\nconst flow = color;/);
    assert.match(react, /export function Shader/);
  });
});
