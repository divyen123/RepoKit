import { runMongoQuery } from './query.js';

self.onmessage = ({ data: { documents, request } }) => {
  try {
    self.postMessage({ rows: runMongoQuery(documents, request) });
  } catch (error) {
    self.postMessage({ error: error.message || 'Check your query and try again.' });
  }
};
