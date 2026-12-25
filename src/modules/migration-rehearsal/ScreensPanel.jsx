import { FileCode2 } from 'lucide-react';
import { motion, MotionConfig } from 'motion/react';
import { describeFile, screenName, STATE_TITLES } from '../../core/rehearsal/words.js';
import Words from './Words.jsx';

const GROUPS = Object.entries(STATE_TITLES);
/** With more screens than this, gliding to another group costs too much. */
const MOST_GLIDING = 60;

/** A small window that shows how a screen is doing. */
export function MiniWindow({ state }) {
  return (
    <svg className="rk-window" data-state={state} viewBox="0 0 40 30" aria-hidden="true">
      <rect x="1" y="1" width="38" height="28" rx="4" />
      <path d="M1 8.5H39" />
      {state === 'works' && <path className="rk-window-lines" d="M7 14.5H28M7 19H33M7 23.5H22" />}
      {state === 'waiting' && <path className="rk-window-lines" strokeDasharray="0.1 5" d="M8 14.5H28M8 19H33M8 23.5H23" />}
      {state === 'broken' && <path className="rk-window-crack" d="M13 8.5L18 15L14 19L22 29M18 15L28 12.5M14 19L6 21.5" />}
      {state === 'check' && <text x="20" y="25">?</text>}
    </svg>
  );
}

/** One screen, or another file, with what it asks for. */
export function FileButton({ file, isNear, isTurning, children, onSelect, onHover }) {
  return (
    <button type="button" className="rk-screen" data-path={file.path} data-state={file.state} data-near={isNear || undefined} data-turning={isTurning || undefined} title={file.path}
      onClick={() => onSelect({ path: file.path })} onPointerEnter={(event) => onHover({ path: file.path }, event)} onPointerLeave={() => onHover(null)}>
      {file.screen ? <MiniWindow state={file.state} /> : <FileCode2 className="rk-screen-file" aria-hidden="true" />}
      <span><strong>{file.screen ? screenName(file.path) : file.path}</strong><small>{children}</small></span>
    </button>
  );
}

/** Every screen of the project that reads the database, the broken ones first. */
export default function ScreensPanel({ judged, turning, near, onSelect, onHover }) {
  const screens = judged.filter((f) => f.screen), others = judged.filter((f) => !f.screen && f.old.length), glides = screens.length <= MOST_GLIDING;
  const shared = (file) => ({ file, isNear: near?.has(file.path), isTurning: turning.includes(file.path), onSelect, onHover });
  return (
    <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 420, damping: 38 }}>
      <ul className="rk-screen-list" aria-label="Screens">
        {GROUPS.flatMap(([state, title]) => {
          const files = screens.filter((f) => f.state === state);
          return !files.length ? [] : [
            <motion.li key={state} layout={glides ? 'position' : false}><h3 data-state={state}>{title} <span>{files.length}</span></h3></motion.li>,
            ...files.map((file) => <motion.li key={file.path} layout={glides ? 'position' : false}><FileButton {...shared(file)}><Words parts={describeFile(file)} /></FileButton></motion.li>),
          ];
        })}
      </ul>
      {others.length > 0 && (
        <details className="rk-other-files" open={!screens.length || undefined}>
          <summary>Other code that uses old names <span>{others.length}</span></summary>
          <ul>{others.map((file) => <li key={file.path}><FileButton {...shared(file)}><Words parts={describeFile(file)} /></FileButton></li>)}</ul>
        </details>
      )}
    </MotionConfig>
  );
}
