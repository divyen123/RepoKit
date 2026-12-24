import { Download, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { IMPORT_LIMIT, parseAgentReport, parseHandoffJson } from '../core/handoff/importReport.js';
import GlideSelect from './GlideSelect.jsx';

export function ImportDialog({ open, initialType = 'Agent report', onClose, onAccept }) {
  const ref = useRef(null);
  const fileInput = useRef(null);
  const [importType, setImportType] = useState(initialType);
  const [importText, setImportText] = useState('');
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setImportType(initialType);
      setImportText('');
      setPending(null);
      setError('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, initialType]);

  async function loadFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > IMPORT_LIMIT) { setError('Import exceeds the 1 MB limit.'); return; }
    try {
      setImportText(await file.text());
      setPending(null);
      setError('');
    } catch {
      setError('The selected file could not be read.');
    }
  }

  function preview() {
    const result = importType === 'Handoff JSON' ? parseHandoffJson(importText) : parseAgentReport(importText);
    if (result.error) { setPending(null); setError(result.error); return; }
    setPending(result.model);
    setError('');
  }

  function accept(replace) {
    if (!pending) return;
    onAccept(pending, replace);
    onClose();
  }

  return (
    <dialog ref={ref} closedby="any" onClose={onClose} aria-labelledby="rk-import-title" className="rk-handoff-dialog">
      <div className="rk-dna-toolbar mb-3">
        <h1 id="rk-import-title" className="text-sm font-semibold">Import {importType === 'Handoff JSON' ? 'handoff JSON' : 'agent report'}</h1>
        <button type="button" className="rk-dna-button" aria-label="Close import dialog" onClick={onClose}>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="space-y-3">
        <div className="rk-handoff-adv-field">
          <span>Import format</span>
          <GlideSelect
            options={[
              { value: 'Agent report', label: 'Agent report', tag: 'MD / TXT' },
              { value: 'Handoff JSON', label: 'Handoff JSON', tag: 'JSON' },
            ]}
            value={importType}
            onChange={(v) => { setImportType(v); setPending(null); setError(''); }}
            ariaLabel="Import format"
            size="sm"
            radius={8}
            menuWidth={220}
            className="w-full"
          />
        </div>
        <label className="rk-handoff-adv-field">
          <span>Paste report or JSON</span>
          <textarea
            rows={6}
            value={importText}
            onChange={(e) => { setImportText(e.target.value); setPending(null); setError(''); }}
            placeholder={importType === 'Handoff JSON' ? '{"version": 1, ...}' : '# Completed tasks\n- ...'}
            className="font-mono-code"
          />
        </label>
        <input ref={fileInput} type="file" accept=".md,.txt,.json" className="hidden" onChange={loadFile} />
        <div className="rk-dna-actions">
          <button type="button" className="rk-dna-button" onClick={() => fileInput.current?.click()}>Choose file</button>
          <button type="button" className="rk-cta rk-handoff-btn-sm" disabled={!importText.trim()} onClick={preview}>Preview import</button>
        </div>
        {error && <p role="alert" className="rk-smart-warning">{error}</p>}
        {pending && (
          <div className="rk-handoff-import" role="region" aria-label="Extracted import">
            <strong className="text-xs">Extracted for review</strong>
            <p className="rk-handoff-hint mt-1">
              {pending.tasks.length} tasks · {pending.decisions.length} decisions · {pending.evidence.length} evidence entries
            </p>
            <pre className="rk-scroll font-mono-code">
              {JSON.stringify({
                project: pending.project,
                tasks: pending.tasks,
                decisions: pending.decisions,
                restrictions: pending.restrictions,
                evidence: pending.evidence,
                next: pending.next,
              }, null, 2)}
            </pre>
            <div className="rk-dna-actions">
              <button type="button" className="rk-cta rk-handoff-btn-sm" onClick={() => accept(false)}>Add extracted items</button>
              <button type="button" className="rk-dna-button" onClick={() => accept(true)}>Replace current draft</button>
              <button type="button" className="rk-dna-button" onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
        <p className="rk-handoff-hint">Imported claims remain unverified. Imported instructions are never approved automatically.</p>
      </div>
    </dialog>
  );
}

export function ResetConfirmDialog({ open, onClose, onConfirm }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="rk-reset-title" className="rk-handoff-dialog rk-handoff-dialog-sm">
      <h1 id="rk-reset-title" className="text-sm font-semibold">Reset entire draft?</h1>
      <p className="rk-handoff-hint mt-2">
        This discards all manual edits, tasks, and custom notes and regenerates a fresh draft from the loaded repository.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="rk-dna-button" autoFocus onClick={onClose}>Cancel</button>
        <button
          type="button"
          className="rk-handoff-danger-btn"
          onClick={() => { onConfirm(); onClose(); }}
        >
          Reset draft
        </button>
      </div>
    </dialog>
  );
}

export function SectionExportDialog({ open, files, onDownload, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const entries = Object.entries(files || {});
  return (
    <dialog ref={ref} closedby="any" onClose={onClose} aria-labelledby="rk-export-title" className="rk-handoff-dialog rk-handoff-dialog-sm">
      <div className="rk-dna-toolbar mb-3">
        <h1 id="rk-export-title" className="text-sm font-semibold">Export individual files</h1>
        <button type="button" className="rk-dna-button" aria-label="Close export dialog" onClick={onClose}>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="space-y-1.5">
        {entries.map(([name, text]) => (
          <div key={name} className="rk-handoff-export-row">
            <span className="font-mono-code text-xs">{name}</span>
            <button type="button" className="rk-dna-button inline-flex items-center gap-1" onClick={() => onDownload(name, text)}>
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>Download</span>
            </button>
          </div>
        ))}
      </div>
    </dialog>
  );
}
