import { useEffect, useRef, useState } from 'react';
import { hashToPlace, placeToHash } from '../core/place.js';

/** Keeps the address in step with the open page, so Back, Forward and a refresh lead where they should. */
export function usePlace(place, goTo) {
  const hash = placeToHash(place);
  const latest = useRef(goTo);
  // Counts the times the address decided the page: once at the start, then on every Back or Forward.
  // The home page is already what opens first, so it counts as done.
  const [led, setLed] = useState(() => Number(hashToPlace(window.location.hash).page === 'home'));
  const isLed = useRef(false);

  useEffect(() => { latest.current = goTo; });

  useEffect(() => {
    const follow = () => {
      isLed.current = true;
      latest.current(hashToPlace(window.location.hash));
      setLed((n) => n + 1);
    };
    if (hashToPlace(window.location.hash).page !== 'home') follow();
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);

  useEffect(() => {
    if (!led) return;
    const wasLed = isLed.current;
    isLed.current = false;
    if (hash === (window.location.hash || '#/')) return;
    // The address asked for a page that needs a project first, so correct it without adding a step.
    if (wasLed) window.history.replaceState(null, '', hash);
    else window.history.pushState(null, '', hash);
  }, [hash, led]);
}

/** The browser's own "Leave site?" question, while there is something to lose. */
export function useLeaveWarning(hasWork) {
  useEffect(() => {
    if (!hasWork) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasWork]);
}
