import { runAudit } from './audit.js';

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ type: 'progress', stage: 'Evaluating checks' });
    const audit = runAudit(data);
    self.postMessage({ type: 'result', audit });
  } catch {
    self.postMessage({ type: 'error', message: 'The audit could not be completed.' });
  }
};
