import { useEffect, useState } from 'react';

const INTRO = 2400, PLAY = 6000, STOPS = 4; // milliseconds from end to end, and the steps of ten on the way
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

/**
 * The place of the cursor on the scale, from 0 to 1. The first time the page shows, the cursor runs along the scale
 * once, so that the growth explains itself. With reduced motion it waits at the end, and playing goes in four steps.
 */
export function useGrowthSlider(isActive, isStill) {
  const [place, setPlace] = useState(isStill ? 1 : 0);
  const [run, setRun] = useState(isStill ? null : { from: 0, ms: INTRO, isIntro: true });

  useEffect(() => {
    if (!run || !isActive) return undefined;
    let frame, start;
    const tick = (now) => {
      start ??= now;
      const part = Math.min(1, (now - start) / run.ms), way = isStill ? Math.floor(part * STOPS) / STOPS : run.isIntro ? easeInOut(part) : part;
      setPlace(run.from + (1 - run.from) * way);
      if (part < 1) frame = requestAnimationFrame(tick); else setRun(null);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [run, isActive, isStill]);

  return {
    place, isPlaying: Boolean(run),
    /** Goes to a place. Like every move by hand, it stops the play. */
    move(next) { setRun(null); setPlace(Math.max(0, Math.min(1, next))); },
    toggle() {
      const from = place > 0.995 ? 0 : place;
      setRun(run ? null : { from, ms: PLAY * (1 - from) });
    },
  };
}
