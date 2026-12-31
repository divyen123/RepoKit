import { color, Fn, mix, sin, time, uv, vec2 } from 'three/tsl';

export const halftone = Fn(({ low, high, size, speed, strength }) => {
  const grid = uv().mul(size).mul(2);
  const distance = grid.fract().sub(0.5).length();
  const phase = grid.floor().dot(vec2(0.28, 0.42)).sub(time.mul(speed).mul(3));
  const radius = sin(phase).mul(0.18).add(0.27).mul(strength).min(0.68);
  const dot = distance.sub(radius).smoothstep(0, 0.04).oneMinus();
  return mix(color(low), color(high), dot);
});
