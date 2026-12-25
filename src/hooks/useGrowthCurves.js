import { useEffect, useMemo, useState } from 'react';
import { curveOf, isSameCurve } from '../core/growth/curve.js';

const WORK = 12, SHOW = 120; // milliseconds of counting before the page gets a turn, and between two updates

/**
 * The curves that change with the fixes that are switched on. A large project takes a while to count, so the lanes
 * change from the top down and the page never stops. Until a lane has its turn, it keeps the curve that it had.
 */
export function useGrowthCurves(lanes, estimate, touched) {
  const [found, setFound] = useState({ lanes, curves: new Map() });

  useEffect(() => {
    const left = lanes.filter(({ route }) => touched.has(route.id)), curves = new Map();
    let timer, shown = performance.now();
    (function work() {
      const start = performance.now();
      while (left.length && performance.now() - start < WORK) {
        const lane = left.shift(), curve = curveOf(estimate, lane.route);
        curves.set(lane.route.id, isSameCurve(curve, lane.curve) ? null : curve);
      }
      if (left.length) timer = setTimeout(work);
      if (left.length && performance.now() - shown < SHOW) return;
      shown = performance.now();
      const news = new Map(curves);
      setFound((old) => ({ lanes, estimate: left.length ? null : estimate, curves: left.length && old.lanes === lanes ? new Map([...old.curves, ...news]) : news }));
    })();
    return () => clearTimeout(timer);
  }, [lanes, estimate, touched]);

  const curves = useMemo(() => new Map(found.lanes === lanes ? [...found.curves].filter(([id, curve]) => curve && touched.has(id)) : []), [found, lanes, touched]);
  return { curves, isReady: found.estimate === estimate && found.lanes === lanes };
}
