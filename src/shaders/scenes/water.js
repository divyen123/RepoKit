import { cos, mix, sin, uv, vec2 } from 'three/tsl';

export function buildScene({ base, tint, highlight, clock, point, detail, aspect }) {
  const p = uv().sub(0.5).mul(vec2(aspect, 1));
  const offset = p.sub(point.mul(vec2(aspect, 1)).mul(0.5));
  const d = offset.length();
  const t = clock.mul(1.5);
  const wave = sin(d.mul(42).div(detail).sub(t.mul(2))).div(d.mul(3).add(1));
  const rippled = p.add(offset.div(d.add(0.01)).mul(wave).mul(0.052));
  const a = sin(rippled.x.mul(9).add(t)).add(cos(rippled.y.mul(12).sub(t)));
  const b = cos(rippled.y.mul(6).add(a).add(t)).add(sin(rippled.x.mul(7).sub(a)));
  const caustic = sin(a.add(b)).abs().oneMinus().pow(6);
  const pool = mix(base, tint, b.mul(0.19).add(wave.mul(0.17)).add(0.49).clamp());
  return mix(pool, highlight, caustic.mul(0.5).add(wave.max(0).pow(2).mul(0.62)).clamp());
}
