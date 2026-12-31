import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse } from '@babel/parser';
import { compile } from 'tailwindcss';
import {
  CURVES, curveAt, curveCode, DEFAULT_GRADIENT, gradientCode, gradientCss, GRADIENTS,
  PALETTES, paletteStops, SHADERS, shaderCode, tunerFile,
} from '../src/core/assets/tuner.js';

function checkModules(list) {
  for (const [format, code] of list) {
    if (format === 'CSS') continue;
    const { program } = parse(code, { sourceType: 'module', plugins: ['jsx'] });
    assert.ok(program.body.some(({ type }) => type === 'ExportNamedDeclaration'), format);
    assert.match(tunerFile('sample', format), /^sample-[a-z]+\.(jsx|js)$/);
  }
}

test('each curve supplies editable cubic control points and valid component exports', () => {
  assert.equal(new Set(CURVES.map(([, points]) => points.join())).size, 12);
  for (const [, points] of CURVES) {
    for (const x of [points[0], points[2]]) assert.ok(0 <= x && x <= 1);
    assert.ok(Math.abs(curveAt(points, 0)) < 0.001);
    assert.ok(Math.abs(curveAt(points, 1) - 1) < 0.001);
    const list = curveCode({ points, duration: 850 });
    assert.ok(list[0][1].includes(`850ms cubic-bezier(${points.join(', ')})`));
    assert.match(list[2][1], /duration: 0.85/);
    checkModules(list);
  }
});

test('gradient kinds have distinct output and the preview agrees with CSS, React and Tailwind', async () => {
  const { build } = await compile('@tailwind utilities;');
  const css = new Set();
  for (const kind of GRADIENTS) {
    const gradient = { ...DEFAULT_GRADIENT, kind, x: 20, y: 60, repeats: 4 };
    const current = gradientCss(gradient), list = gradientCode(gradient);
    css.add(current);
    for (const i of [0, 2]) assert.ok(list[i][1].includes(current));
    checkModules(list);
    const classes = list[1][1].match(/className="([^"]+)"/)[1].split(' ');
    const output = build(classes);
    if (kind !== 'linear') assert.ok(output.includes(current.replaceAll(', ', ',')), kind);
    else assert.match(output, /135deg in oklch/);
  }
  assert.equal(css.size, 8);
  assert.equal(tunerFile('stripes', 'CSS'), 'stripes.css');
});

test('mirroring and repeating never change the editable stops or shift the tile period', () => {
  const stops = [{ color: '#ffffff', at: 80 }, { color: '#000000', at: 20 }];
  const edit = { ...DEFAULT_GRADIENT, stops, angle: 12, space: 'srgb', repeats: 4 };
  assert.equal(gradientCss({ ...edit, kind: 'mirror' }), 'linear-gradient(12deg, #000000 10%, #ffffff 40%, #ffffff 60%, #000000 90%)');
  assert.equal(gradientCss({ ...edit, kind: 'rings' }), 'repeating-radial-gradient(circle at center, #000000 0%, #000000 5%, #ffffff 20%, #ffffff 25%)');
  assert.equal(gradientCss({ ...edit, kind: 'rays', x: 0, y: 100 }), 'repeating-conic-gradient(from 12deg at 0% 100%, #000000 0%, #000000 5%, #ffffff 20%, #ffffff 25%)');
  assert.deepEqual(stops.map(({ at }) => at), [80, 20]);
  for (const [, colors, positions] of PALETTES) {
    const stops = paletteStops(colors, positions);
    assert.deepEqual(stops.map((s) => s.color), colors);
    assert.deepEqual([stops[0].at, stops.at(-1).at], [0, 100]);
    assert.equal(new Set(stops.map((s) => s.id)).size, colors.length);
  }
});

test('each shader exports the same implementation and edited values for all three formats', async () => {
  assert.equal(new Set(SHADERS.map(({ id }) => id)).size, 9);
  for (const { id, on } of SHADERS) {
    const file = new URL(`../src/shaders/${id}.js`, import.meta.url);
    assert.equal(typeof (await import(file))[id], 'function');
    const values = { low: '#000102', high: '#ddddff', size: 8, speed: 0, strength: 1.55 };
    const list = shaderCode({ id, on, values }, await readFile(file, 'utf8'));
    checkModules(list);
    for (const [, code] of list) {
      assert.ok(code.includes(`const ${id} = Fn(`));
      assert.ok(code.includes(`${id}({ low: '#000102', high: '#ddddff', size: 8, speed: 0, strength: 1.55 })`));
    }
    assert.ok(list[1][1].includes(on === 'ball' ? 'IcosahedronGeometry' : 'PlaneGeometry'));
  }
});
