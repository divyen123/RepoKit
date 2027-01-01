import { Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import GlideSelect from '../../components/GlideSelect.jsx';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { isBinaryExtension, shouldIgnorePath } from '../../core/ignoreRules.js';
import { findCode, findMigrationSets } from '../../core/rehearsal/migrations.js';
import { EXAMPLE_FILES, EXAMPLE_NAME } from '../../data/rehearsalExample.js';
import Rehearsal from './Rehearsal.jsx';
import './rehearsal.css';

const MOST_BYTES = 500 * 1024;
const EXAMPLE_SETS = findMigrationSets(EXAMPLE_FILES), EXAMPLE_CODE = findCode(EXAMPLE_FILES, EXAMPLE_SETS);

/** Reads SQL files that someone picked. They stay in memory, like the files of a project. */
async function readSqlFiles(picked) {
  const files = {};
  for (const file of picked) {
    const path = file.webkitRelativePath || file.name;
    if (/\.sql$/i.test(path) && !shouldIgnorePath(path) && !isBinaryExtension(path) && file.size <= MOST_BYTES) files[path] = { path, content: await file.text() };
  }
  return findMigrationSets(files);
}

/** The migrations of a project, and the rest of its code. */
function useProjectFiles(files) {
  return useMemo(() => {
    const sets = findMigrationSets(files);
    return { sets, code: files ? findCode(files, sets) : null };
  }, [files]);
}

/** Plays the SQL migrations of the open project like a film, and shows which screens still use an old name. */
export default function MigrationRehearsalSuite({ active, focus, ...props }) {
  const preview = focus?.kind === 'rename' || focus?.kind === 'comparison';
  return (
    <>
      {preview && <SchemaPreview active={active} focus={focus} {...props} />}
      <div className="h-full" hidden={preview}>
        <ProjectRehearsal active={active && !preview} {...props} />
      </div>
    </>
  );
}

function SchemaPreview({ active, focus, repoFiles, repoName, onOpenProject, onOpenFile }) {
  const openSuite = useOpenSuite();
  const { code } = useProjectFiles(repoFiles);
  return (
    <Rehearsal active={active} migrations={focus.migrations} initialDraft={focus.draft}
      code={code} files={repoFiles || {}} name={repoName || 'DB Schema'} title="DB Schema"
      onOpenProject={onOpenProject} onOpenFile={repoFiles ? onOpenFile : null}
      notice={<div className="rk-rehearsal-notice">
        {focus.kind === 'comparison'
          ? <p>DB Schema comparison. Rehearsing column changes against the pinned structure. Custom types use text. This preview lasts until you leave.</p>
          : <p>Renaming <code>{focus.label}</code> from DB Schema. Edit the new name in the SQL draft. This preview lasts until you leave.</p>}
        <button type="button" className="rk-dna-button" onClick={() => openSuite('schema')}>Back to DB Schema</button>
        <button type="button" className="rk-dna-button" onClick={() => openSuite('rehearsal')}>My migrations</button>
      </div>} />
  );
}

function ProjectRehearsal({ active, repoFiles, repoName, onOpenProject, onOpenFile }) {
  const [project, setProject] = useState({ files: repoFiles, name: repoName, count: 0 });
  const [loaded, setLoaded] = useState({ sets: [], error: '' });
  const [choice, setChoice] = useState('');
  // A project that is opened while another module is on is only read when this one shows again.
  if (active && project.files !== repoFiles) {
    setProject({ files: repoFiles, name: repoName, count: project.count + 1 });
    setChoice('');
  }
  const input = useRef(null);

  const { sets, code } = useProjectFiles(project.files);
  const options = [
    ...sets.map((set) => ({ value: `project ${set.id}`, label: set.folder || project.name, tag: `${set.migrations.length}`, set })),
    ...loaded.sets.map((set) => ({ value: `loaded ${set.id}`, label: set.folder || 'Your .sql files', tag: `${set.migrations.length}`, set, isLoaded: true })),
    { value: 'example', label: 'Example workshop', tag: `${EXAMPLE_SETS[0].migrations.length}`, set: EXAMPLE_SETS[0] },
  ];
  const source = options.find((o) => o.value === choice) || (project.files && !sets.length ? null : options[0]), isExample = source?.value === 'example';

  async function load(event) {
    const picked = [...event.target.files];
    event.target.value = '';
    if (!picked.length) return;
    const found = await readSqlFiles(picked);
    setLoaded((old) => ({ sets: found.length ? found : old.sets, error: found.length ? '' : 'These files do not create or change a table. Pick .sql files of up to 500 KB with your migrations.' }));
    if (found.length) setChoice(`loaded ${found[0].id}`);
  }

  const loadButton = (
    <>
      <input ref={input} type="file" accept=".sql" multiple hidden onChange={load} />
      <button type="button" className="rk-dna-button" title="Rehearse .sql files from your computer. They stay in your browser." onClick={() => input.current.click()}><Upload aria-hidden="true" /><span>Load .sql files</span></button>
    </>
  );
  const problem = loaded.error && <p role="alert" className="rk-rehearsal-error">{loaded.error}</p>;

  if (!source) {
    return (
      <div className="rk-rehearsal rk-empty-state h-full">
        <p className="text-sm font-semibold">No SQL migrations in this project</p>
        <p className="mt-1 max-w-md text-xs text-[var(--text-muted)]">Migration Rehearsal plays .sql files that create or change tables, such as those of Prisma, Drizzle, Supabase or Flyway. Migrations written in JavaScript or Python are not read.</p>
        {problem}
        <div className="rk-rehearsal-actions mt-3">{loadButton}<button type="button" className="rk-dna-button" onClick={() => setChoice('example')}>Show the example</button></div>
      </div>
    );
  }
  return (
    <Rehearsal key={`${project.count} ${source.value} ${source.set.migrations.length}`} active={active} migrations={source.set.migrations}
      code={isExample ? EXAMPLE_CODE : code} files={isExample ? EXAMPLE_FILES : project.files || {}} name={isExample ? EXAMPLE_NAME : project.name} title={isExample ? EXAMPLE_NAME : source.isLoaded ? source.label : project.name}
      onOpenProject={onOpenProject} onOpenFile={isExample || !project.files ? null : onOpenFile}
      sources={<>{options.length > 1 && <GlideSelect options={options} value={source.value} onChange={setChoice} ariaLabel="Migrations to play" menuWidth={260} align="right" />}{loadButton}</>}
      notice={(problem || isExample) && (
        <div className="rk-rehearsal-notice">
          {problem || <p>This is an example bicycle workshop. {project.files ? 'Your own project is still open.' : 'Open a project to rehearse your own migrations. Nothing leaves your browser.'}</p>}
          {isExample && <button type="button" className="rk-dna-button" onClick={project.files ? () => setChoice('') : onOpenProject}>{project.files ? 'Back to my project' : 'Open a project'}</button>}
        </div>
      )} />
  );
}
