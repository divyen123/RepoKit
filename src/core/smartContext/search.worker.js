import { buildSearchIndex, searchContext } from './retrieval.js';
import { buildSmartBundle } from './contextPlan.js';
import { estimateTokens } from '../tokenEstimator.js';

let index;
let repository;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      repository = { analysis: data.analysis, files: data.files };
      index = buildSearchIndex(data.analysis, data.files, (done, total) => self.postMessage({ type: 'progress', done, total }));
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'search' && index) {
      self.postMessage({ type: 'results', id: data.id, results: searchContext(index, data.options) });
    } else if (data.type === 'baseline' && repository) {
      let tokenCounter = estimateTokens;
      if (data.exact) {
        const tokenizer = await import('../exactTokenizer.js');
        await tokenizer.loadExactTokenizer();
        tokenCounter = tokenizer.countExactTokens;
      }
      const bundle = buildSmartBundle({ ...repository, ...data.options, tokenCounter,
        paths: repository.analysis.files.map((f) => f.path) });
      self.postMessage({ type: 'baseline', id: data.id, tokens: bundle.totalTokens });
    }
  } catch {
    self.postMessage({ type: 'error', message: 'Local search could not complete.' });
  }
};
