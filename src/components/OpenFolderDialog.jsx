import { FolderInput, FolderX } from 'lucide-react';
import { useEffect, useRef } from 'react';

function question(drop, openName) {
  const what = drop.isFolder ? 'this folder' : drop.count === 1 ? 'this file' : 'these items as one project';
  const replaces = !openName ? '' : openName === drop.name ? ' It replaces the copy that is open now.' : ` It replaces “${openName}”, which is open now.`;
  return {
    title: drop.name ? `Open “${drop.name}”?` : `Open ${drop.count} items?`,
    text: `RepoKit reads ${what} in your browser. Nothing is uploaded.${replaces}`,
  };
}

/** Asks before something dropped on the page is opened, and says why when a folder did not open. */
export default function OpenFolderDialog({ drop, openName, error, onOpen, onBrowse, onClose }) {
  const dialogRef = useRef(null);
  const mainButtonRef = useRef(null);
  const isOpen = Boolean(drop || error);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (isOpen && !dialog.open) {
      dialog.showModal();
      mainButtonRef.current?.focus();
    } else if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  const { title, text } = drop ? question(drop, openName) : { title: 'This folder did not open', text: error };
  const Icon = drop ? FolderInput : FolderX;

  // The browser reports a close a moment later. By then the dialog can be open again, with a reason.
  const handleClose = () => { if (!dialogRef.current.open) onClose(); };

  return (
    <dialog ref={dialogRef} onClose={handleClose} aria-labelledby="rk-open-folder-title" aria-describedby="rk-open-folder-text" className="rk-handoff-dialog rk-handoff-dialog-sm">
      {isOpen && (
        <>
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 id="rk-open-folder-title" className="text-base font-semibold [overflow-wrap:anywhere]">{title}</h1>
              <p id="rk-open-folder-text" className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)] [overflow-wrap:anywhere]">{text}</p>
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rk-dna-button rk-handoff-btn-sm">{drop ? 'Cancel' : 'Close'}</button>
            <button ref={mainButtonRef} type="button" onClick={drop ? onOpen : onBrowse} className="rk-cta rk-handoff-btn-sm">
              {drop ? 'Open' : 'Choose a Folder'}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
