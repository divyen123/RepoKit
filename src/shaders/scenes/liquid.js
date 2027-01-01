import { cos, mix, sin, uv } from 'three/tsl';

export function buildScene({ base, tint, highlight, clock, point, detail }) {
  const p = uv().sub(0.5).sub(point.mul(0.28));
  const t = clock.mul(0.85);
  const seam = sin(p.x.mul(5).add(t)).mul(0.42).add(p.y);
  const fold = sin(seam.mul(detail).add(cos(p.x.mul(7).sub(t)))).mul(0.5).add(0.5);
  const sheen = sin(seam.mul(4).add(p.x.mul(6)).sub(t)).mul(0.5).add(0.5);
  const fabric = mix(base, tint, fold.mul(0.84).add(0.16));
  return mix(fabric, highlight, sheen.pow(3).mul(fold).mul(0.94)).mul(uv().y.mul(0.4).add(0.6));
}
