import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parse } from '@babel/parser';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { SCENES, SHAPES } from '../src/core/assets/scenes/catalog.js';
import { sceneCode, sceneFiles } from '../src/core/assets/scenes/export.js';
import { SHADERS, tunerFile } from '../src/core/assets/tuner.js';

const source = (file) => readFile(new URL('../src/' + file, import.meta.url), 'utf8');
const shared = {
  player: await source('page/scenePlayer.js'),
  frame: await source('page/sceneFrame.js'),
  css: await source('modules/asset-workbench/scenes/frame.css'),
};
const preset = (id) => SCENES.find((item) => item.id === id).initial;
const factory = async (id) => (await import(`../src/shaders/scenes/${id}.js`)).buildScene;
const exportsFor = async (values) => sceneCode(values, { ...shared, shader: await source(`shaders/scenes/${values.id}.js`) });

function uniforms() {
  return {
    base: uniform(new THREE.Color()), tint: uniform(new THREE.Color()), highlight: uniform(new THREE.Color()),
    clock: uniform(0), point: uniform(new THREE.Vector2()), aspect: uniform(1), light: uniform(1), detail: uniform(1),
  };
}

describe('Interactive shaders and 3D scenes', () => {
  it('keeps ten independent presets separate from the original shader library', () => {
    const ids = new Set(SCENES.map((item) => item.id));
    assert.equal(ids.size, 10);
    assert.ok(SHADERS.every(({ id }) => !ids.has(id)));
    for (const { id, control: [, min, max, step], initial } of SCENES) {
      assert.equal(initial.id, id);
      assert.ok(step > 0 && initial.detail >= min && initial.detail <= max);
      assert.deepEqual([initial.resolution, initial.fps, initial.pointer], [1, 30, true]);
    }
  });

  it('constructs each material or animated scene without a DOM or an external asset', async () => {
    for (const { id, initial } of SCENES) {
      const scene = new THREE.Scene();
      const build = await factory(id);
      const result = build(uniforms(), scene, THREE, initial);
      if (initial.zoom) {
        assert.equal(typeof result, 'function');
        result(1, initial);
        scene.updateMatrixWorld();
        const box = new THREE.Box3().setFromObject(scene);
        assert.ok(!box.isEmpty() && Number.isFinite(box.max.y), id);
      } else assert.ok(result.isNode, id);
    }
  });

  it('changes particle density in one instanced mesh and leaves the original positions intact', async () => {
    const scene = new THREE.Scene(), initial = preset('particles');
    const update = (await factory('particles'))(uniforms(), scene, THREE, initial);
    const stars = scene.children[0], positions = stars.instanceMatrix.array.slice();
    assert.ok(stars.isInstancedMesh);
    update(1, { ...initial, detail: 100 });
    assert.equal(stars.count, 100);
    update(2, { ...initial, detail: 2400 });
    assert.equal(stars.count, 2400);
    assert.deepEqual(stars.instanceMatrix.array, positions);
  });

  it('animates all three shape variants and updates material settings without rebuilding them', async () => {
    const make = await factory('geometry');
    for (const shape of SHAPES) {
      const scene = new THREE.Scene(), u = uniforms();
      const update = make(u, scene, THREE, { ...preset('geometry'), shape });
      const object = scene.children[0], model = object.children[0];
      const before = object.rotation.clone();
      u.tint.value.set('#abc123');
      update(3, { detail: 0.65 });
      assert.equal(model.material.roughness, 0.65);
      assert.equal(model.material.color.getHexString(), 'abc123');
      assert.ok(!object.rotation.equals(before));
    }
  });
});

describe('Interactive scene exports', () => {
  it('includes the selected shader and the edited options in both independent modules and each starter', async () => {
    for (const { id, initial } of SCENES) {
      const settings = { ...initial, pointer: false, speed: 1.8, light: 0.85, fps: 24, resolution: 0.6 };
      const files = await exportsFor(settings), archive = sceneFiles(settings, files);
      assert.deepEqual(files.map(([format]) => format), ['Three.js', 'React']);
      for (const [format, text] of files) {
        const ast = parse(text, { sourceType: 'module', plugins: ['jsx'] });
        const imports = ast.program.body.filter((node) => node.type === 'ImportDeclaration');
        assert.ok(imports.every(({ source }) => ['three/webgpu', 'three/tsl', 'react'].includes(source.value)));
        assert.ok(text.includes(await source(`shaders/scenes/${id}.js`).then((s) => s.trim())));
        assert.ok(text.includes(JSON.stringify(settings, null, 2)));
        assert.match(text, /prefers-reduced-motion/);
        assert.match(text, /renderer.dispose\(\)/);
        assert.equal(archive[tunerFile('scene-' + id, format)], text);
      }
      assert.ok(archive['index.html'].includes('scene-' + id + '-three.js'));
      assert.equal(JSON.parse(archive['package.json']).dependencies.three, '0.' + THREE.REVISION + '.0');
      assert.match(archive['README.md'], /npm run dev/);
    }
  });

  it('treats editable labels as text when pasted into a script or JSX', async () => {
    const text = 'He said "yes" </script> ${x} & \n';
    for (const id of ['liquid', 'hologram']) {
      for (const [, code] of await exportsFor({ ...preset(id), text })) {
        assert.doesNotMatch(code, /<\/script>/i);
        assert.match(code, /title.textContent/);
        parse(code, { sourceType: 'module', plugins: ['jsx'] });
      }
    }
  });
});
