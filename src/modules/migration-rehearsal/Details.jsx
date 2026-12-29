import { ArrowLeft, GitBranch, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { findInFilm, lifeOf, tableLabel } from '../../core/rehearsal/film.js';
import { usersOf } from '../../core/rehearsal/verdict.js';
import { describeChanges, nameNow, screenName, STATE_TITLES, writeChange } from '../../core/rehearsal/words.js';
import { Excerpt } from './CodeBlock.jsx';
import { FileButton, MiniWindow } from './ScreensPanel.jsx';
import Words from './Words.jsx';

const USES = { broken: 'Still asks for ', check: 'May still ask for ', waiting: 'Already asks for ', works: 'Asks for ' };

function Place({ path, line, onOpenFile }) {
  const text = <>{path}<b>:{line}</b></>;
  return onOpenFile ? <button type="button" className="rk-place" title="Show this file in Repository DNA" onClick={() => onOpenFile(path)}>{text}</button> : <span className="rk-place">{text}</span>;
}

/** A link to the step of the film where something changed. */
function StepLink({ film, frame, onFrame }) {
  const scene = film.scenes[film.frames[frame].scene];
  return <button type="button" className="rk-step-link" title="Go to this step" onClick={() => onFrame(frame)}>{scene.name || scene.title}</button>;
}

function OldName({ old, film, files, onFrame, onOpenFile }) {
  const tone = old.sure ? 'stop' : 'warn';
  return (
    <article className="rk-case" data-tone={tone}>
      <h3><code>{old.label}</code> {old.now ? <>is now <code>{nameNow(old)}</code></> : 'is gone'}</h3>
      <p>Changed by <StepLink film={film} frame={old.since} onFrame={onFrame} />.{!old.sure && ' This name is short, so the code may mean something else. Check it by hand.'}</p>
      <ol className="rk-steps">
        {old.steps.map((step) => (
          <li key={`${step.path}:${step.line}`}>
            <Place path={step.path} line={step.line} onOpenFile={onOpenFile} />
            <small>{step.text}</small>
            <Excerpt content={files[step.path]?.content} line={step.line} tone={step.own ? tone : undefined} />
          </li>
        ))}
      </ol>
    </article>
  );
}

function FileDetails({ file, path, film, files, onFrame, onOpenFile }) {
  const state = file?.state;
  return (
    <>
      <div className="rk-film-details-title" data-path={path}>
        {(!file || file.screen) && <MiniWindow state={state || 'waiting'} />}
        <div><h2>{file && !file.screen ? path.split('/').at(-1) : screenName(path)}</h2><p data-state={state}>{state ? STATE_TITLES[state] : 'Reads none of these tables at this point'}</p></div>
      </div>
      {file?.old.map((old) => <OldName key={old.id} old={old} film={film} files={files} onFrame={onFrame} onOpenFile={onOpenFile} />)}
      {file?.later.length > 0 && (
        <section>
          <h3>Needs a later step</h3>
          <ul className="rk-life">{file.later.map(({ label, from }) => <li key={label}><code>{label}</code> comes with <StepLink film={film} frame={from} onFrame={onFrame} /></li>)}</ul>
        </section>
      )}
      {file?.reads.length > 0 && <p className="rk-film-details-text">{file.old.length ? 'Also reads ' : 'Reads '}<Words parts={file.reads.flatMap((name, i) => [...(i ? [i === file.reads.length - 1 ? ' and ' : ', '] : []), { name }])} />.</p>}
      {onOpenFile && <button type="button" className="rk-dna-button" onClick={() => onOpenFile(path)}><GitBranch aria-hidden="true" /> Show in Repository DNA</button>}
    </>
  );
}

/** Drops or renames something in a draft, which plays after the last migration. */
function TryIt({ film, uid, onTry }) {
  const [name, setName] = useState(''), end = film.frames.at(-1), found = findInFilm(film, uid, end.index);
  if (!found?.isHere) return null;
  const { table, column } = found, noun = column ? 'column' : 'table', rename = name.trim();
  const isLinked = end.links.some((l) => l.table !== table.uid && (column ? l.targetColumn === uid : l.target === uid));
  function submit(event) {
    event.preventDefault();
    if (!rename) return;
    onTry(writeChange(table, column, { rename }));
    setName('');
  }
  return (
    <section>
      <h3>Try a change</h3>
      <form className="rk-try" onSubmit={submit}>
        <button type="button" className="rk-dna-button" onClick={() => onTry(writeChange(table, column, { isLinked }))}>Drop this {noun}</button>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New name" aria-label={`New name for the ${noun}`} spellCheck={false} autoComplete="off" maxLength={63} />
        <button type="submit" className="rk-dna-button" disabled={!rename || rename === (column || table).name}>Rename</button>
      </form>
    </section>
  );
}

/** The screens that use a table or column, and after them the other files. */
function Users({ users, onSelect, onHover }) {
  const groups = [['Screens that use it', users.filter((u) => u.screen)], ['Other code that uses it', users.filter((u) => !u.screen)]].filter(([, files]) => files.length);
  if (!groups.length) return <section><h3>Used by</h3><p className="rk-film-details-text">No code in this project was found that uses it.</p></section>;
  return groups.map(([title, files]) => (
    <section key={title}>
      <h3>{title} <span>{files.length}</span></h3>
      <ul className="rk-users">{files.map((file) => <li key={file.path}><FileButton file={file} onSelect={onSelect} onHover={onHover}>{USES[file.state]}<code>{file.label}</code></FileButton></li>)}</ul>
    </section>
  ));
}

function NameDetails({ uid, film, history, usage, at, hasCode, onSelect, onHover, onFrame, onTry }) {
  const { table, column, isHere } = findInFilm(film, uid, at), users = usersOf(film, history, usage, uid, at);
  const facts = column && [column.primaryKey ? 'key' : column.nullable ? 'optional' : 'required', column.unique && !column.primaryKey && 'unique'].filter(Boolean).join(', ');
  return (
    <>
      <div className="rk-film-details-title">
        <div>
          <h2 className="font-mono-code">{column ? <><button type="button" onClick={() => onSelect({ uid: table.uid })}>{tableLabel(table)}</button>.{column.name}</> : tableLabel(table)}</h2>
          <p>{!isHere ? 'Not in the database at this point' : column ? <><code>{column.type || 'unknown type'}</code>, {facts}</> : `Table with ${table.columns.length} ${table.columns.length === 1 ? 'column' : 'columns'}`}</p>
        </div>
      </div>
      <TryIt key={uid} film={film} uid={uid} onTry={onTry} />
      {hasCode && <Users users={users} onSelect={onSelect} onHover={onHover} />}
      {!column && table.columns.length > 0 && (
        <section>
          <h3>Columns <span>{table.columns.length}</span></h3>
          <ul className="rk-columns">{table.columns.map((c) => <li key={c.uid}><button type="button" onClick={() => onSelect({ uid: c.uid })}><code>{c.name}</code>{c.primaryKey && <KeyRound aria-label="Key" />}<small>{c.type}</small></button></li>)}</ul>
        </section>
      )}
      <section>
        <h3>History</h3>
        <ol className="rk-life">{lifeOf(film, uid).map(({ frame, changes }) => <li key={frame} data-now={frame === at || undefined}><StepLink film={film} frame={frame} onFrame={onFrame} /><span><Words parts={describeChanges(changes)} /></span></li>)}</ol>
      </section>
    </>
  );
}

/** What is selected: a screen or file with the way to its old names, or a table or column with the code that uses it. */
export default function Details({ selected, judged, onSelect, ...shared }) {
  return (
    <div className="rk-film-details" key={selected.path || selected.uid}>
      <button type="button" className="rk-ws-ghost-btn rk-film-details-back" onClick={() => onSelect(null)}><ArrowLeft aria-hidden="true" /> {shared.hasCode ? 'All screens' : 'Back'}</button>
      {selected.path ? <FileDetails path={selected.path} file={judged.find((f) => f.path === selected.path)} {...shared} /> : <NameDetails uid={selected.uid} onSelect={onSelect} {...shared} />}
    </div>
  );
}
