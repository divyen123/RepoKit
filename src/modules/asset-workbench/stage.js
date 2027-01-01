import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACO_GLTF_CONFIG, DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

// Draws with Three.js: on WebGPU where the browser has it, otherwise on WebGL 2. The decoders for packed models are part
// of RepoKit's own files, so nothing is loaded from other sites.

async function openRenderer(canvas) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, alpha: true });
  await renderer.init();
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  return { renderer, engine: renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2' };
}
function dispose(root) { root.traverse(({ geometry, material }) => { geometry?.dispose(); for (const item of [material].flat()) if (item) { for (const value of Object.values(item)) if (value?.isTexture) value.dispose(); item.dispose(); } }); }

/** A model before and after, seen by one camera and split by a line. */
export async function openModelStage(canvas) {
  const { renderer, engine } = await openRenderer(canvas), camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100), controls = new OrbitControls(camera, canvas), sides = [new THREE.Scene(), new THREE.Scene()], shown = [null, null], mixers = [null, null];
  const draco = new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG), ktx2 = new KTX2Loader().detectSupport(renderer), loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  const light = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment(), around = light.fromScene(room, 0.04).texture, timer = new THREE.Timer();
  let split = 0.5, isClosed = false, size = { width: 1, height: 1 }, isDirty = true;
  for (const scene of sides) { scene.environment = around; scene.environmentIntensity = 0.75; const sun = new THREE.DirectionalLight('#fff', 1.1); sun.position.set(3, 5, 4); scene.add(sun); }
  renderer.toneMapping = THREE.NeutralToneMapping; controls.enableDamping = true; renderer.autoClear = false; renderer.setClearColor('#000', 0);
  controls.addEventListener('change', () => { isDirty = true; });

  function draw(time) {
    timer.update(time); controls.update();
    for (const mixer of mixers) if (mixer) { mixer.update(timer.getDelta()); isDirty = true; }
    if (!isDirty || !shown[0]) return;
    isDirty = false;
    const line = shown[1] ? Math.round(size.width * split) : size.width;
    renderer.setScissorTest(false); renderer.clear();
    renderer.setScissorTest(true);
    if (line > 0) { renderer.setScissor(0, 0, line, size.height); renderer.render(sides[0], camera); }
    if (line < size.width) { renderer.setScissor(line, 0, size.width - line, size.height); renderer.render(sides[1], camera); }
  }
  renderer.setAnimationLoop(draw);

  return {
    engine,
    resize(width, height) { if (!width || !height) return; size = { width, height }; renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); isDirty = true; },
    setSplit(value) { split = value; isDirty = true; },
    poster() {
      if (!shown[0]) return null;
      // Capture the whole optimised view at the chosen angle, without the comparison divider.
      renderer.setScissorTest(false);
      renderer.clear();
      renderer.render(sides[shown[1] ? 1 : 0], camera);
      isDirty = true;
      return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    },
    /** `side` is 0 for before and 1 for after. */
    async show(side, bytes) {
      const old = shown[side], gltf = bytes ? await loader.parseAsync(bytes.slice().buffer, '') : null;
      if (isClosed) return;
      if (old) { sides[side].remove(old); dispose(old); }
      shown[side] = gltf?.scene || null; mixers[side] = null;
      if (gltf) {
        sides[side].add(gltf.scene);
        if (gltf.animations.length) { mixers[side] = new THREE.AnimationMixer(gltf.scene); mixers[side].clipAction(gltf.animations[0]).play(); }
        if (side === 0) {
          const box = new THREE.Box3().setFromObject(gltf.scene), middle = box.getCenter(new THREE.Vector3()), far = box.getSize(new THREE.Vector3()).length() || 1;
          camera.near = far / 200; camera.far = far * 20; camera.position.copy(middle).add(new THREE.Vector3(0.62, 0.32, 0.9).normalize().multiplyScalar(far * 1.35)); camera.updateProjectionMatrix();
          controls.target.copy(middle); controls.update();
        }
      }
      isDirty = true;
    },
    /** What the graphics card really draws for one side. */
    measure(side = 0) {
      const count = (scene) => { renderer.info.reset(); renderer.render(scene, camera); const { drawCalls, triangles } = renderer.info.render; return { drawCalls, triangles }; };
      renderer.setScissorTest(false);
      // Bringing the finished picture to the screen is a draw call too, but not one of the model.
      const own = count(new THREE.Scene()), all = count(sides[side]);
      isDirty = true;
      return { drawCalls: all.drawCalls - own.drawCalls, triangles: all.triangles - own.triangles };
    },
    turn(x, y) { const from = camera.position.clone().sub(controls.target), ball = new THREE.Spherical().setFromVector3(from); ball.theta += x; ball.phi = Math.min(Math.PI - 0.05, Math.max(0.05, ball.phi + y)); camera.position.copy(controls.target).add(from.setFromSpherical(ball)); controls.update(); isDirty = true; },
    close() { isClosed = true; renderer.setAnimationLoop(null); for (const model of shown) if (model) dispose(model); controls.dispose(); around.dispose(); light.dispose(); draco.dispose(); ktx2.dispose(); renderer.dispose(); },
  };
}

/** One renderer for all presets. Switch the mesh when the shader changes and update uniforms while dragging. */
export async function openShaderStage(canvas) {
  const { renderer, engine } = await openRenderer(canvas);
  const { uniform } = await import('three/tsl');
  const scene = new THREE.Scene(), isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ball = new THREE.PerspectiveCamera(40, 1, 0.1, 10), plane = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10);
  ball.position.z = 3.4;
  plane.position.z = 1;
  let camera, mesh, current, live;
  const draw = () => { if (mesh) renderer.render(scene, camera); };
  function release() {
    if (!mesh) return;
    scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh = null;
  }
  if (!isStill) renderer.setAnimationLoop(draw);
  return {
    engine,
    resize(width, height) {
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      ball.aspect = width / height;
      ball.updateProjectionMatrix();
      draw();
    },
    set({ on, values }, make) {
      if (make !== current) {
        release();
        const sphere = on === 'ball';
        camera = sphere ? ball : plane;
        const shape = sphere ? new THREE.IcosahedronGeometry(1, 12) : new THREE.PlaneGeometry(2, 2);
        live = Object.fromEntries(Object.entries(values).map(([name, value]) =>
          [name, uniform(typeof value === 'string' ? new THREE.Color(value) : value)]));
        const material = new THREE.MeshBasicNodeMaterial();
        material.colorNode = make(live);
        mesh = new THREE.Mesh(shape, material);
        scene.add(mesh);
        current = make;
      } else {
        for (const [name, value] of Object.entries(values)) {
          if (typeof value === 'string') live[name].value.set(value);
          else live[name].value = value;
        }
      }
      if (isStill) draw();
    },
    close() { renderer.setAnimationLoop(null); release(); renderer.dispose(); },
  };
}
