import { useCallback, useSyncExternalStore } from 'react';

/** Whether a media query such as `(max-width: 767px)` matches, also after the window or a setting changes. */
export function useMedia(query) {
  const subscribe = useCallback((changed) => {
    const media = window.matchMedia(query);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
