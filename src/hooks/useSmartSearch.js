import { useEffect, useRef, useState } from 'react';

export function useSmartSearch(analysis, files, request, baselineOptions, exact, { skipBaseline = false } = {}) {
  const workerRef = useRef(null);
  const idRef = useRef(0);
  const requestRef = useRef(null);
  const baselineId = useRef(0);
  const baselineRef = useRef(null);
  const [status, setStatus] = useState({ phase: 'waiting', done: 0, total: 0 });
  const [results, setResults] = useState(null);
  const [baseline, setBaseline] = useState(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (!analysis) return;
    let live = true;
    let worker;
    try {
      worker = new Worker(new URL('../core/smartContext/search.worker.js', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      // oxlint-disable-next-line react/set-state-in-effect
      setStatus({ phase: 'indexing', done: 0, total: analysis.files.length });
      worker.onmessage = ({ data }) => {
        if (!live || workerRef.current !== worker) return;
        if (data.type === 'progress') setStatus({ phase: 'indexing', done: data.done, total: data.total });
        if (data.type === 'ready') setStatus({ phase: 'ready' });
        if (data.type === 'results' && data.id === idRef.current) setResults({ request: requestRef.current, items: data.results });
        if (data.type === 'baseline' && data.id === baselineId.current) setBaseline({ options: baselineRef.current, tokens: data.tokens });
        if (data.type === 'error') setStatus({ phase: 'error', message: data.message });
      };
      worker.onerror = () => { if (live) setStatus({ phase: 'error', message: 'Local search worker failed.' }); };
      const records = Object.create(null);
      for (const meta of analysis.files) {
        const file = files[meta.path];
        if (file) records[meta.path] = { path: meta.path, content: file.content, tokenCount: file.tokenCount };
      }
      worker.postMessage({ type: 'init', analysis, files: records });
    } catch {
      // oxlint-disable-next-line react/set-state-in-effect
      setStatus({ phase: 'error', message: 'This browser could not start local search.' });
    }
    return () => {
      live = false;
      worker?.terminate();
      if (workerRef.current === worker) workerRef.current = null;
    };
  }, [analysis, files, run]);

  useEffect(() => {
    if (status.phase !== 'ready' || !request || !workerRef.current) return;
    const id = ++idRef.current;
    requestRef.current = request;
    workerRef.current.postMessage({ type: 'search', id, options: request });
  }, [status.phase, request, run]);

  useEffect(() => {
    if (skipBaseline || status.phase !== 'ready' || !request || !workerRef.current) return;
    const id = ++baselineId.current;
    baselineRef.current = baselineOptions;
    workerRef.current.postMessage({ type: 'baseline', id, options: baselineOptions, exact });
  }, [skipBaseline, status.phase, request, baselineOptions, exact, run]);

  return {
    ...status, results, baseline,
    cancel: () => {
      workerRef.current?.terminate(); workerRef.current = null; idRef.current++;
      setStatus({ phase: 'cancelled' });
    },
    retry: () => setRun((n) => n + 1),
  };
}
