import { Check, ClipboardList, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { copyToClipboard } from '../../core/download.js';
import { buildFilm, compareFrames, findInFilm } from '../../core/rehearsal/film.js';
import { buildFixList } from '../../core/rehearsal/report.js';
import { cutFilm, layoutFilm, stageAt } from '../../core/rehearsal/stage.js';
import { followScreens, judgeFrame, markCuts, nameHistory, namesToFind, oldNames, usedBy, usersOf } from '../../core/rehearsal/verdict.js';
import { describeChanges, describeTurns, plainText, summarize } from '../../core/rehearsal/words.js';
import { useFilmPlayer } from '../../hooks/useFilmPlayer.js';
import { useRehearsalUsage } from '../../hooks/useRehearsalUsage.js';
import Details from './Details.jsx';
import Dock from './Dock.jsx';
import RollbackDialog from './RollbackDialog.jsx';
import DeploymentDialog from './DeploymentDialog.jsx';
import DataChecks from './DataChecks.jsx';
import ScreensPanel from './ScreensPanel.jsx';
import ScriptPanel from './ScriptPanel.jsx';
import Stage from './Stage.jsx';
import Words from './Words.jsx';
import Wires from './Wires.jsx';

const DRAFT = { title: 'Your change', name: '', version: '', path: '', folder: '' };
const LEADER_TIME = 1100, TYPING_PAUSE = 900, MOST_WIRES = 24;
const VIEWS = [['stage', 'Diagram'], ['screens', 'Screens'], ['script', 'SQL']];
const TONES = { broken: 'stop', check: 'warn', waiting: 'wait', works: 'good' };
const NOBODY = new Set();
/** Long enough to read the caption. */
const readingTime = (text) => Math.min(5500, 900 + 30 * text.length);

/** The film of the migrations, where every table stands, and the names to complete in a draft. */
function useBase(migrations) {
  return useMemo(() => {
    const film = buildFilm(migrations);
    return { film, places: layoutFilm(film), schema: Object.fromEntries(film.frames.at(-1).tables.map((t) => [t.name, t.columns.map((c) => c.name)])) };
  }, [migrations]);
}

/** The same film with a draft behind the last migration. */
function useFilm(base, draft) {
  return useMemo(() => {
    if (draft === null) return base;
    const film = buildFilm([{ ...DRAFT, sql: draft }], base.film);
    return { film, places: layoutFilm(film, base.places) };
  }, [base, draft]);
}

/** The names to look for in the code. Typing a draft makes new ones, which are looked up once the typing stops. */
function useNames(history) {
  const key = useMemo(() => JSON.stringify(namesToFind(history)), [history]);
  const [settled, setSettled] = useState(key);
  useEffect(() => { const timer = setTimeout(() => setSettled(key), TYPING_PAUSE); return () => clearTimeout(timer); }, [key]);
  return useMemo(() => JSON.parse(settled), [settled]);
}

/** Says what the current step does, like the subtitles of a film. */
function Caption({ changes, mark, isBlank }) {
  if (isBlank) return <div className="rk-caption" role="status"><p>Write a change in SQL, or click a column to drop or rename it</p></div>;
  return (
    <div className="rk-caption" role="status">
      <p><Words parts={describeChanges(changes)} /></p>
      {mark.notes.map(({ tone, text }) => <p key={text} data-tone={tone}>{text}</p>)}
      {describeTurns(mark.turns).map(({ tone, text }) => <p key={text} data-tone={tone}>{text}</p>)}
    </div>
  );
}

/** The countdown before a film. Its dial is the play button. */
function Leader({ title, film, isRunning, problem, onPlay, onProblem }) {
  const steps = film.frames.length - 1, count = film.scenes.length;
  return (
    <div className="rk-leader">
      <button type="button" className="rk-leader-dial" data-running={isRunning || undefined} aria-label="Play the film" onClick={onPlay}>
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle className="rk-leader-sweep" cx="100" cy="100" r="45" pathLength="1" />
          <path d="M100 0V200M0 100H200" /><circle cx="100" cy="100" r="90" /><circle cx="100" cy="100" r="78" />
          <path className="rk-leader-play" d="M86 74L128 100L86 126Z" />
        </svg>
      </button>
      <h2>{title}</h2>
      <p>{count} {count === 1 ? 'migration' : 'migrations'} in {steps} {steps === 1 ? 'step' : 'steps'}</p>
      {problem > 0 && <button type="button" className="rk-dna-button" onClick={onProblem}>Go to the first problem</button>}
    </div>
  );
}

/** One set of migrations as a film, next to the screens that read the tables. `code` is left out when no project is open. */
export default function Rehearsal({ active, migrations, code, files, name, title, sources, notice, onOpenProject, onOpenFile, initialDraft = null }) {
  const [draft, setDraft] = useState(initialDraft);
  const [rollback, setRollback] = useState(null);
  const [deployment, setDeployment] = useState(null);
  const [checking, setChecking] = useState(null);
  const [by, setBy] = useState('step');
  const [stops, setStops] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [selected, setSelected] = useState(null);
  const [hovered, setHovered] = useState(null);
  const [view, setView] = useState(initialDraft ? 'script' : 'stage');
  const [isCopied, setIsCopied] = useState(false);
  const body = useRef(null), panel = useRef(null), mouse = useRef('');

  const played = useDeferredValue(draft), isDrafting = played !== null, isBlank = isDrafting && !played.trim();
  const base = useBase(migrations), { film, places } = useFilm(base, played);
  const history = useMemo(() => nameHistory(film), [film]), names = useNames(history);
  const { usage, isReading, done, total, error } = useRehearsalUsage(code, names);

  const cuts = useMemo(() => cutFilm(film, by), [film, by]);
  const marks = useMemo(() => markCuts(film, cuts, followScreens(film, history, usage)), [film, cuts, history, usage]);
  const tell = useCallback((i) => (i ? plainText(describeChanges(compareFrames(film.frames[cuts[i].from], film.frames[cuts[i].at]))) : 'Before the first migration'), [film, cuts]);
  const holdFor = useCallback((i) => (i ? readingTime([tell(i), ...marks[i].notes.map((n) => n.text), ...describeTurns(marks[i].turns).map((t) => t.text)].join(' ')) : LEADER_TIME) / speed, [tell, marks, speed]);
  const stopsAt = useCallback((i) => stops && marks[i].turns.broken.length > 0, [stops, marks]);
  const player = useFilmPlayer(cuts, { isActive: active, holdFor, stopsAt, initialFrame: initialDraft ? Infinity : 0 }), { position, go, goToFrame, toggle } = player;

  const cut = cuts[position], mark = marks[position], last = film.frames.length - 1;
  const judged = useMemo(() => judgeFrame(film, history, usage, cut.at), [film, history, usage, cut.at]);
  const ending = useMemo(() => judgeFrame(film, history, usage, last), [film, history, usage, last]);
  const stage = useMemo(() => stageAt(film, cut.from, cut.at, oldNames(judged)), [film, cut, judged]);
  const troubled = ending.filter((f) => f.old.length), broken = ending.filter((f) => f.screen && f.state === 'broken');
  const problem = broken.length ? cuts.findIndex((c) => c.at >= Math.min(...broken.map((f) => f.since))) : 0;

  // What is under the mouse, or else selected, stays bright together with everything that belongs to it.
  const focus = (hovered?.position === position && hovered) || selected, picked = selected?.uid && !findInFilm(film, selected.uid, cut.at) ? null : selected;
  const users = useMemo(() => (focus?.uid ? usersOf(film, history, usage, focus.uid, cut.at) : []), [focus, film, history, usage, cut.at]);
  const near = useMemo(() => (!focus ? null : focus.path ? usedBy(history, usage, focus.path, cut.at) : new Set([focus.uid])), [focus, history, usage, cut.at]);
  const chosen = useMemo(() => {
    if (!picked) return NOBODY;
    const uids = picked.path ? usedBy(history, usage, picked.path, cut.at) : new Set([picked.uid]);
    return new Set(stage.tables.filter((t) => uids.has(t.uid) || t.rows.some((r) => uids.has(r.uid))).map((t) => t.uid));
  }, [picked, history, usage, cut.at, stage]);

  const wires = useMemo(() => {
    const wire = (from, to, state) => ({ id: `${from}>${to}>${cut.at}`, from, to, tone: TONES[state] });
    const olds = (file, isNew) => file.old.filter((o) => !isNew || (o.since > cut.from && o.since <= cut.at)).map((o) => wire(o.columnUid || o.tableUid, file.path, o.sure ? 'broken' : 'check'));
    let found = [];
    if (focus?.path) {
      const file = judged.find((f) => f.path === focus.path);
      if (file) found = file.old.length ? olds(file) : stage.tables.filter((t) => file.reads.includes(t.name)).map((t) => wire(t.uid, file.path, file.state));
    } else if (focus) found = users.map((user) => wire(focus.uid, user.path, user.state));
    else found = judged.filter((f) => mark.turns.broken.includes(f.path) || mark.turns.check.includes(f.path)).flatMap((f) => olds(f, true));
    // A file that uses two old names of one column still gets one line, in the worse color.
    const lines = new Map();
    for (const line of found) if (!lines.has(line.id) || line.tone === TONES.broken) lines.set(line.id, line);
    return [...lines.values()].slice(0, MOST_WIRES);
  }, [focus, users, judged, stage, mark, cut]);

  /** Only a mouse that moves counts. While the film plays, tables also come and go under one that rests. */
  function hover(target, event) {
    if (!target) setHovered(null);
    else if (event.pointerType === 'mouse' && mouse.current !== `${event.clientX} ${event.clientY}`) setHovered({ ...target, position });
  }
  function select(next) {
    setSelected(next);
    setHovered(null);
    if (next) setView('screens');
  }
  function tryChange(sql = '') {
    setDraft((old) => [old?.trim(), sql].filter(Boolean).join('\n'));
    goToFrame(Infinity);
    setHovered(null);
    setView(sql ? 'stage' : 'script');
  }
  function discard() {
    setDraft(null);
    goToFrame(base.film.frames.length - 1);
  }
  /** Goes to the start of the migration that is on, then to the one before it, like the buttons of a music player. */
  function goToScene(step) {
    const starts = cuts.flatMap((c, i) => (i && c.scene !== cuts[i - 1].scene ? [i] : [])), next = step < 0 ? starts.findLast((i) => i < position) : starts.find((i) => i > position);
    go(next ?? (step < 0 ? 0 : cuts.length - 1));
  }
  async function copy() {
    if (!(await copyToClipboard(buildFixList({ project: name, film, judged: ending, draft: played || '' }))).ok) return;
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 1600);
  }

  const onKey = useEffectEvent((event) => {
    if (rollback !== null || deployment !== null) return;
    // Every React Flow on the page claims Space, also the hidden ones of other modules.
    if ((event.defaultPrevented && event.key !== ' ') || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.('input:not([type="checkbox"]), textarea, select, [contenteditable="true"], [role="dialog"], [role="combobox"], [role="listbox"], [role="menu"]')) return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key], isInFilm = event.target === document.body || event.target.closest?.('.rk-dock');
    if (event.key === ' ' && !event.target.closest?.('button, a, summary, input')) toggle();
    else if (step) { if (event.shiftKey) goToScene(step); else go(position + step); } else if (isInFilm && event.key === 'Home') go(0);
    else if (isInFilm && event.key === 'End') go(cuts.length - 1);
    else if (event.key === 'Escape' && selected) select(null);
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    if (!active) return undefined;
    const listen = (event) => onKey(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [active]);
  useEffect(() => { panel.current?.scrollTo({ top: 0 }); }, [selected]);

  const summary = !code ? 'Open a project to see which of its screens break.' : error || (isReading ? 'Reading which screens use which columns…' : summarize(ending, isDrafting && !isBlank));
  const shared = { film, history, usage, files, at: cut.at, hasCode: Boolean(code), onHover: hover, onFrame: goToFrame, onTry: tryChange, onOpenFile };
  return (
    <div className="rk-rehearsal">
      <header className="rk-module-header">
        <p className="rk-rehearsal-summary" role="status" data-tone={broken.length ? 'stop' : undefined}>{summary}</p>
        <div className="rk-rehearsal-actions">
          <button type="button" className="rk-dna-button" disabled={draft !== played || !film.scenes.length}
            onClick={() => { go(position); setChecking(cut.scene < 0 ? film.scenes.length - 1 : cut.scene); }}>Data checks</button>
          {sources}
          <button type="button" className="rk-dna-button" disabled={draft !== played || !film.scenes.length}
            onClick={() => { go(position); setDeployment(cut.scene < 0 ? film.scenes.length - 1 : cut.scene); }}>Deployment compatibility</button>
          <button type="button" className="rk-dna-button" disabled={draft !== played}
            onClick={() => { go(position); setRollback(cut.scene < 0 ? film.scenes.length - 1 : cut.scene); }}>
            <RotateCcw aria-hidden="true" />Test rollback
          </button>
          {!isDrafting && <button type="button" className="rk-dna-button" onClick={() => tryChange()}><Plus aria-hidden="true" /><span>Try a change</span></button>}
          {troubled.length > 0 && <button type="button" className="rk-cta rk-ws-btn" onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <ClipboardList aria-hidden="true" />}<span>{isCopied ? 'Copied' : 'Copy fix list'}</span></button>}
          <div className="rk-dna-segment rk-rehearsal-views" role="group" aria-label="View">
            {VIEWS.map(([id, text]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{text}</button>)}
          </div>
        </div>
      </header>
      {notice}
      {active && rollback !== null && <RollbackDialog film={film} initial={rollback} onClose={() => setRollback(null)} />}
      {active && deployment !== null && <DeploymentDialog film={film} initial={deployment} usage={usage} onClose={() => setDeployment(null)} />}
      {active && checking !== null && <DataChecks film={film} initial={checking} onClose={() => setChecking(null)} />}
      <div ref={body} className="rk-rehearsal-body" data-view={view} onPointerMove={(event) => { mouse.current = `${event.clientX} ${event.clientY}`; }}>
        <Stage stage={stage} places={places} near={near} selected={picked?.uid} chosen={chosen} onSelect={select} onHover={hover}>
          {position ? <Caption key={cut.at} changes={stage.changes} mark={mark} isBlank={isBlank && cut.at === last} />
            : <Leader title={title} film={film} isRunning={player.isPlaying} problem={problem} onPlay={toggle} onProblem={() => go(problem)} />}
        </Stage>
        <aside aria-label="SQL and screens">
          <ScriptPanel film={film} cut={cut} draft={played === null ? null : draft} schema={base.schema} onFrame={goToFrame} onDraft={(sql) => { setDraft(sql); goToFrame(Infinity); }} onDiscard={discard} />
          <div ref={panel} className="rk-screens">
            {picked ? <Details selected={picked} judged={judged} onSelect={select} {...shared} />
              : !code ? <div className="rk-screens-empty"><p>The film plays without a project. Open one to see its screens here, and which of them turn red.</p><button type="button" className="rk-dna-button" onClick={onOpenProject}>Open a project</button></div>
                : isReading ? <div className="rk-screens-empty"><p>Reading the code{total ? `: file ${done} of ${total}` : '…'}</p><progress max={total || 1} value={done} /></div>
                  : judged.length ? <ScreensPanel judged={judged} turning={[...mark.turns.broken, ...mark.turns.check]} near={focus?.uid ? new Set(users.map((u) => u.path)) : null} onSelect={select} onHover={hover} />
                    : <div className="rk-screens-empty"><p>{error || 'No code in this project was found that reads these tables.'}</p></div>}
          </div>
        </aside>
        <Wires container={body} pairs={wires} />
      </div>
      <Dock film={film} cuts={cuts} marks={marks} places={places} player={player} by={by} speed={speed} stops={stops} isDrafting={isDrafting} tell={tell}
        onBy={setBy} onSpeed={setSpeed} onStops={setStops} onScene={goToScene} onDraft={() => tryChange()} />
    </div>
  );
}
