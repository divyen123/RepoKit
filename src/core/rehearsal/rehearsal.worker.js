import { findUsage } from './usage.js';

// Gets the files once, and then lists of names to look for.
let files = [];
self.onmessage = ({ data }) => {
  if (data.files) { files = data.files; return; }
  const { id, names } = data;
  try {
    self.postMessage({ id, usage: findUsage(files, names, (done, total) => self.postMessage({ id, done, total })) });
  } catch {
    self.postMessage({ id, error: 'The code of this project could not be read, so no screen can turn red.' });
  }
};
