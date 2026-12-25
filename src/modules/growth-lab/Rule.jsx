import { Pause, Play } from 'lucide-react';
import { TICKS } from '../../core/growth/curve.js';
import { fullNumber } from '../../core/growth/words.js';

const HEIGHTS = [9, 14, 20], TALLEST = 20;
const MARKS = TICKS.map(({ place, size }) => `M${place * 100} ${TALLEST}v-${HEIGHTS[size]}`).join('');
const LABELS = ['100', '1K', '10K', '100K', '1M'];
const STEP = 0.0125, STEPS = { ArrowRight: STEP, ArrowUp: STEP, ArrowLeft: -STEP, ArrowDown: -STEP, PageUp: 0.25, PageDown: -0.25 };

/** The scale at the top, with the slider. An invisible range input lies over it, so keys, touch and screen readers work. */
export default function Rule({ place, rows, isPlaying, corner, onMove, onPlay }) {
  function press(event) {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    onMove(place + step);
  }
  return (
    <div className="rk-rule">
      <div className="rk-rule-reading">
        <button type="button" className="rk-rule-play" onClick={onPlay} aria-label={isPlaying ? 'Pause' : 'Play the growth'} title={isPlaying ? 'Pause' : 'Play the growth'}>
          {isPlaying ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        </button>
        <p><strong>{fullNumber(rows)}</strong> rows in every table</p>
      </div>
      <div className="rk-rule-scale">
        <svg viewBox={`0 0 100 ${TALLEST}`} preserveAspectRatio="none" aria-hidden="true"><path d={MARKS} /></svg>
        <ol aria-hidden="true">{LABELS.map((label) => <li key={label}>{label}</li>)}</ol>
        <input type="range" min="0" max="1" step="any" value={place} aria-label="Rows in every table" aria-valuetext={`${fullNumber(rows)} rows`}
          onChange={(event) => onMove(Number(event.target.value))} onKeyDown={press} />
        <i className="rk-glass" aria-hidden="true"><b /></i>
      </div>
      <p className="rk-rule-unit">{corner[0]} <small>{corner[1]}</small></p>
    </div>
  );
}
