import { useCallback, useEffect, useRef, useState } from 'react';

const FAILED = 'Growth Lab could not read this project.';

/**
 * Reads the tables, routes and queries of a project in a worker, once `isWanted` is true. The files stay in the
 * browser, and the model that comes back holds names and line numbers but no file contents. `recount` works out the
 * overview again with other settings. Until it is there, `counted` keeps the last one.
 */
export function useGrowthModel(files, isWanted) {
  const [answer, setAnswer] = useState({}), worker = useRef(null), read = useRef(null), queue = useRef({ isBusy: false, next: null });

  useEffect(() => {
    if (!files || !isWanted || read.current === files) return;
    worker.current?.terminate();
    read.current = files;
    queue.current = { isBusy: false, next: null };
    const tell = (news) => { if (read.current === files) setAnswer((old) => ({ ...(news.counted ? old : {}), files, ...news })); };
    try {
      const current = new Worker(new URL('../core/growth/growth.worker.js', import.meta.url), { type: 'module' });
      let routes;
      worker.current = current;
      current.onmessage = ({ data: { type, model, options, overview, message, done, total } }) => {
        if (type === 'progress') tell({ done, total });
        else if (type === 'model') { routes = new Map(model.routes.map((route) => [route.id, route])); tell({ model }); }
        else if (type === 'overview') {
          const { next } = queue.current;
          queue.current = { isBusy: Boolean(next), next: null };
          if (next) current.postMessage({ options: next }); // the settings changed again in the meantime
          else tell({ counted: { options, ...overview, lanes: overview.lanes.map(({ id, ...lane }) => ({ ...lane, route: routes.get(id) })) } });
        } else { tell({ error: message }); current.terminate(); }
      };
      current.onerror = () => tell({ error: FAILED });
      current.postMessage({ files: Object.values(files).map(({ path, content }) => ({ path, content })) });
    } catch {
      tell({ error: 'This browser could not start the code reader.' });
    }
  }, [files, isWanted]);
  useEffect(() => () => { worker.current?.terminate(); read.current = null; }, []);

  const recount = useCallback((options) => {
    if (queue.current.isBusy) { queue.current.next = options; return; }
    queue.current.isBusy = true;
    worker.current?.postMessage({ options });
  }, []);
  return answer.files === files ? { ...answer, recount } : { recount };
}
