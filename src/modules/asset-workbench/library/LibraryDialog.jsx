import { BookmarkPlus, Check, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { collectionsOf, KINDS, presetName, uniqueName } from '../../../core/assets/library/items.js';

export function LibraryDialog({ title, close, children, busy }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog ref={dialog} aria-label={title} className="rk-cb-dialog rk-cb-apply rk-lib-dialog rk-scroll"
      onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
      <header>
        <h2>{title}</h2>
        <button type="button" aria-label="Close dialog" className="rk-ws-icon-btn" disabled={busy} onClick={close}><X /></button>
      </header>
      {children}
    </dialog>
  );
}

const titles = { edit: 'Edit details', duplicate: 'Duplicate item', save: 'Save to library' };
export default function Details({ action, data, target, items, commit, busy, error, close }) {
  const id = useId(), original = target || data, duplicate = action === 'duplicate';
  const [copy, setCopy] = useState(duplicate);
  const [collection, setCollection] = useState(original.collection || '');
  const [name, setName] = useState(() => {
    if (duplicate) return uniqueName(items, original.name.slice(0, 59) + ' copy', collection);
    return target?.name || uniqueName(items, presetName(original), collection);
  });
  const updating = target && !copy;
  const label = action === 'edit' ? 'Save details' : updating ? 'Update saved item' : copy ? 'Save copy' : 'Save';
  function chooseCopy(next) {
    setCopy(next);
    setName(next ? uniqueName(items, target.name.slice(0, 59) + ' copy', collection) : target.name);
  }
  return (
    <LibraryDialog title={titles[action]} close={close} busy={busy}>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!busy) commit({ action, name, collection, target: updating ? target : null, data: data || target });
      }}>
        <p>{original.kind === 'component' ? presetName(original) + ' · All eight states' : KINDS[original.kind]}</p>
        {action === 'save' && target && (
          <div className="rk-dna-segment" role="group" aria-label="Save options">
            <button type="button" aria-pressed={!copy} onClick={() => chooseCopy(false)}>Update existing</button>
            <button type="button" aria-pressed={copy} onClick={() => chooseCopy(true)}>Save a copy</button>
          </div>
        )}
        <label className="rk-cb-field">Name
          <input className="rk-ws-input" maxLength={64} required autoFocus onFocus={(e) => e.target.select()}
            value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="rk-cb-field">Collection
          <input className="rk-ws-input" maxLength={48} list={id} placeholder="Choose or type a new collection"
            value={collection} onChange={(e) => setCollection(e.target.value)} />
          <datalist id={id}>{collectionsOf(items).map((folder) => <option value={folder} key={folder} />)}</datalist>
        </label>
        <p>{updating && action === 'save' ? `This replaces “${target.name}” in My Library.` : 'Leave the collection blank to keep this item unfiled.'}
          {' '}Saved in this browser only.</p>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" className="rk-dna-button" disabled={busy} onClick={close}>Cancel</button>
          <button type="submit" className="rk-cta rk-ws-btn" disabled={busy || !name.trim()}>
            {updating ? <Check /> : <BookmarkPlus />} {label}
          </button>
        </footer>
      </form>
    </LibraryDialog>
  );
}
