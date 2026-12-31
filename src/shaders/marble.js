import { color, Fn, mix, mx_noise_float, normalView, positionLocal, sin, time, vec3 } from 'three/tsl';

export const marble = Fn(({ low, high, size, speed, strength }) => {
  const p = positionLocal.add(vec3(0, time.mul(speed), 0));
  const noise = mx_noise_float(p.mul(1.8)).add(mx_noise_float(p.mul(4)).mul(0.32));
  const veins = sin(p.y.add(p.x.mul(0.45)).mul(size).add(noise.mul(strength).mul(4))).abs();
  const light = normalView.dot(vec3(-0.45, 0.55, 0.7)).clamp(0, 1).mul(0.77).add(0.23);
  return mix(color(low), color(high), veins.pow(0.65)).mul(light);
});
