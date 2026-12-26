import { color, Fn, mix, normalView, positionLocal, positionViewDirection, sin, time } from 'three/tsl';

export const rim = Fn(({ low, high, size, speed, strength }) => {
  const edge = normalView.dot(positionViewDirection).oneMinus().clamp(0, 1).pow(size);
  const pulse = sin(time.mul(speed).add(positionLocal.y.mul(3))).mul(0.15).add(1);
  return mix(color(low), color(high), edge.mul(strength).mul(pulse).clamp(0, 1));
});
