import { instanceIndex, mix, uv } from 'three/tsl';

export function buildScene({ tint, highlight, light }, scene, THREE) {
  const count = 2400;
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const radius = uv().sub(0.5).length().mul(2);
  material.opacityNode = radius.smoothstep(0, 1).oneMinus().pow(2);
  material.colorNode = mix(tint, highlight, instanceIndex.mod(7).toFloat().div(6)).mul(light).mul(1.8);
  const stars = new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, count);
  const transform = new THREE.Matrix4();
  // A fixed spiral distribution keeps the same stars in place as density changes.
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt((i * 0.618033989) % 1) * 2.25;
    const a = (i % 5) * Math.PI * 0.4 + r * 2.2 + Math.sin(i * 12.42) * 0.35;
    const size = 0.032 + 0.11 * ((i * 0.47) % 1) ** 3;
    transform.makeScale(size, size, size);
    transform.setPosition(Math.cos(a) * r, Math.sin(a) * r, Math.sin(i * 2.17) * (1.2 - r * 0.35));
    stars.setMatrixAt(i, transform);
  }
  scene.add(stars);
  return (time, options) => {
    stars.count = options.detail;
    stars.rotation.set(-0.6 + 0.2 * Math.sin(time * 0.4), 0.26, time * 0.13);
  };
}
