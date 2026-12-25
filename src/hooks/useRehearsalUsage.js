import { useEffect, useRef, useState } from 'react';

const NOTHING = { tables: {}, read: 0 };

/**
 * Finds which code uses which table and column name, in a worker. The files go there once. When a draft brings
 * new names, the last answer stays until the next one is there. Without `files` there is nothing to read.
 */
export function useRehearsalUsage(files, names) {
  const worker = useRef(null), asked = useRef(0);
  const [answer, setAnswer] = useState({});

  useEffect(() => {
    if (!files) return undefined;
    let current = null;
    try {
      current = new Worker(new URL('../core/rehearsal/rehearsal.worker.js', import.meta.url), { type: 'module' });
      current.onmessage = ({ data: { id, ...news } }) => { if (id === asked.current) setAnswer((old) => ({ files, usage: old.files === files ? old.usage : undefined, ...news })); };
      current.onerror = () => setAnswer({ files, error: 'The code of this project could not be read, so no screen can turn red.' });
      current.postMessage({ files: files.map(({ path, content }) => ({ path, content })) });
    } catch {
      // oxlint-disable-next-line react/set-state-in-effect
      setAnswer({ files, error: 'This browser could not start the code reader, so no screen can turn red.' });
    }
    worker.current = current;
    return () => { current?.terminate(); worker.current = null; };
  }, [files]);

  useEffect(() => {
    if (files) worker.current?.postMessage({ id: ++asked.current, names });
  }, [files, names]);

  const { usage, done = 0, total = 0, error } = answer.files === files ? answer : {};
  return { usage: usage || NOTHING, isReading: Boolean(files) && !usage && !error, done, total, error };
}
