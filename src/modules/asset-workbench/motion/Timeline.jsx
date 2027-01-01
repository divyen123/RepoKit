import { Pause, Play, Plus, RotateCcw, SkipBack } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  clamp, dragClip, editFrame, frameLimits, insertFrame, iterations, lanes, lengthOf, LIMITS, MAX_FRAMES, seconds, timelineSpan, timeOf,
} from '../../../core/assets/motion/timeline.js';

export default function Timeline({ motion, update, selected, select, time, playing, play, pause, seek, reset }) {
  const { delay, duration, frames, stagger } = motion;
  const track = useRef(null), drag = useRef(null);
  const [lockedSpan, lock] = useState(null);
  const end = lengthOf(motion), span = lockedSpan ?? timelineSpan(motion), rows = lanes(motion);
  const percent = (ms) => `${ms / span * 100}%`;
  function choose(index) {
    select(index);
    seek(timeOf(motion, frames[index].at));
  }
  function add() {
    const next = insertFrame(frames, (time - delay) * 100 / duration);
    const index = next.findIndex((frame) => !frames.includes(frame));
    if (index < 0) return;
    update({ frames: next });
    select(index);
    seek(timeOf(motion, next[index].at));
  }
  function adjust(part, delta, start, index) {
    if (part === 'frame') {
      const original = start.frames[index];
      const next = editFrame(start.frames, index, { at: original.at + delta * 100 / start.duration });
      update({ frames: next });
      seek(timeOf(start, next[index].at));
    } else {
      const patch = dragClip(start, part, part === 'stagger' ? delta / index : delta);
      update(patch);
      const next = { ...start, ...patch };
      seek(part === 'end' ? next.delay + next.duration : next.delay + (part === 'stagger' ? next.stagger * index : 0));
    }
  }
  function begin(event, part, index) {
    if (event.button !== 0) return;
    event.stopPropagation();
    pause();
    const { width, left } = track.current.getBoundingClientRect();
    drag.current = { part, index, motion, width, left, span, start: event.clientX, id: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
    lock(span);
    if (part === 'frame') choose(index);
    if (part === 'seek') move(event);
  }
  function move(event) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    if (d.part === 'seek') seek(clamp(Math.round((event.clientX - d.left) * d.span / d.width), 0, end));
    else adjust(d.part, (event.clientX - d.start) * d.span / d.width, d.motion, d.index);
  }
  function release() {
    drag.current = null;
    lock(null);
  }
  function handle(part, label, now, limits, index) {
    return {
      role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-valuenow': now,
      'aria-valuetext': now + (part === 'frame' ? '%' : ' ms'), 'aria-valuemin': limits[0], 'aria-valuemax': limits[1],
      onPointerDown: (e) => begin(e, part, index),
      onKeyDown: (e) => {
        if (part === 'frame' && ['Enter', ' '].includes(e.key)) { e.preventDefault(); choose(index); return; }
        const change = (e.shiftKey ? 10 : 1) * (part === 'frame' ? 1 : 10);
        const delta = { ArrowLeft: -change, ArrowRight: change, Home: limits[0] - now, End: limits[1] - now }[e.key];
        if (delta == null) return;
        e.preventDefault();
        if (part === 'seek') seek(clamp(time + delta, 0, end));
        else {
          if (part === 'frame') select(index);
          adjust(part, part === 'frame' ? delta / 100 * duration : part === 'stagger' ? delta * index : delta, motion, index);
        }
      },
    };
  }
  return (
    <section className="rk-motion-time" aria-label="Animation timeline">
      <header>
        <button type="button" className="rk-ws-icon-btn" title="Reset playhead" aria-label="Reset playhead" onClick={reset}><SkipBack /></button>
        <button type="button" className="rk-cta rk-ws-btn" onClick={playing ? pause : play}>
          {playing ? <Pause /> : time >= end ? <RotateCcw /> : <Play />}
          {playing ? 'Pause' : time >= end ? 'Replay' : 'Play'}
        </button>
        <output>{seconds(time)} <span>/ {seconds(end)}{motion.loop && ' · Loop'}</span></output>
        <button type="button" className="rk-dna-button" onClick={add} disabled={frames.length >= MAX_FRAMES}><Plus /> Add keyframe</button>
      </header>
      <div ref={track} className="rk-motion-tracks" onPointerDown={(e) => begin(e, 'seek')}
        onPointerMove={move} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
        <div className="rk-motion-ruler" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => <span key={i}>{seconds(i * span / 4)}</span>)}
        </div>
        {Array.from({ length: rows }, (_, row) => (
          <div className="rk-motion-lane" key={row}>
            <div className="rk-motion-clip" style={{ left: percent(delay + row * stagger), width: percent(duration) }}>
              <div className="rk-motion-move" title={row ? 'Drag to change stagger' : 'Drag to move clip'}
                {...(row ? handle('stagger', `Stagger row ${row + 1}`, stagger, LIMITS.stagger, row) : handle('move', 'Clip delay', delay, LIMITS.delay))}>
                <span>{rows > 1 ? `Item ${row + 1}` : motion.label} · {duration} ms</span>
              </div>
              {row === 0 && <>
                <div className="rk-motion-edge" data-end="start" title="Trim start"
                  {...handle('start', 'Trim start', delay, [Math.max(0, delay + duration - LIMITS.duration[1]), Math.min(LIMITS.delay[1], delay + duration - LIMITS.duration[0])])} />
                <div className="rk-motion-edge" data-end="end" title="Trim end" {...handle('end', 'Clip duration', duration, LIMITS.duration)} />
              </>}
            </div>
            {Array.from({ length: iterations(motion) - 1 }, (_, i) => <i className="rk-motion-echo" aria-hidden="true"
              key={i} style={{ left: percent(delay + row * stagger + (i + 1) * duration), width: percent(duration) }} />)}
          </div>
        ))}
        <div className="rk-motion-keys">
          {frames.map((frame, index) => (
            <div key={index} className="rk-motion-diamond" data-picked={index === selected} style={{ left: percent(timeOf(motion, frame.at)) }}
              title={`Keyframe ${index + 1} · ${frame.at}%`} {...handle('frame', `Keyframe ${index + 1}`, frame.at, frameLimits(frames, index), index)} />
          ))}
        </div>
        <div className="rk-motion-cursor" style={{ left: percent(time) }} {...handle('seek', 'Playhead', time, [0, end])} />
      </div>
      <p>Drag a clip to move it, its edges to trim, or a diamond to edit a keyframe.</p>
    </section>
  );
}
