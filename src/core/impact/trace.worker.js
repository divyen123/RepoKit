import { buildTraceIndex, listTargets, traceTarget } from './trace.js';

let index = null, analysis = null;
self.onmessage = ({ data }) => {
  try {
    if (data.files) {
      analysis = data.analysis;
      index = buildTraceIndex(data.files, (done, total) => self.postMessage({ type: 'progress', done, total }));
      self.postMessage({ type: 'targets', targets: listTargets(index) });
    } else self.postMessage({ type: 'result', id: data.id, result: traceTarget(index, analysis, data.target, data.options) });
  } catch {
    self.postMessage({ type: 'error', message: 'The impact map could not finish.' });
  }
};
