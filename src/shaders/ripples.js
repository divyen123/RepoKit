import { color, Fn, mix, sin, time, uv } from 'three/tsl';

export const ripples = Fn(({ low, high, size, speed, strength }) => {
  const away = uv().sub(0.5).length();
  const wave = sin(away.mul(size).mul(3).sub(time.mul(speed).mul(3))).mul(0.5).add(0.5);
  return mix(color(low), color(high), wave.pow(1.6).mul(away.oneMinus()).mul(strength).clamp(0, 1));
});
