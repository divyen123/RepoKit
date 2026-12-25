import { Check, Copy, Trash2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import GlideSelect from '../../components/GlideSelect.jsx';
import { copyToClipboard } from '../../core/download.js';
import CodeBlock from './CodeBlock.jsx';

const DraftEditor = lazy(() => import('./DraftEditor.jsx'));

/** Long scripts, such as a database dump, only show the lines around the current step. */
const MOST_LINES = 500;

function Script({ scene, frames, marks, onFrame }) {
  const box = useRef(null), line = marks[0]?.line || 1;
  const all = useMemo(() => scene.sql.replace(/\r\n?/g, '\n').trimEnd().split('\n'), [scene]);
  const first = all.length > MOST_LINES ? Math.max(1, line - MOST_LINES / 2) : 1;
  const text = useMemo(() => all.slice(first - 1, first - 1 + MOST_LINES).join('\n'), [all, first]);
  useEffect(() => {
    const code = box.current, now = code.querySelector(`[data-line="${line}"]`);
    if (now) code.scrollTo({ top: Math.max(0, now.offsetTop - code.clientHeight * 0.3), behavior: 'smooth' });
  }, [line, scene]);
  const stops = frames.filter((f) => f.line);
  return <CodeBlock ref={box} text={text} first={first} marks={marks} stops={stops} label={`SQL of ${scene.name}`} isSql onPick={(at) => onFrame(stops.find((f) => f.line <= at && at <= f.endLine).index)} />;
}

/** The SQL behind the picture. The menu leads to any migration, and a click on a statement to its step. */
export default function ScriptPanel({ film, cut, draft, schema, onFrame, onDraft, onDiscard }) {
  const [isCopied, setIsCopied] = useState(false);
  const scene = film.scenes[cut.scene], isDraft = draft !== null && cut.scene === film.scenes.length - 1;
  const frames = scene ? film.frames.slice(scene.first, scene.last + 1) : [], marks = frames.filter((f) => f.line && f.index > cut.from && f.index <= cut.at);
  const options = useMemo(() => film.scenes.map((s) => ({ value: String(s.index), label: s.name || s.title })), [film]);
  async function copy() {
    if (!(await copyToClipboard(draft)).ok) return;
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 1600);
  }
  return (
    <section className="rk-script" aria-label="SQL of this migration">
      <header>
        <GlideSelect options={options} value={scene ? String(scene.index) : ''} placeholder="Choose a migration" ariaLabel="Migration" menuWidth={300} showChecks={false}
          onChange={(index) => onFrame(film.scenes[Number(index)].first)} />
        {isDraft ? (
          <span className="flex gap-1.5">
            <button type="button" className="rk-dna-button" disabled={!draft.trim()} onClick={copy}>{isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy SQL'}</button>
            <button type="button" className="rk-dna-button" onClick={onDiscard}><Trash2 aria-hidden="true" /> Discard</button>
          </span>
        ) : scene && frames.length > 1 && <small className="rk-nums">{frames.length} steps</small>}
      </header>
      {isDraft ? <div className="rk-script-draft"><Suspense fallback={<p className="rk-script-empty">Opening the editor…</p>}><DraftEditor value={draft} schema={schema} onChange={onDraft} /></Suspense></div>
        : scene ? <Script key={scene.index} scene={scene} frames={frames} marks={marks} onFrame={onFrame} />
          : <p className="rk-script-empty">Press play to run {film.scenes.length === 1 ? 'the migration' : `the ${film.scenes.length} migrations in order`}. The SQL of each step shows up here.</p>}
    </section>
  );
}
