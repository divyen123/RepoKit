import { atan, color, Fn, mix, sin, time, uv } from 'three/tsl';

export const flare = Fn(({ low, high, size, speed, strength }) => {
  const p = uv().sub(0.5), radius = p.length();
  const angle = atan(p.y, p.x).sub(time.mul(speed)).add(radius.mul(strength));
  const rays = sin(angle.mul(size.round().max(1))).mul(0.5).add(0.5).pow(3);
  const glow = radius.mul(2).oneMinus().clamp(0, 1);
  return mix(color(low), color(high), glow.pow(3).add(rays.mul(glow.mul(0.8).add(0.2))).clamp(0, 1));
});
