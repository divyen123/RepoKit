import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { makeFrame } from './sceneFrame.js';

// One renderer per mounted view. Presets share its canvas, never its listeners or materials.
export function createPlayer(host, { onChange = () => {}, onAction = () => {} } = {}) {
  const canvas = document.createElement('canvas');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const u = {
    base: uniform(new THREE.Color()), tint: uniform(new THREE.Color()), highlight: uniform(new THREE.Color()),
    clock: uniform(0), point: uniform(new THREE.Vector2()), aspect: uniform(1), light: uniform(1), detail: uniform(1),
  };
  let renderer, engine, frame, settings, scene, camera, update, light;
  let request, visible = true, disposed = false, failed = false, paused = reduced.matches;
  let last = 0, width = 0, height = 0;
  function notify() {
    if (!disposed) onChange({ engine, failed, paused, reduced: reduced.matches, width: canvas.width, height: canvas.height });
  }
  function fail(error) {
    failed = error?.message || 'Could not draw the 3D view.';
    cancelAnimationFrame(request);
    notify();
  }
  function schedule() {
    if (!disposed && engine && frame && !failed && visible && !document.hidden && !request) {
      request = requestAnimationFrame(draw);
    }
  }
  function draw(now) {
    request = null;
    if (!visible || document.hidden || !width || !height || disposed || failed) return;
    if (!paused && last && now - last < 1000 / settings.fps - 1) { schedule(); return; }
    if (!paused && last) u.clock.value += Math.min(0.1, (now - last) / 1000) * settings.speed;
    last = now;
    try {
      const { x, y } = u.point.value;
      if (camera.isPerspectiveCamera) {
        const angle = settings.angle * Math.PI / 180 + x * 0.68;
        const elevation = settings.elevation * Math.PI / 180 + y * 0.38;
        const distance = (settings.id === 'product' ? 6.4 : 5) / Math.min(1, camera.aspect) * 100 / settings.zoom;
        camera.position.setFromSphericalCoords(distance, Math.PI / 2 - elevation, angle);
        camera.lookAt(0, 0, 0);
        light.intensity = settings.light * 2.8;
        light.position.set(-3 + 3 * x, 4 + y, 4);
        update(u.clock.value, settings);
      }
      if (settings.id === 'hologram') {
        frame.root.style.transform = `perspective(900px) rotateX(${y * 14}deg) rotateY(${x * 16}deg)`;
      }
      renderer.render(scene, camera);
    } catch (error) { fail(error); return; }
    if (!paused) schedule();
  }

  function resize() {
    if (!frame || disposed) return;
    width = frame.root.clientWidth;
    height = frame.root.clientHeight;
    if (!width || !height || !engine) return;
    const ratio = Math.min(settings.resolution, Math.sqrt(3000000 / (width * height)), 4096 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
    if (w !== canvas.width || h !== canvas.height) renderer.setSize(w, h, false);
    u.aspect.value = width / height;
    if (camera.isPerspectiveCamera) {
      camera.aspect = u.aspect.value;
      camera.updateProjectionMatrix();
    }
    notify();
    schedule();
  }
  function point(x, y) {
    if (!settings.pointer) return;
    u.point.value.set(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)));
    schedule();
  }
  function move(event) {
    if (!settings.pointer) return;
    const box = frame.root.getBoundingClientRect();
    point((event.clientX - box.left) * 2 / (box.width || 1) - 1, 1 - (event.clientY - box.top) * 2 / (box.height || 1));
  }
  function centre() { point(0, 0); }
  function key(event) {
    if (!settings.pointer) return;
    const { x, y } = u.point.value;
    const target = { ArrowRight: [x + 0.2, y], ArrowLeft: [x - 0.2, y], ArrowDown: [x, y - 0.2], ArrowUp: [x, y + 0.2], Home: [0, 0] }[event.key];
    if (target) { event.preventDefault(); point(...target); }
  }
  function pause(value) { paused = value; last = 0; notify(); schedule(); }
  function preference() { pause(reduced.matches); }
  function visibility() { last = 0; schedule(); }
  const size = new ResizeObserver(resize);
  const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; visibility(); });
  seen.observe(host);
  reduced.addEventListener('change', preference);
  document.addEventListener('visibilitychange', visibility);

  function release() {
    size.disconnect();
    scene?.traverse((item) => {
      if (item.isInstancedMesh) item.dispose();
      item.geometry?.dispose();
      item.material?.dispose();
    });
    frame?.root.remove();
  }
  function setup(build) {
    release();
    frame = makeFrame(canvas, settings, onAction);
    host.append(frame.root);
    size.observe(frame.root);
    frame.root.onpointermove = move;
    frame.root.onpointerdown = move;
    frame.root.onpointerleave = frame.root.onpointercancel = frame.root.onblur = centre;
    frame.root.onkeydown = key;
    u.clock.value = last = 0;
    u.point.value.set(0, 0);
    scene = new THREE.Scene();
    const result = build(u, scene, THREE, settings);
    if (settings.zoom) {
      camera = new THREE.PerspectiveCamera(39, 1, 0.1, 100);
      light = new THREE.DirectionalLight(0xffffff, 2.8);
      const rim = new THREE.DirectionalLight(0xf1edff, 3.4);
      rim.position.set(4, 3, -2);
      scene.add(light, rim, new THREE.HemisphereLight(0xffffff, 0x716fa8, 1.55));
      update = result;
    } else {
      camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 5);
      camera.position.z = 1;
      const material = new THREE.MeshBasicNodeMaterial();
      material.colorNode = result.mul(u.light);
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    }
  }
  async function start() {
    try {
      renderer = new THREE.WebGPURenderer({ canvas, antialias: true, alpha: true });
      await renderer.init();
      if (disposed) { renderer.dispose(); return; }
      engine = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
      renderer.setClearColor(0x000000, 0);
      resize();
    } catch (error) { fail(error); }
  }
  start();

  return {
    pause,
    set(build, options) {
      const rebuild = !settings || settings.id !== options.id || settings.shape !== options.shape;
      const rescale = settings?.resolution !== options.resolution || options.text !== settings?.text;
      settings = options;
      if (rebuild) setup(build);
      frame.style(settings);
      for (const key of ['base', 'tint', 'highlight']) u[key].value.set(settings[key]);
      u.light.value = settings.light;
      u.detail.value = settings.detail;
      if (!settings.pointer) u.point.value.set(0, 0);
      if (rebuild || rescale) resize();
      schedule();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(request);
      reduced.removeEventListener('change', preference);
      document.removeEventListener('visibilitychange', visibility);
      seen.disconnect();
      release();
      if (engine) renderer.dispose();
    },
  };
}
