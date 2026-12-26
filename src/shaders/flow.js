import { color, Fn, mix, mx_noise_float, time, uv, vec3 } from 'three/tsl';

export const flow = Fn(({ low, high, size, speed, strength }) => {
  const place = vec3(uv().mul(size), time.mul(speed));
  const bend = mx_noise_float(place).mul(strength);
  const shade = mx_noise_float(place.add(vec3(bend, bend.mul(0.7), 0))).mul(0.5).add(0.5);
  return mix(color(low), color(high), shade.smoothstep(0.15, 0.85));
});
