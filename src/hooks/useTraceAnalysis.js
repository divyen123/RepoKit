import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sameImpactSource } from '../core/impact/lifecycle.js';

/**
 * Traces columns, env keys and prompts in a worker. The files are read once, on first use. The impact map and
 * the pin ask separately, so each has a `slot` with its own latest answer. Outage Lab reads its map from the same worker.
 */
export function useTraceAnalysis(analysis, files) {
  const worker = useRef(null);
  const asked = useRef({ next: 0, slots: {} });
  const [scan, setScan] = useState(null);
  const [answers, setAnswers] = useState({});
  const [outage, setOutage] = useState(null);
  useEffect(() => () => {
    worker.current?.terminate();
    worker.current = null;
    asked.current.slots = {};
    asked.current.outage = false;
  }, [analysis, files]);

  const open = useCallback(() => {
    if (!analysis || worker.current) return;
    const source = { analysis, files };
    const fail = (message) => {
      worker.current?.terminate(); worker.current = null;
      setScan({ source, error: message });
    };
    try {
      const current = new Worker(new URL('../core/impact/trace.worker.js', import.meta.url), { type: 'module' });
      worker.current = current;
      current.onmessage = ({ data }) => {
        if (worker.current !== current) return;
        if (data.type === 'progress') setScan({ source, done: data.done, total: data.total });
        if (data.type === 'targets') setScan({ source, targets: data.targets });
        if (data.type === 'outage') setOutage({ source, map: data.map, done: data.done, total: data.total, error: data.error });
        if (data.type === 'result') {
          const slot = Object.keys(asked.current.slots).find((name) => asked.current.slots[name].id === data.id);
          const request = asked.current.slots[slot];
          if (request) setAnswers((old) => ({ ...old, [slot]: { source, ...request, result: data.result } }));
        }
        if (data.type === 'error') fail(data.message);
      };
      current.onerror = () => { if (worker.current === current) fail('The impact map could not finish.'); };
      const included = new Set(analysis.files.map((file) => file.path));
      const records = Object.values(files).filter((file) => included.has(file.path)).map(({ path, content }) => ({ path, content }));
      current.postMessage({ analysis, files: records });
      setScan({ source, done: 0, total: records.length });
    } catch {
      fail('This browser could not start the impact worker.');
    }
  }, [analysis, files]);

  const trace = useCallback((slot, target, options) => {
    open();
    const id = ++asked.current.next;
    asked.current.slots[slot] = { id, target };
    worker.current?.postMessage({ id, target, options });
  }, [open]);

  const readOutage = useCallback(() => {
    open();
    if (!worker.current || asked.current.outage) return;
    asked.current.outage = true;
    worker.current.postMessage({ outage: true });
  }, [open]);

  return useMemo(() => {
    const current = (entry) => (entry && sameImpactSource(entry.source, analysis, files) ? entry : null);
    return { scan: current(scan), impact: current(answers.impact), pin: current(answers.pin), configuration: current(answers.configuration),
      endpoints: current(answers.endpoints)?.result, outage: current(outage), open, trace, readOutage };
  }, [scan, answers, outage, analysis, files, open, trace, readOutage]);
}
