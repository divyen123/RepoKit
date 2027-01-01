import { useEffect, useRef, useState } from 'react';
import { isBinaryExtension, MAX_FILE_BYTES, shouldIgnorePath } from '../core/ignoreRules.js';

export default function Source({ title, accept, placeholder, value, onChange }) {
  const [error, setError] = useState('');
  const version = useRef(0);
  useEffect(() => () => { version.current++; }, []);
  async function load(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const id = ++version.current;
    onChange('');
    const path = file.webkitRelativePath || file.name;
    if (file.size > MAX_FILE_BYTES || shouldIgnorePath(path) || isBinaryExtension(path)) {
      setError('Choose a text file outside ignored folders, up to 500 KB.');
      return;
    }
    try {
      const text = await file.text();
      if (version.current === id) { onChange(text); setError(''); }
    } catch { if (version.current === id) setError('Could not read the selected file.'); }
  }
  return <div className="grid min-w-0 gap-2">
    <b>{title}</b>
    <input type="file" className="w-full min-w-0 text-xs file:cursor-pointer file:rounded-md file:bg-[var(--bg-panel)] file:p-2" aria-label={title + ' file'} accept={accept} onChange={load} />
    <textarea className="rk-ws-input w-full font-mono text-xs" style={{ height: '7rem', resize: 'vertical' }} spellCheck={false} autoComplete="off" aria-label={title}
      placeholder={placeholder} value={value} onChange={(e) => { version.current++; setError(''); onChange(e.target.value); }} />
    {error && <span role="alert" className="text-[var(--err-text)]">{error}</span>}
  </div>;
}
