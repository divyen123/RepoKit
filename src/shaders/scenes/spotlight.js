import { cos, mix, sin, uv, vec2 } from 'three/tsl';

export function buildScene({ base, tint, highlight, clock, point, detail, aspect }) {
  const scale = vec2(aspect, 1);
  const p = uv().sub(0.5).mul(scale);
  const t = clock.mul(0.6);
  const centre = point.mul(scale).mul(0.5).add(vec2(cos(t), sin(t.mul(1.4))).mul(0.045));
  const d = p.sub(centre).length().div(detail);
  const bloom = d.smoothstep(0, 1.2).oneMinus().pow(2);
  const tile = p.mul(22).fract().sub(0.5).abs();
  const wire = tile.x.max(tile.y).smoothstep(0.45, 0.49);
  const dot = tile.length().smoothstep(0.04, 0.085).oneMinus();
  const wall = mix(base, tint, bloom.mul(0.58).add(0.012));
  return mix(wall, highlight, dot.add(wire.mul(0.29)).mul(bloom).add(bloom.pow(4).mul(0.5)));
}
