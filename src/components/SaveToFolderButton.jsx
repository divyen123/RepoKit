import { Check, FolderCheck, Save } from 'lucide-react';
import { useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';

export default function SaveToFolderButton({ filename, content, compact = false }) {
  const {
    state,
    canUseDirectoryPicker,
    checkRepoFileExists,
    saveTextToRepo,
  } = useWorkspace();

  const [status, setStatus] = useState('idle'); // idle | checking | confirm | saving | saved | error
  const [message, setMessage] = useState('');

  if (!canUseDirectoryPicker) return null;

  async function performWrite(forceOverwrite = false) {
    setStatus('saving');
    setMessage('');
    const res = await saveTextToRepo(filename, content, { skipConfirm: forceOverwrite });
    if (res.cancelled) {
      setStatus('idle');
      return;
    }
    if (res.needsConfirm) {
      setStatus('confirm');
      return;
    }
    if (!res.ok) {
      setStatus('error');
      setMessage(res.error || 'Save failed.');
      return;
    }
    setStatus('saved');
    setMessage(res.folderName ? `Saved to ${res.folderName}/${filename}` : `Saved ${filename}`);
    setTimeout(() => {
      setStatus('idle');
      setMessage('');
    }, 2400);
  }

  async function handleClick() {
    setMessage('');
    if (state.isWritableFolder) {
      setStatus('checking');
      const exists = await checkRepoFileExists(filename);
      if (exists) {
        setStatus('confirm');
        return;
      }
      await performWrite(true);
      return;
    }
    await performWrite(false);
  }

  if (status === 'confirm') {
    return (
      <div
        role="alertdialog"
        aria-label={`Confirm overwriting ${filename}`}
        className="inline-flex items-center gap-2 rounded-md border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
      >
        <span>Overwrite existing file?</span>
        <button
          type="button"
          onClick={() => setStatus('idle')}
          className="rk-transition rounded border border-[var(--border-strong)] bg-[var(--bg-card)] px-2 py-0.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => performWrite(true)}
          className="rk-transition rounded px-2 py-0.5 font-medium"
          style={{
            backgroundColor: 'var(--warn-solid-bg)',
            color: 'var(--warn-solid-text)',
          }}
        >
          Overwrite
        </button>
      </div>
    );
  }

  return (
    <div className="inline-flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={handleClick}
        disabled={status === 'checking' || status === 'saving'}
        title={
          state.isWritableFolder
            ? `Write ${filename} directly into ${state.repoName || 'connected folder'}`
            : `Pick a local folder to write ${filename} directly`
        }
        className={`rk-transition inline-flex shrink-0 items-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] font-medium whitespace-nowrap text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 ${
          compact ? 'gap-1 px-2 py-1.5 text-[11px]' : 'gap-1.5 px-2.5 py-1.5 text-xs'
        }`}
      >
        {status === 'saved' ? (
          <>
            <Check className="h-3.5 w-3.5 text-[var(--ok-text)]" aria-hidden="true" />
            <span className="text-[var(--ok-text)]">Saved</span>
          </>
        ) : state.isWritableFolder ? (
          <>
            <FolderCheck className="h-3.5 w-3.5 text-[var(--ok-text)]" aria-hidden="true" />
            <span>{status === 'saving' ? 'Saving…' : 'Save to Folder'}</span>
          </>
        ) : (
          <>
            <Save className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            <span>{status === 'saving' ? 'Saving…' : 'Save to Folder'}</span>
          </>
        )}
      </button>
      {status === 'error' && message && (
        <span role="alert" className="text-xs text-[var(--err-text)]">
          {message}
        </span>
      )}
    </div>
  );
}
