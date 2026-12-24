import { useEffect, useRef, useState } from 'react';
import { sameAuditSource } from '../core/readiness/lifecycle.js';

export function useReadinessAudit(analysis, files, name, patterns) {
  const workerRef = useRef(null);
  const [job, setJob] = useState(null);
  const [last, setLast] = useState(null);
  const patternKey = JSON.stringify(patterns);

  useEffect(() => () => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, [analysis, files, name, patternKey]);

  function run() {
    if (!analysis) return;
    workerRef.current?.terminate();
    const source = { analysis, files, name, patternKey };
    let worker;
    try {
      worker = new Worker(new URL('../core/readiness/audit.worker.js', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      setJob({ source, stage: 'Starting audit' });
      worker.onmessage = ({ data }) => {
        if (workerRef.current !== worker) return;
        if (data.type === 'progress') setJob({ source, stage: data.stage });
        if (data.type === 'result') {
          setLast({ source, audit: data.audit });
          setJob(null); worker.terminate(); workerRef.current = null;
        }
        if (data.type === 'error') {
          setJob({ source, error: data.message }); worker.terminate(); workerRef.current = null;
        }
      };
      worker.onerror = () => {
        if (workerRef.current === worker) setJob({ source, error: 'The audit worker could not finish.' });
        worker.terminate(); workerRef.current = null;
      };
      const records = Object.create(null);
      for (const meta of analysis.files) if (files[meta.path]) records[meta.path] = { content: files[meta.path].content };
      worker.postMessage({ analysis, files: records, name, patterns });
    } catch {
      worker?.terminate(); workerRef.current = null;
      setJob({ source, error: 'This browser could not start the audit worker.' });
    }
  }
  function cancel() {
    workerRef.current?.terminate(); workerRef.current = null;
    setJob(null);
  }
  const current = (source) => sameAuditSource(source, analysis, files, name, patternKey);
  return { audit: last?.audit || null, stale: Boolean(last && !current(last.source)),
    job: job && current(job.source) ? job : null, run, cancel };
}
