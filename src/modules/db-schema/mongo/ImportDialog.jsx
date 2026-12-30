import { FileJson, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { checkFile, readCollections } from '../../../core/mongo/documents.js';

export default function ImportDialog({ onImport, onClose }) {
  const dialog = useRef(null), fileInput = useRef(null);
  const [name, setName] = useState('documents');
  const [text, setText] = useState('');
  const [multiple, setMultiple] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  async function chooseFile(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setReading(true);
    try {
      checkFile(file);
      const content = await file.text();
      setName(file.name.replace(/\.[^.]+$/, ''));
      setText(content);
    } catch (err) {
      setError(err.message);
    } finally {
      setReading(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    try {
      onImport(readCollections(text, name, multiple));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="mongo-import-title" className="mg-dialog">
      <form onSubmit={submit}>
        <div className="mg-line">
          <FileJson aria-hidden="true" size={18} />
          <h2 id="mongo-import-title">Import JSON</h2>
          <button type="button" className="rk-ws-icon-btn ml-auto" onClick={onClose} aria-label="Close import"><X size={16} /></button>
        </div>
        <p>Open up to 500 KB of JSON in this browser. ObjectIds and ISO dates in Extended JSON are supported. Importing replaces the current MongoDB workspace.</p>
        <div className="rk-dna-segment w-fit" role="group" aria-label="JSON format">
          <button type="button" aria-pressed={!multiple} onClick={() => setMultiple(false)}>One collection</button>
          <button type="button" aria-pressed={multiple} onClick={() => setMultiple(true)}>Multiple collections</button>
        </div>
        {!multiple && (
          <label>Collection name
            <input className="mg-input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} disabled={reading} />
          </label>
        )}
        <label>Paste JSON
          <textarea className="mg-input" value={text} onChange={(e) => setText(e.target.value)} disabled={reading} spellCheck={false}
            placeholder={multiple ? '{"customers": [{"_id": 1}], "orders": [{"customerId": 1}]}' : '[{"_id": 1, "name": "Sam"}]'} />
        </label>
        <p>{multiple ? 'Use an object with an array of documents for each collection.' : 'Use an array, one document, or one JSON document per line.'}</p>
        {error && <p role="alert">{error}</p>}
        <input hidden type="file" ref={fileInput} accept=".json,.ndjson,.jsonl" onChange={chooseFile} aria-label="JSON sample file" />
        <div className="mg-line">
          <button type="button" disabled={reading} className="rk-dna-button" onClick={() => fileInput.current.click()}><Upload size={14} />Choose file</button>
          <button type="submit" disabled={reading || !text.trim()} className="rk-cta rk-ws-btn ml-auto">Load sample</button>
        </div>
      </form>
    </dialog>
  );
}
