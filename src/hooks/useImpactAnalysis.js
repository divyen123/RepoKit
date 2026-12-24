import { useEffect, useRef, useState } from 'react';
import { sameImpactSource } from '../core/impact/lifecycle.js';

export function useImpactAnalysis(analysis, files) {
  const worker = useRef(null);
  const sequence = useRef(0);
  const pendingOptions = useRef(null);
  const [job, setJob] = useState(null);
  const [last, setLast] = useState(null);
  useEffect(() => () => {
    worker.current?.terminate();
    worker.current = null;
    sequence.current++;
  }, [analysis, files]);

  function run(options) {
    if (!analysis) return;
    pendingOptions.current = options;
    const source = { analysis, files }, id = ++sequence.current;
    try {
      if (!worker.current) {
        const current = new Worker(new URL('../core/impact/impact.worker.js', import.meta.url), { type: 'module' });
        worker.current = current;
        current.onmessage = ({ data }) => {
          if (worker.current !== current || data.id !== sequence.current) return;
          if (data.type === 'progress') setJob({ source, done: data.done, total: data.total });
          if (data.type === 'result') { setLast({ source, result: data.result, options: pendingOptions.current, id: data.id }); setJob(null); }
          if (data.type === 'error') setJob({ source, error: data.message });
        };
        current.onerror = () => {
          if (worker.current !== current) return;
          current.terminate(); worker.current = null;
          setJob({ source, error: 'The impact worker could not finish.' });
        };
        current.postMessage({ analysis, options, id });
      } else worker.current.postMessage({ options, id });
      setJob({ source, done: 0, total: 0 });
    } catch {
      worker.current?.terminate(); worker.current = null;
      setJob({ source, error: 'This browser could not start the impact worker.' });
    }
  }
  function cancel() {
    sequence.current++;
    worker.current?.terminate(); worker.current = null;
    setJob(null);
  }
  const current = (source) => sameImpactSource(source, analysis, files);
  return { result: last?.result || null, source: last?.source, options: last?.options, revision: last?.id,
    stale: Boolean(last && !current(last.source)),
    job: job && current(job.source) ? job : null, run, cancel };
}
