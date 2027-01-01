import { useEffect, useState } from 'react';
import { replacementNotice, sampleDesign, slot, snapshot } from '../../../core/assets/library/items.js';
import { generateTokens } from '../../../core/assets/tokens/theme.js';
import ExportDialog from '../components/ExportDialog.jsx';
import { accessLibrary, storageMessage } from './storage.js';
import Details, { LibraryDialog } from './LibraryDialog.jsx';
import LibraryList from './LibraryList.jsx';
import './library.css';

export default function MyLibrary({ view, visit, active, editor, origins, remember, restore, closeSave, test }) {
  const [library, setLibrary] = useState(null), [retry, setRetry] = useState(0);
  const [dialog, setDialog] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const saving = view !== 'library';
  useEffect(() => {
    let current = true;
    accessLibrary().then((result) => { if (current) setLibrary(result); })
      .catch((error) => { if (current) setError(storageMessage(error)); });
    return () => { current = false; };
  }, [retry]);

  function close() {
    setDialog(null);
    setError('');
    if (saving) closeSave();
  }
  async function commit(command) {
    setBusy(true);
    setError('');
    try {
      const result = await accessLibrary(command);
      setLibrary(result);
      const { saved } = result;
      if (saving) {
        remember(saved);
        closeSave(saved.name);
      } else {
        if (saved && origins[slot(saved)]?.id === saved.id) remember(saved);
        setDialog(null);
      }
    } catch (error) { setError(storageMessage(error)); }
    finally { setBusy(false); }
  }
  async function choose(action, target) {
    setError('');
    if (action === 'star') return commit({ action, target });
    if (action === 'test') return test({ name: target.name, state: target.value.state, design: sampleDesign(target.value) });
    if (action === 'download') {
      setBusy(true);
      try {
        const { downloadLibrary } = await import('./download.js');
        await downloadLibrary(Array.isArray(target) ? target : [target]);
      } catch { setError('Could not create this ZIP. Try exporting fewer items.'); }
      finally { setBusy(false); }
      return;
    }
    const warning = action === 'open' && replacementNotice(target, editor);
    if (action === 'open' && !warning) return restore(target);
    setDialog({ target, action, warning });
  }

  if (!library) {
    const status = error ? <>
      <p role="alert">{error}</p>
      <button type="button" className="rk-dna-button" onClick={() => { setError(''); setRetry(retry + 1); }}>Try again</button>
    </> : <p role="status">Reading saved designs…</p>;
    return saving ? <LibraryDialog title="Save to library" close={close}>{status}</LibraryDialog>
      : <section className="rk-lib-empty">{status}</section>;
  }
  const { items, skipped } = library, common = { items, busy, error, commit, close };
  if (saving) {
    const data = snapshot(view, editor), origin = origins[slot(data)];
    const target = origin && items.find((item) => item.id === origin.id && item.revision === origin.revision);
    return <Details action="save" data={data} target={target} {...common} />;
  }
  const { action, target, warning } = dialog || {};
  const deleting = action === 'delete';
  return <>
    {skipped > 0 && <p className="rk-fe-notice" role="status">Skipped {skipped} unreadable or incompatible saved items. They are still in browser storage.</p>}
    {error && !dialog && <p className="rk-fe-notice" role="alert">{error}</p>}
    <LibraryList items={items} choose={choose} visit={visit} busy={busy} />
    {active && dialog && (action === 'code'
      ? <ExportDialog onClose={close} {...(target.kind === 'component'
        ? { design: sampleDesign(target.value) } : { tokens: generateTokens(target.value.theme) })} />
      : deleting || action === 'open' ? (
        <LibraryDialog title={deleting ? 'Delete saved item?' : 'Replace current settings?'} close={close} busy={busy}>
          <p>{deleting ? `Delete “${target.name}” from My Library? This cannot be undone. Your open draft stays in the editor.`
            : `${warning} Other saved items are unchanged.`}</p>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button type="button" className="rk-dna-button" disabled={busy} onClick={close} autoFocus>Cancel</button>
            <button type="button" className="rk-cta rk-ws-btn" disabled={busy}
              onClick={() => deleting ? commit({ action, target }) : restore(target)}>
              {deleting ? 'Delete item' : 'Replace and open'}
            </button>
          </footer>
        </LibraryDialog>
      ) : <Details action={action} target={target} {...common} />)}
  </>;
}
