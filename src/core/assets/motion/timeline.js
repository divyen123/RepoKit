import { CURVES } from '../tuner.js';

const pose = (at, changes) => ({ at, x: 0, y: 0, scale: 100, rotate: 0, turn: 0, opacity: 100, ...changes });
const enter = (from) => [pose(0, from), pose(100)];
const pulse = (peak) => [pose(0), pose(44, peak), pose(100)];
const lift = { y: -14, scale: 105 };

export const TRIGGERS = {
  enter: 'On entrance', hover: 'On hover', click: 'On click', scroll: 'Scroll into view', exit: 'On exit', pointer: 'Follow pointer',
};
export const MOTION_PRESETS = [
  ['rise', 'Entrance', 'enter', 700, enter({ opacity: 0, y: 56, scale: 90 })],
  ['leave', 'Exit', 'exit', 450, [pose(0), pose(100, { opacity: 0, y: -36, scale: 90 })], 8],
  ['lift', 'Hover lift', 'hover', 350, [pose(0), pose(100, lift)]],
  ['pop', 'Click pop', 'click', 400, pulse({ scale: 82, rotate: -5 }), 9],
  ['reveal', 'Scroll reveal', 'scroll', 850, enter({ x: -90, opacity: 0 })],
  ['magnet', 'Magnetic', 'pointer', 300, [pose(0), pose(100, { x: 30, y: 22, scale: 106 })]],
  ['flip', 'Flip card', 'click', 1600, [pose(0), pose(38, { turn: 180 }), pose(62, { turn: 180 }), pose(100, { turn: 360 })], 9],
  ['float', 'Float', 'enter', 2200, [pose(0), pose(50, { y: -24, rotate: 3 }), pose(100)], 9],
  ['spring', 'Spring', 'enter', 950, [
    pose(0, { scale: 45, opacity: 0 }), pose(38, { scale: 114 }), pose(62, { scale: 94 }), pose(82, { scale: 102 }), pose(100),
  ], 8],
  ['bounce', 'Bounce', 'click', 1000, [
    pose(0), pose(22, { y: -72 }), pose(46, { scale: 96 }), pose(63, { y: -32 }), pose(78), pose(89, { y: -10 }), pose(100),
  ], 9],
  ['stagger', 'Stagger', 'enter', 650, enter({ opacity: 0, y: 46, scale: 88 })],
].map(([kind, label, trigger, duration, frames, curve = 0]) => ({
  kind, label, trigger, duration, frames, points: CURVES[curve][1],
  ...(kind === 'flip' && { back: 'Made with RepoKit' }),
  delay: 0, repeat: 0, loop: kind === 'float', stagger: kind === 'stagger' ? 160 : 0,
}));

export const LIMITS = { delay: [0, 4000], duration: [100, 5000], repeat: [0, 5], stagger: [0, 1000] };
export const MAX_FRAMES = 12;
export const lanes = (motion) => motion.kind === 'stagger' ? 3 : 1;
export const iterations = (motion) => motion.loop ? 1 : motion.repeat + 1;
export const lengthOf = (motion) => motion.duration * iterations(motion) + motion.stagger * (lanes(motion) - 1) + motion.delay;
export const timelineSpan = (motion) => Math.max(500, Math.ceil((lengthOf(motion) + 250) / 500) * 500);
export const timeOf = (motion, at) => Math.round(motion.delay + motion.duration * at / 100);
export const seconds = (ms) => `${Number((ms / 1000).toFixed(3))}s`;
export const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
export const timing = (key, n) => clamp(Math.round(n / 10) * 10, ...LIMITS[key]);

export function frameLimits(frames, index) {
  if (index === 0 || index === frames.length - 1) return [frames[index].at, frames[index].at];
  return [frames[index - 1].at + 1, frames[index + 1].at - 1];
}

export function editFrame(frames, index, changes) {
  const current = frames[index];
  const at = clamp(Math.round(changes.at ?? current.at), ...frameLimits(frames, index));
  return frames.with(index, { ...current, ...changes, at });
}

export function removeFrame(frames, index) {
  return index > 0 && index < frames.length - 1 ? frames.filter((_, i) => i !== index) : frames;
}

// Split at the playhead, or at the centre of the widest free interval.
export function insertFrame(frames, position) {
  if (frames.length >= MAX_FRAMES) return frames;
  let at = Math.round(position);
  if (!(at > 0 && at < 100) || frames.some((frame) => frame.at === at)) {
    const gaps = frames.slice(1).map((f, i) => f.at - frames[i].at);
    const widest = Math.max(...gaps);
    at = frames[gaps.indexOf(widest)].at + Math.floor(widest / 2);
  }
  const i = frames.findIndex((frame) => frame.at > at);
  const a = frames[i - 1], b = frames[i], t = (at - a.at) / (b.at - a.at);
  const next = Object.fromEntries(Object.keys(a).map((key) => [key, Math.round(a[key] + (b[key] - a[key]) * t)]));
  return frames.toSpliced(i, 0, next);
}

// Deltas are measured against the original clip, never the previous pointer event.
export function dragClip(motion, part, delta) {
  const { delay, duration, stagger } = motion;
  if (part === 'move') return { delay: timing('delay', delay + delta) };
  if (part === 'end') return { duration: timing('duration', duration + delta) };
  if (part === 'stagger') return { stagger: timing('stagger', stagger + delta) };
  const end = delay + duration;
  const start = clamp(timing('delay', delay + delta), end - LIMITS.duration[1], end - LIMITS.duration[0]);
  return { delay: start, duration: end - start };
}
