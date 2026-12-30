import { Check, ClipboardList, Download, Save, X } from 'lucide-react';
import { useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { useWorkspace } from '../../context/useWorkspace.js';
import { copyToClipboard, downloadTextFile } from '../../core/download.js';
import { patchText } from '../../core/page/hunks.js';
import { shortSelector } from '../../core/page/names.js';
import Diff from './Diff.jsx';

const short = (value) => (value.length > 34 ? `${value.slice(0, 33)}…` : value);

/** What was changed, how the code will look, and the button that writes it. */
export default function ChangeList() {
  const { changes, patch, unsaved, isExample, isSaved, name, projectFiles, removeChange, clearChanges, save, onOpenProject } = usePage(), { canUseDirectoryPicker } = useWorkspace();
  const [status, setStatus] = useState(''), [isBusy, setIsBusy] = useState(false), [isCopied, setIsCopied] = useState(false);
  if (!changes.length && !unsaved.length) return <p className="rk-fe-hint">Nothing changed yet. Click a part of the page to change it, or use a fix from the list.</p>;
  async function write() {
    setIsBusy(true);
    const done = await save();
    setIsBusy(false);
    setStatus(done.ok ? `Saved to ${done.folderName}.` : done.cancelled ? '' : done.error);
  }
  async function copy() { await copyToClipboard(patchText(patch.files, patch.left)); setIsCopied(true); setTimeout(() => setIsCopied(false), 1600); }
  const canSave = !isExample && Boolean(projectFiles) && canUseDirectoryPicker;

  return (
    <div className="rk-fe-changes">
      <ul>
        {changes.map((change) => (
          <li key={change.id}>
            <span><b>{change.kind === 'text' ? 'Words' : change.prop}</b> {short(change.was)} to {short(change.value)}<small>{change.kind === 'rule' ? `${shortSelector(change.selector, 40)}, ${change.count} part${change.count === 1 ? '' : 's'}` : `${change.label}${change.count > 1 ? `, ${change.count} parts` : ''}`}</small></span>
            <button type="button" className="rk-ws-icon-btn" aria-label={`Take back: ${change.prop || 'words'} of ${change.label}`} title="Take back" onClick={() => removeChange(change.id)}><X aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
      <div className="rk-fe-save">
        {canSave && <button type="button" className="rk-cta rk-ws-btn" disabled={isBusy || !unsaved.length} onClick={write}>{isSaved ? <Check aria-hidden="true" /> : <Save aria-hidden="true" />} {isSaved ? 'Saved' : unsaved.length > 1 ? `Save ${unsaved.length} files` : unsaved.length ? 'Save to your code' : 'Nothing to save'}</button>}
        {!canSave && !isExample && !projectFiles && onOpenProject && <button type="button" className="rk-cta rk-ws-btn" onClick={onOpenProject}>Open the project to save</button>}
        <button type="button" className="rk-dna-button" onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <ClipboardList aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy changes'}</button>
        {!canSave && patch.files.map(({ path, after }) => <button key={path} type="button" className="rk-dna-button" onClick={() => downloadTextFile(path.split('/').pop(), after)}><Download aria-hidden="true" /> {path.split('/').pop()}</button>)}
        {changes.length > 1 && <button type="button" className="rk-ws-ghost-btn" onClick={clearChanges}>Take all back</button>}
      </div>
      <p className="rk-fe-status" role="status">{status}</p>
      {isExample && <p className="rk-fe-hint">{name} is an example, so there is nothing to save to.</p>}
      {patch.files.map(({ path, before, after }) => (
        <details key={path} open={patch.files.length < 3}>
          <summary>{path}</summary>
          <Diff path={path} before={before} after={after} />
        </details>
      ))}
      {patch.left.length > 0 && (
        <div className="rk-fe-byhand">
          <h3>To do by hand</h3>
          <ul>{patch.left.map(({ change, reason }) => <li key={change.id}><b>{change.label}</b>: {change.kind === 'text' ? `“${short(change.value)}”` : <code>{change.prop}: {change.value}</code>}<small>{reason}</small></li>)}</ul>
        </div>
      )}
    </div>
  );
}
