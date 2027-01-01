import { mix, mx_noise_float, normalLocal, normalView, positionLocal, positionViewDirection, sin, vec3 } from 'three/tsl';

export function buildScene({ base, tint, highlight, clock, point, detail, light }, scene, THREE) {
  const material = new THREE.MeshBasicNodeMaterial();
  const t = clock.mul(0.46);
  const spot = vec3(point, sin(t));
  const drift = mx_noise_float(positionLocal.mul(1.6).add(spot).add(t));
  material.positionNode = positionLocal.add(normalLocal.mul(drift.mul(detail).mul(0.34)));
  const rim = normalView.dot(positionViewDirection).abs().oneMinus().clamp();
  const field = mx_noise_float(positionLocal.mul(2.4).add(drift).sub(t));
  const thread = sin(field.mul(8).add(t)).abs().oneMinus().pow(4);
  const dust = mix(base, tint, field.mul(0.7).add(0.5).clamp());
  const glow = rim.pow(2).add(thread.mul(0.45)).clamp();
  material.colorNode = mix(dust, highlight, glow).mul(light);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(1.17, 96, 64), material);
  scene.add(orb);
  return (time) => { orb.rotation.y = time * 0.24; };
}
