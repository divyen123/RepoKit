import { FolderOpen, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { usePage } from '../../../context/PageContext.js';
import { projectStyles } from '../../../core/assets/workflow/conventions.js';

function Suggestions({ files, theme, change }) {
  const styles = useMemo(() => projectStyles(files), [files]);
  const [undo, setUndo] = useState(null);
  if (!styles.length) return <p>No supported colour, size or duration declarations found in this project’s stylesheets.</p>;
  const values = Object.fromEntries(styles.map(({ key, value }) => [key, value]));
  return <>
    <p>Suggestions from the open project. Named variables take priority over repeated values. One rem is estimated at 16px.</p>
    <ul>{styles.map(({ key, value, label, path, prop }) =>
      <li key={key}>
        <b>{label} · {value}{key === 'brand' ? '' : key === 'duration' ? 'ms' : 'px'}</b>
        <small>{path} · {prop}</small>
      </li>)}</ul>
    <div className="rk-fe-tools">
      <button type="button" className="rk-dna-button" onClick={() => { setUndo(theme); change({ ...theme, ...values }); }}>
        Apply project styles
      </button>
      {undo && <button type="button" className="rk-ws-ghost-btn" onClick={() => { change(undo); setUndo(null); }}><Undo2 /> Undo match</button>}
    </div>
  </>;
}

export default function ProjectStyles({ theme, change }) {
  const { projectFiles, onOpenProject } = usePage();
  const [shown, setShown] = useState(false);
  return (
    <details className="rk-tk-project" onToggle={(event) => setShown(event.currentTarget.open)}>
      <summary>Match Repository Hub styles</summary>
      {shown && (projectFiles ? <Suggestions files={projectFiles} theme={theme} change={change} />
        : <>
          <p>Open a project to suggest colours, spacing and sizes from its stylesheets.</p>
          <button type="button" className="rk-dna-button" onClick={onOpenProject}><FolderOpen /> Open project</button>
        </>)}
    </details>
  );
}
