import { ArrowRight, RotateCcw } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { animationCode } from '../../../core/assets/motion/code.js';
import { lengthOf, MOTION_PRESETS, timeOf } from '../../../core/assets/motion/timeline.js';
import { Code } from '../TunerControls.jsx';
import MotionStage from './MotionStage.jsx';
import Timeline from './Timeline.jsx';
import { Keyframe, Presets, Timing } from './MotionControls.jsx';
import './motion.css';

function useTransport(motion, active) {
  const [time, setTime] = useState(null), [playing, setPlaying] = useState(false);
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const origin = useRef(0);
  const end = lengthOf(motion);
  const seek = useCallback((ms) => {
    setPlaying(false);
    setTime(ms);
  }, []);
  const reset = useCallback(() => seek(null), [seek]);
  const play = useCallback((start = 0) => {
    origin.current = performance.now() - start;
    setTime(start);
    setPlaying(true);
  }, []);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    function changed() { setReduced(query.matches); reset(); }
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, [reset]);
  useEffect(() => {
    if (!playing || !active) return;
    let request;
    function tick(now) {
      const elapsed = Math.max(0, Math.round(now - origin.current));
      if (elapsed >= end && !motion.loop) { seek(end); return; }
      setTime(elapsed);
      request = requestAnimationFrame(tick);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [active, playing, end, motion.loop, seek]);
  return { time, playing, reduced, play, pause: () => setPlaying(false), seek, reset };
}

// Keep the controls and exported code stable while the playhead moves.
const Settings = memo(function Settings({ motion, selected, setIndex, change, openCurve, apply, seek }) {
  function choose(item) {
    setIndex(0);
    seek(null);
    change(item);
  }
  function update(patch) {
    change({ ...motion, ...patch });
    seek(null);
  }
  function edit(frames, i) {
    setIndex(i);
    change({ ...motion, frames });
    seek(timeOf(motion, frames[i].at));
  }
  const code = useMemo(() => animationCode(motion), [motion]);
  return (
    <aside className="rk-motion-options rk-scroll" aria-label="Motion settings">
      <div className="rk-motion-row">
        <button type="button" className="rk-ws-ghost-btn" onClick={() => choose(MOTION_PRESETS.find((p) => p.kind === motion.kind))}>
          <RotateCcw /> Reset
        </button>
        <button type="button" className="rk-cta rk-ws-btn" onClick={() => apply(motion)}>Apply to component <ArrowRight /></button>
      </div>
      <Presets motion={motion} choose={choose} />
      <Timing motion={motion} update={update} openCurve={openCurve} />
      <Keyframe motion={motion} index={selected} edit={edit} select={(i) => { setIndex(i); seek(timeOf(motion, motion.frames[i].at)); }} />
      <p className="rk-motion-hint">HTML includes a working demo. For click, scroll or pointer events, use the script in the demo or a React export.</p>
      <Code id={`motion-${motion.kind}`} list={code} />
    </aside>
  );
});

export default function MotionDesigner({ motion, active, change, openCurve, apply }) {
  const [index, setIndex] = useState(0);
  const transport = useTransport(motion, active);
  const { time, seek, reset, play, reduced } = transport;
  const end = lengthOf(motion);
  const cursor = motion.loop && time > end ? end - motion.duration + (time - end) % motion.duration : Math.min(time ?? 0, end);
  const selected = Math.min(index, motion.frames.length - 1);
  const automatic = motion.trigger === 'enter' && active && !reduced;
  useEffect(() => {
    if (!active) reset();
    else if (automatic) play();
  }, [active, automatic, motion.kind, play, reset]);
  return (
    <>
      <div className="rk-motion-workspace">
        <MotionStage key={motion.kind + motion.trigger} motion={motion} seekTime={time} active={active} play={play} reset={reset} reduced={reduced} />
        <Timeline motion={motion} selected={selected} select={setIndex} update={(patch) => change({ ...motion, ...patch })} {...transport} time={cursor}
          play={() => play(!motion.loop && time >= end ? 0 : time ?? 0)} />
      </div>
      <Settings motion={motion} selected={selected} setIndex={setIndex} change={change} openCurve={openCurve} apply={apply} seek={seek} />
    </>
  );
}
