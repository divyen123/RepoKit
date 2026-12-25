import { buildGrowthModel } from './model.js';
import { overview } from './overview.js';

// Reads the project once, and counts again whenever the page asks with other settings.

let model = null;

self.onmessage = ({ data: { files, options } }) => {
  try {
    if (files) {
      model = buildGrowthModel(files, (done, total) => self.postMessage({ type: 'progress', done, total }));
      self.postMessage({ type: 'model', model: { ...model, overview: overview(model) } });
    } else {
      const { lanes, ...rest } = overview(model, options);
      self.postMessage({ type: 'overview', options, overview: { ...rest, lanes: lanes.map(({ route, ...lane }) => ({ ...lane, id: route.id })) } }); // the page has the routes already
    }
  } catch {
    self.postMessage({ type: 'error', message: 'Growth Lab could not read this project.' });
  }
};
