import { Search } from 'lucide-react';
import { memo, useRef } from 'react';
import { heightAt, linePath } from '../../core/growth/curve.js';
import { LEVELS, MIN_ROWS } from '../../core/growth/estimate.js';
import { fullNumber, otherLoad, plural } from '../../core/growth/words.js';
import { Place, RouteName } from './Words.jsx';

const A_DRAG = 5, MANY = 12;

/** The curve of one route, in the colour of its level. The old curve stays as a thin line while a fix is on. */
const LaneCurve = memo(function LaneCurve({ id, curve, old, top }) {
  const line = linePath(curve, top);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="100" y1="0" y2="0">
        {curve.turns.flatMap(({ place, level }, i) => [place, curve.turns[i + 1]?.place ?? 1].map((offset, end) => <stop key={`${i} ${end}`} offset={offset} data-level={level} />))}
      </linearGradient>
      {old && <path className="rk-lane-old" d={linePath(old, top)} />}
      <path className="rk-lane-fill" d={`${line}V100H0Z`} fill={`url(#${id})`} />
      <path className="rk-lane-line" d={line} stroke={`url(#${id})`} />
    </svg>
  );
});

function Lane({ lane: { route, curve, old, total, was }, place, top, isPicked, onPick }) {
  const other = otherLoad(total);
  return (
    <li>
      <button type="button" className="rk-lane" data-route={route.id} aria-pressed={isPicked} onClick={() => onPick(route.id)}
        title={curve.heavyFrom === null ? 'Not heavy up to a million rows' : curve.heavyFrom === MIN_ROWS ? 'Heavy at any size' : `Heavy from about ${fullNumber(curve.heavyFrom)} rows`}>
        <span className="rk-lane-name"><RouteName route={route} /></span>
        <span className="rk-lane-graph">
          <span className="rk-lane-plot">
            <LaneCurve id={`rk-load-${route.id}`} curve={curve} old={old} top={top} />
            <i data-level={total.level} style={{ bottom: `${heightAt(curve, place, top) * 100}%` }} />
          </span>
        </span>
        <span className="rk-lane-read">
          <strong>{fullNumber(total.read)}</strong>
          <span className="sr-only"> rows read. {LEVELS[total.level].label}.</span>
          {was !== null && <del><span className="sr-only">Before: </span>{fullNumber(was)}</del>}
          {other && <small>{other}</small>}
        </span>
      </button>
    </li>
  );
}

/** Routes without a curve, and the lines to look at. */
function Quiet({ routes, why, onOpenFile }) {
  if (!routes.length) return null;
  return (
    <details className="rk-quiet">
      <summary>{plural(routes.length, 'route')} {why}</summary>
      <ul>
        {routes.map((route) => (
          <li key={route.id}>
            <span className="rk-lane-name"><RouteName route={route} /></span>
            <span>{(route.unread.length ? route.unread : [{ path: route.file, line: route.line }]).map(({ path, line }) => <Place key={`${path}:${line}`} path={path} line={line} onOpenFile={onOpenFile} />)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** One lane for each route, on the scale of the slider. A drag over the curves moves the cursor, a click opens the route. */
export default function Lanes({ lanes, quiet, levels, place, top, picked, search, onSearch, onPick, onMove, onOpenFile }) {
  const drag = useRef(null), words = search.toLowerCase().split(/\s+/).filter(Boolean), shown = lanes.filter(({ words: known }) => words.every((word) => known.includes(word)));

  function grab(event) {
    // Firefox only names the button that was pressed, not the curve inside it, so the place decides.
    const box = event.button ? null : event.target.closest('.rk-lane')?.querySelector('.rk-lane-graph').getBoundingClientRect(), { clientX: x, clientY: y } = event;
    drag.current = box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? { id: event.pointerId, x, box, isMoving: false } : null;
  }
  function pull(event) {
    const { current } = drag;
    if (!current || current.id !== event.pointerId || !event.buttons) return;
    if (!current.isMoving && Math.abs(event.clientX - current.x) < A_DRAG) return;
    if (!current.isMoving) event.currentTarget.setPointerCapture(event.pointerId);
    current.isMoving = true;
    onMove((event.clientX - current.box.left) / current.box.width);
  }
  /** A mouse sends a click right after the drag, which may not open the route below it. A finger sends none, so the drag is over in any case. */
  function release() {
    const { current } = drag;
    setTimeout(() => { if (drag.current === current) drag.current = null; });
  }
  function swallow(event) {
    if (drag.current?.isMoving) { event.preventDefault(); event.stopPropagation(); }
  }

  return (
    <div className="rk-lanes">
      <div className="rk-lanes-head">
        {lanes.length > MANY
          ? <label className="rk-dna-search"><Search aria-hidden="true" /><input type="search" value={search} placeholder="Find a route or table" aria-label="Find a route or table" onChange={(event) => onSearch(event.target.value)} /></label>
          : <span className="rk-lanes-title">Routes</span>}
        <ul className="rk-lanes-levels" aria-label="Levels">{LEVELS.map(({ id, label }, level) => <li key={id}><i data-level={level} /> {label} <b>{levels[level]}</b></li>)}</ul>
      </div>
      <ol data-many={lanes.length > MANY || undefined} style={{ '--count': shown.length }} onPointerDown={grab} onPointerMove={pull} onPointerUp={release} onPointerCancel={release} onClickCapture={swallow}>
        {shown.map((lane) => <Lane key={lane.route.id} lane={lane} place={place} top={top} isPicked={picked === lane.route.id} onPick={onPick} />)}
      </ol>
      {!shown.length && <p className="rk-growth-empty">No route or table matches “{search.trim()}”.</p>}
      <Quiet routes={quiet.filter((route) => route.unread.length)} why="with SQL that could not be read" onOpenFile={onOpenFile} />
      <Quiet routes={quiet.filter((route) => !route.unread.length)} why="where no database queries were found" onOpenFile={onOpenFile} />
    </div>
  );
}
