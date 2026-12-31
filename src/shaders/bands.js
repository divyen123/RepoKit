import { color, Fn, mix, normalView, positionLocal, sin, time, vec3 } from 'three/tsl';

export const bands = Fn(({ low, high, size, speed, strength }) => {
  const p = positionLocal, t = time.mul(speed);
  const bend = sin(p.x.mul(3).add(t)).mul(p.z).mul(strength).mul(0.32);
  const stripe = sin(p.y.add(bend).mul(size).mul(2).sub(t)).mul(0.5).add(0.5);
  const light = normalView.dot(vec3(-0.4, 0.6, 0.69)).clamp(0, 1);
  return mix(color(low), color(high), stripe.pow(2)).mul(light.mul(0.7).add(0.3));
});
