import { useEffect, useRef, useState } from 'react';
import { createAnalysisCache } from '../core/repository/analysisCache.js';

// The shared files object changes on reload or refilter. A WeakMap releases
// results when that workspace is no longer reachable.
const cache = createAnalysisCache();
const durations = new WeakMap();

export function useRepositoryAnalysis(name, files, patterns) {
  const [run, setRun] = useState(0);
  const workerRef = useRef(null);
  const [state, setState] = useState({ status: 'loading', done: 0, total: 0 });
  const patternKey = JSON.stringify(patterns);
  useEffect(() => {
    const cached = cache.get(files, name, patternKey);
    if (cached) {
      // Synchronize the view when the workspace identity changes.
      // oxlint-disable-next-line react/set-state-in-effect
      setState({ status: 'ready', result: cached, durationMs: durations.get(cached), files, name, patternKey });
      return;
    }
    let worker;
    let current = true;
    const startedAt = performance.now();
    // oxlint-disable-next-line react/set-state-in-effect
    setState({ status: 'loading', done: 0, total: Object.keys(files).length });
    try {
      worker = new Worker(new URL('../core/repository/analysis.worker.js', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      worker.onmessage = ({ data }) => {
        if (!current || workerRef.current !== worker) return;
        if (data.type === 'progress') setState({ status: 'loading', done: data.done, total: data.total });
        if (data.type === 'result') {
          const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
          durations.set(data.result, durationMs);
          cache.set(files, name, patternKey, data.result);
          setState({ status: 'ready', result: data.result, durationMs, files, name, patternKey });
          worker.terminate();
        }
        if (data.type === 'error') {
          setState({ status: 'error', message: data.message });
          worker.terminate();
        }
      };
      worker.onerror = () => {
        if (current) setState({ status: 'error', message: 'The analysis worker could not finish.' });
        worker.terminate();
      };
      const records = Object.values(files).map(({ path, content, size, tokenCount }) => ({ path, content, size, tokenCount }));
      worker.postMessage({ name, files: records, patterns: JSON.parse(patternKey) });
    } catch {
      setState({ status: 'error', message: 'This browser could not start the analysis worker.' });
    }
    return () => { current = false; worker?.terminate(); if (workerRef.current === worker) workerRef.current = null; };
  }, [name, files, patternKey, run]);
  const visible = state.status === 'ready' && (state.files !== files || state.name !== name || state.patternKey !== patternKey)
    ? { status: 'loading', done: 0, total: Object.keys(files).length } : state;
  return { ...visible, cancel: () => {
    workerRef.current?.terminate(); workerRef.current = null; setState({ status: 'cancelled' });
  }, retry: () => setRun((n) => n + 1) };
}
