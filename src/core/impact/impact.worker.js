import { analyzeImpact } from './engine.js';

let analysis = null;
self.onmessage = ({ data }) => {
  try {
    if (data.analysis) analysis = data.analysis;
    if (!analysis) throw new Error('No repository analysis');
    const result = analyzeImpact(analysis, data.options, (done, total) =>
      self.postMessage({ type: 'progress', id: data.id, done, total }));
    self.postMessage({ type: 'result', id: data.id, result });
  } catch {
    self.postMessage({ type: 'error', id: data.id, message: 'Impact analysis could not finish.' });
  }
};
