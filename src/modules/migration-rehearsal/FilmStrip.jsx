import { Plus } from 'lucide-react';
import { memo, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { boundsOf, drawCell } from '../../core/rehearsal/stage.js';

/** The width of one picture on the strip. The rest of the sizes are in the style sheet. */
const CELL = 84;
const AROUND = 22, PRINT_EVERY = 6, LETTERS = 13, A_CLICK = 5, WHEEL_STEP = 60, SOUND = 12;
/** Blank film before the first picture and after the last one, in multiples of a sprocket hole. */
const BLANK = 150 * 14;

const Cell = memo(function Cell({ film, cut, places, view, index, isLit, isDraft, mark, title }) {
  const paths = useMemo(() => drawCell(film, cut, places), [film, cut, places]);
  const { broken, check } = mark.turns, stops = mark.notes.some((n) => n.tone === 'stop');
  return (
    <div className="rk-cell" style={{ left: index * CELL }} data-lit={isLit || undefined} data-draft={isDraft || undefined} title={title}>
      <svg viewBox={view}>{Object.entries(paths).map(([kind, d]) => d && <path key={kind} data-kind={kind} d={d} />)}</svg>
      {(broken.length > 0 || check.length > 0 || stops) && <b data-tone={broken.length || stops ? 'stop' : 'warn'}>{stops ? '!' : broken.length + check.length}</b>}
    </div>
  );
});

/** The soundtrack of the film: a quiet line that swells where screens break. */
function soundPath(levels, first) {
  const middle = SOUND / 2, soft = 9, height = (level) => level * middle;
  let top = `M${first * CELL} ${middle - height(levels[0] || 0)}`, bottom = '';
  levels.forEach((level, i) => {
    const end = (first + i + 1) * CELL, from = height(level), to = height(levels[i + 1] ?? level);
    top += `H${end - soft}C${end} ${middle - from} ${end} ${middle - to} ${end + soft} ${middle - to}`;
    bottom = `H${end + soft}C${end} ${middle + to} ${end} ${middle + from} ${end - soft} ${middle + from}${bottom}`;
  });
  return `${top}V${middle + height(levels.at(-1) || 0)}${bottom}H${first * CELL}Z`;
}

/** The name of the migration, printed along the edge again and again as on real film. */
function edgePrint(film, cuts, first, last) {
  const prints = [];
  for (let start = 0; start < cuts.length;) {
    const { scene } = cuts[start];
    let end = start;
    while (cuts[end + 1]?.scene === scene) end++;
    for (let at = start; at <= end; at += PRINT_EVERY) {
      const cells = Math.min(PRINT_EVERY, end - at + 1), { name = '', version = '', title = '' } = film.scenes[scene] || {}, text = name || title;
      if (scene >= 0 && at + cells > first && at <= last) prints.push({ at, cells, isStart: at === start, text: version && text.length > cells * LETTERS ? version : text });
    }
    start = end + 1;
  }
  return prints;
}

/** The film, which runs through a fixed gate in the middle. Drag it, scroll it, click a picture, or use the keys. */
export default function FilmStrip({ film, cuts, marks, places, position, label, tell, isDrafting, onGo, onDraft }) {
  const strip = useRef(null), wheel = useRef(0);
  const [drag, setDrag] = useState(null);
  const last = cuts.length - 1, offset = drag ? drag.offset : -(position + 0.5) * CELL;
  const first = Math.max(0, position - AROUND), end = Math.min(last, position + AROUND);
  const view = useMemo(() => { const { x, y, width, height } = boundsOf(Object.values(places)); return `${x} ${y} ${width} ${height}`; }, [places]);
  const loudest = useMemo(() => Math.max(1, ...marks.map((m) => m.broken + m.check)), [marks]);
  const shown = marks.slice(first, end + 1), sound = (count) => soundPath(shown.map((m) => count(m) / loudest), first);

  const onWheel = useEffectEvent((event) => {
    event.preventDefault();
    wheel.current += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const steps = Math.trunc(wheel.current / WHEEL_STEP);
    if (!steps) return;
    wheel.current -= steps * WHEEL_STEP;
    onGo(position + steps);
  });
  useEffect(() => {
    // React listens to the wheel passively, which would let the browser go back a page on a sideways scroll.
    const element = strip.current, listen = (event) => onWheel(event);
    element.addEventListener('wheel', listen, { passive: false });
    return () => element.removeEventListener('wheel', listen);
  }, []);

  function grab(event) {
    if (event.button || event.target.closest('button')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ x: event.clientX, from: offset, offset, moved: 0 });
  }
  function pull(event) {
    if (!drag) return;
    const dx = event.clientX - drag.x, next = Math.max(-(last + 0.5) * CELL, Math.min(-0.5 * CELL, drag.from + dx)), at = Math.round(-next / CELL - 0.5);
    setDrag({ ...drag, offset: next, moved: Math.max(drag.moved, Math.abs(dx)) });
    if (at !== position && Math.abs(dx) >= A_CLICK) onGo(at);
  }
  function release(event) {
    if (!drag) return;
    const { left, width } = event.currentTarget.getBoundingClientRect(), at = Math.floor((event.clientX - left - width / 2 - drag.from) / CELL);
    if (event.type === 'pointerup' && drag.moved < A_CLICK && at >= 0 && at <= last) onGo(at);
    setDrag(null);
  }

  const move = { transform: `translateX(${offset}px)` };
  return (
    <div ref={strip} className="rk-film" data-dragging={drag ? true : undefined} onPointerDown={grab} onPointerMove={pull} onPointerUp={release} onPointerCancel={release}>
      <i className="rk-gate" aria-hidden="true" />
      <div className="rk-film-slider" role="slider" tabIndex={0} aria-label="Place in the film" aria-valuemin={0} aria-valuemax={last} aria-valuenow={position} aria-valuetext={`${label}. ${tell(position)}`}>
        <div className="rk-film-reel" style={move}>
          <i className="rk-film-base" style={{ left: -BLANK, width: cuts.length * CELL + 2 * BLANK }} />
          {edgePrint(film, cuts, first, end).map(({ at, cells, isStart, text }) => <span key={at} className="rk-film-print" data-start={isStart || undefined} style={{ left: at * CELL, width: cells * CELL }}>{text}</span>)}
          {cuts.slice(first, end + 1).map((cut, i) => (
            <Cell key={first + i} film={film} cut={cut} places={places} view={view} index={first + i} isLit={first + i === position} isDraft={isDrafting && cut.scene === film.scenes.length - 1} mark={marks[first + i]} title={tell(first + i)} />
          ))}
          <svg className="rk-film-sound" width={(end + 1) * CELL} height={SOUND}>
            <rect x={first * CELL} y={SOUND / 2 - 0.5} width={(end - first + 1) * CELL} height="1" />
            <path data-tone="warn" d={sound((m) => m.broken + m.check)} />
            <path data-tone="stop" d={sound((m) => m.broken)} />
          </svg>
        </div>
      </div>
      {!isDrafting && (
        <div className="rk-film-reel is-after" style={move}>
          <button type="button" className="rk-cell is-blank" style={{ left: cuts.length * CELL }} onClick={onDraft}><Plus aria-hidden="true" /> Try a change</button>
        </div>
      )}
    </div>
  );
}
