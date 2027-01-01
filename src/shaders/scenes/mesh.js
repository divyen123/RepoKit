import { cos, mix, sin, uv, vec2 } from 'three/tsl';

// Two moving colour fields share a fold that bends towards the pointer.
export function buildScene({ base, tint, highlight, clock, point, detail }) {
  const p = uv().sub(0.5).mul(detail).sub(point.mul(0.38));
  const t = clock.mul(0.55);
  const warp = vec2(sin(p.y.mul(2).add(t)), cos(p.x.mul(1.7).sub(t))).mul(0.48);
  const q = p.add(warp);
  const a = sin(q.x.mul(2.3).add(t).add(q.y)).mul(0.5).add(0.5);
  const b = cos(q.y.mul(1.8).sub(t).sub(q.x)).mul(0.5).add(0.5);
  const ribbon = sin(q.y.mul(2.7).add(q.x).add(t)).mul(0.5).add(0.5);
  const field = mix(base, tint, a.mul(0.86).add(ribbon.mul(0.14)));
  return mix(field, highlight, b.pow(2).mul(ribbon.mul(0.6).add(0.4)));
}
