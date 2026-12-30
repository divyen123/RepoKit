import { useEffect, useState } from 'react';

/**
 * Plays the cuts of a film one after another. The place is kept as a frame, so it stays when the cuts change.
 * `holdFor(i)` says how long a cut stays on, and `stopsAt(i)` whether the film stops there. Keep both stable.
 */
export function useFilmPlayer(cuts, { isActive, holdFor, stopsAt, initialFrame = 0 }) {
  const [frame, setFrame] = useState(initialFrame);
  const [isPlaying, setIsPlaying] = useState(false);
  const last = cuts.length - 1, found = cuts.findIndex((cut) => cut.at >= frame), position = found < 0 ? last : found;

  const isRunning = isPlaying && isActive && position < last;
  useEffect(() => {
    if (!isRunning) return undefined;
    const timer = setTimeout(() => {
      const next = position + 1;
      setFrame(cuts[next].at);
      if (next === last || stopsAt(next)) setIsPlaying(false);
    }, holdFor(position));
    return () => clearTimeout(timer);
  }, [isRunning, position, last, cuts, holdFor, stopsAt]);

  return {
    position, isPlaying,
    /** Goes to a cut. Like every move by hand, it stops the film. */
    go(next) { setIsPlaying(false); setFrame(cuts[Math.max(0, Math.min(next, last))].at); },
    /** Goes to a frame, or to the end with `Infinity`. */
    goToFrame(at) { setIsPlaying(false); setFrame(at); },
    toggle() {
      if (!isPlaying && position === last) setFrame(0);
      setIsPlaying(!isPlaying);
    },
  };
}
