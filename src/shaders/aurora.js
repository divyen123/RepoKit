import { color, Fn, mix, sin, time, uv } from 'three/tsl';

export const aurora = Fn(({ low, high, size, speed, strength }) => {
  const x = uv().x.mul(size), t = time.mul(speed);
  const arc = sin(x.add(t)).mul(0.2).add(sin(x.mul(2.7).sub(t)).mul(0.08));
  const height = uv().y.sub(arc).sub(0.42);
  const glow = height.abs().mul(3.6).oneMinus().clamp(0, 1).pow(2);
  const streaks = sin(x.mul(24).add(t).add(sin(x.mul(17).sub(t)))).mul(0.16).add(0.84);
  return mix(color(low), color(high), glow.mul(streaks).mul(strength).clamp(0, 1));
});
