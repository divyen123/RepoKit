import { mix, mx_noise_float, sin, uv, vec2, vec3 } from 'three/tsl';

export function buildScene({ base, tint, highlight, clock, point, detail, aspect }) {
  const p = uv().sub(0.5).sub(point.mul(0.3)).mul(vec2(aspect, 1));
  const t = clock.mul(0.23);
  const distortion = mx_noise_float(vec3(p.mul(2.5), t));
  const cloud = mx_noise_float(vec3(p.mul(3.5).add(distortion), t.negate()));
  const n = cloud.add(distortion).mul(0.38).add(0.46).clamp();
  const grain = sin(p.mul(530).div(detail).floor().dot(vec2(12.9898, 78.233)).add(t)).mul(43758.54).fract();
  const paper = mix(base, tint, n.smoothstep(0.2, 0.8));
  const ink = mix(paper, highlight, n.smoothstep(0.64, 1));
  return ink.mul(grain.mul(0.7).add(0.65));
}
