import { buildOutageMap } from '../outage/outageMap.js';
import { buildTraceIndex, listTargets, traceTarget } from './trace.js';

let index = null, analysis = null;
self.onmessage = ({ data }) => {
  try {
    if (data.files) {
      analysis = data.analysis;
      index = buildTraceIndex(data.files, (done, total) => self.postMessage({ type: 'progress', done, total }));
      self.postMessage({ type: 'targets', targets: listTargets(index) });
    } else if (data.outage) {
      self.postMessage({ type: 'outage', map: buildOutageMap(index, (done, total) => self.postMessage({ type: 'outage', done, total })) });
    } else self.postMessage({ type: 'result', id: data.id, result: traceTarget(index, analysis, data.target, data.options) });
  } catch {
    self.postMessage(data.outage ? { type: 'outage', error: 'The outage map could not be built from this project.' } : { type: 'error', message: 'The impact map could not finish.' });
  }
};
