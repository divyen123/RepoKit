import { analyzeRepository } from './repositoryAnalyzer.js';

self.onmessage = ({ data }) => {
  try {
    const result = analyzeRepository(data, (done, total) => self.postMessage({ type: 'progress', done, total }));
    self.postMessage({ type: 'result', result });
  } catch (error) {
    self.postMessage({ type: 'error', message: error?.message || 'Repository analysis failed.' });
  }
};
