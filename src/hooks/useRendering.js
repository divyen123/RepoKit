import { useCallback, useEffect, useState } from 'react';
import { measureRendering, watchRendering } from '../page/rendering.js';

export function useRendering(doc) {
  const [result, setResult] = useState(null);
  const recheck = useCallback(() => {
    if (doc?.defaultView && doc.body) setResult({ doc, data: measureRendering(doc.defaultView) });
  }, [doc]);
  useEffect(() => doc ? watchRendering(doc, recheck) : undefined, [doc, recheck]);
  return { doc, data: result && result.doc === doc ? result.data : null, recheck };
}
