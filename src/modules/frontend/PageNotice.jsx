import { X } from 'lucide-react';
import { useState } from 'react';
import { usePage } from '../../context/PageContext.js';
import { useOpenSuite } from '../../context/SuiteLink.js';

const some = (names) => `${names.slice(0, 3).map((name) => name.split(/[?#]/)[0].split('/').filter(Boolean).pop() || name).join(', ')}${names.length > 3 ? '…' : ''}`;

/** Says what is being looked at when it is not the user's own page, or not all of it. `example` and `purpose` say it for one module. */
export default function PageNotice({ example = 'This is an example page with mistakes in it.', purpose = 'check it' }) {
  const { page, isExample, paths, pickPage, reviewSuite } = usePage(), [closed, setClosed] = useState(null);
  const open = useOpenSuite();
  if (closed === page.key) return null;
  if (page.source === 'builder') return <div className="rk-fe-notice"><p>Page Builder preview. Changes here last until you leave UI Check.</p></div>;
  if (page.source === 'workbench') return <div className="rk-fe-notice">
    <p><b>{page.title}</b> · Changes stay in this preview until you leave the review.</p>
    <span>{[['ui-check', 'UI Check'], ['overflow-scanner', 'Overflow Scanner'], ['layout-debugger', 'Layout Debugger']]
      .filter(([id]) => id !== reviewSuite).map(([id, label]) =>
        <button type="button" className="rk-dna-button" key={id} onClick={() => open(id)}>{label}</button>)}</span>
  </div>;
  const close = <button type="button" className="rk-ws-icon-btn" aria-label="Close this note" onClick={() => setClosed(page.key)}><X aria-hidden="true" /></button>;
  if (isExample) return <div className="rk-fe-notice"><p>{example} Open {paths.length ? 'a page of your project' : 'your own page'} to {purpose}. Nothing leaves your browser.</p><span><button type="button" className="rk-dna-button" onClick={pickPage}>Open your page</button>{close}</span></div>;
  const { missing, shadow, server = [], errors = [], packages = [], unsupported = [] } = page, notes = [];
  if (page.bundledReact) notes.push('This preview uses RepoKit’s React 19 because the project’s renderer exceeds 500 KB');
  if (page.withoutScripts) notes.push('JavaScript is off for this preview. Reopen the page to run an app you trust');
  if (packages.length) notes.push(`Shown without ${some(packages)}, because ${packages.length === 1 ? 'it is' : 'they are'} not in the folder`);
  if (unsupported.length) notes.push(`RepoKit can’t read ${some(unsupported)} yet, so what ${unsupported.length === 1 ? 'it does' : 'they do'} is left out`);
  if (missing.length) notes.push(`${missing.length === 1 ? '1 file' : `${missing.length} files`} could not be found: ${some(missing)}`);
  if (shadow) notes.push(`${shadow} web component${shadow === 1 ? ' is' : 's are'} shown without ${shadow === 1 ? 'its' : 'their'} inside`);
  if (server.length) notes.push(`This page asks a server for ${server.slice(0, 2).join(' and ')}${server.length > 2 ? ` and ${server.length - 2} more` : ''}. No server runs here, so start your app and use the bookmark to see the page with its data`);
  else if (errors.length) notes.push(`The page’s own code reported: ${errors[0].length > 140 ? `${errors[0].slice(0, 140)}…` : errors[0]}`);
  return notes.length ? <div className="rk-fe-notice"><p>{notes.join('. ')}{/[.…!?]$/.test(notes.at(-1)) ? '' : '.'}</p><span>{close}</span></div> : null;
}
