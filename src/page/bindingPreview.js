import { toHtml } from '../core/page/tree.js';
import { frameHtml } from './frame.js';

export const previewHtml = (shell, tree) => frameHtml(shell.before + toHtml(tree) + shell.after, true);

// The sandbox runs no scripts. The host handles native validation and shows callback names locally.
export function listenPreview(frame, announce) {
  const doc = frame.contentDocument;
  if (!doc) return;
  doc.addEventListener('submit', (e) => e.preventDefault());
  doc.addEventListener('click', (event) => {
    if (event.target.closest('a, button')) event.preventDefault();
    const button = event.target.closest('button[data-rk-callback]');
    if (!button) return;
    if (button.form && !button.form.reportValidity()) announce('Check the form fields first.');
    else announce('Preview callback · ' + button.dataset.rkCallback);
  });
}
