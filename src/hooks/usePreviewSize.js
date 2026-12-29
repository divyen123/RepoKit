import { useLayoutEffect, useState } from 'react';

/** Keep the last usable size while a suite is hidden. Resize its frames after the observer finishes. */
export function usePreviewSize(container) {
  const [size, setSize] = useState(null);
  useLayoutEffect(() => {
    let next;
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {
      cancelAnimationFrame(next);
      if (!width || !height) return;
      next = requestAnimationFrame(() => setSize((old) => old?.width === width && old.height === height ? old : { width, height }));
    });
    observer.observe(container.current);
    return () => { cancelAnimationFrame(next); observer.disconnect(); };
  }, [container]);
  return size;
}
