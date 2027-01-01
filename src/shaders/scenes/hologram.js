import { cos, mix, sin, uv, vec2 } from 'three/tsl';

export function buildScene({ base, tint, highlight, clock, point, detail }) {
  const p = uv().sub(0.5);
  const t = clock.mul(0.55);
  const shift = point.x.add(point.y.mul(0.6)).add(sin(t).mul(0.6));
  const arc = p.sub(vec2(0.32, 0.27)).length();
  const band = arc.mul(detail).add(p.x.mul(2.6)).add(shift).add(p.y);
  const hue = sin(band.mul(3.6)).mul(0.5).add(0.5);
  const foil = mix(tint, highlight, hue);
  const glint = cos(band.mul(5.2).sub(t)).mul(0.5).add(0.5).pow(14);
  const etch = sin(arc.mul(260).add(shift)).mul(0.07).add(0.86);
  const body = mix(base, foil, cos(band).mul(0.38).add(0.57));
  return body.mul(etch).add(glint.mul(0.44));
}
