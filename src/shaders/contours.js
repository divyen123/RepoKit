import { color, Fn, mix, mx_noise_float, time, uv, vec3 } from 'three/tsl';

export const contours = Fn(({ low, high, size, speed, strength }) => {
  const p = vec3(uv().mul(size), time.mul(speed));
  const elevation = mx_noise_float(p).add(mx_noise_float(p.mul(2)).mul(0.22));
  const distance = elevation.mul(6).fract().sub(0.5).abs();
  const line = distance.sub(strength.mul(0.045)).smoothstep(0, 0.05).oneMinus();
  return mix(color(low), color(high), line);
});
