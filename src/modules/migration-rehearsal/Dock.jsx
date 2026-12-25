import { Pause, Play, SkipBack, SkipForward, StepBack, StepForward } from 'lucide-react';
import FilmStrip from './FilmStrip.jsx';

const SPEEDS = [1, 2, 0.5];
/** With more migrations than this, gaps between them would take most of the bar. */
const MOST_GAPS = 120;

/** The whole film as one bar, with a part for each migration. It is red where screens are broken. */
function Timeline({ cuts, marks, position, onGo }) {
  const runs = [];
  cuts.forEach(({ scene }, i) => {
    const tone = marks[i].broken ? 'stop' : marks[i].check ? 'warn' : 'fine', isPast = i <= position, last = runs.at(-1);
    if (last && last.scene === scene && last.tone === tone && last.isPast === isPast) last.size++;
    else runs.push({ scene, tone, isPast, size: 1, isStart: last?.scene !== scene });
  });
  function seek(event) {
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId);
    else if (!event.buttons) return;
    const { left, width } = event.currentTarget.getBoundingClientRect(), next = Math.max(0, Math.min(cuts.length - 1, Math.floor(((event.clientX - left) / width) * cuts.length)));
    if (next !== position) onGo(next);
  }
  return (
    <div className="rk-timeline" aria-hidden="true" onPointerDown={seek} onPointerMove={seek}>
      {runs.map(({ tone, isPast, size, isStart }, i) => <i key={i} style={{ flexGrow: size }} data-tone={tone} data-past={isPast || undefined} data-start={(isStart && i > 0 && cuts.at(-1).scene < MOST_GAPS) || undefined} />)}
    </div>
  );
}

/** The controls of the film: the bar, the buttons and the strip. */
export default function Dock({ film, cuts, marks, places, player, by, speed, stops, isDrafting, tell, onBy, onSpeed, onStops, onScene, onDraft }) {
  const { position, isPlaying, go, toggle } = player, last = cuts.length - 1, scene = film.scenes[cuts[position].scene];
  const label = position ? `${by === 'migration' ? 'Migration' : 'Step'} ${position} of ${last}` : 'Before the first migration';
  return (
    <section className="rk-dock" aria-label="Film controls">
      <Timeline cuts={cuts} marks={marks} position={position} onGo={go} />
      <div className="rk-transport">
        <div className="rk-transport-keys">
          <button type="button" className="rk-ws-icon-btn" disabled={!position} aria-label="Previous migration" title="Previous migration (Shift + Left)" onClick={() => onScene(-1)}><SkipBack aria-hidden="true" /></button>
          <button type="button" className="rk-ws-icon-btn" disabled={!position} aria-label="One step back" title="One step back (Left)" onClick={() => go(position - 1)}><StepBack aria-hidden="true" /></button>
          <button type="button" className="rk-play rk-cta" aria-label={isPlaying ? 'Pause' : 'Play'} title={`${isPlaying ? 'Pause' : 'Play'} (Space)`} onClick={toggle}>{isPlaying ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}</button>
          <button type="button" className="rk-ws-icon-btn" disabled={position === last} aria-label="One step forward" title="One step forward (Right)" onClick={() => go(position + 1)}><StepForward aria-hidden="true" /></button>
          <button type="button" className="rk-ws-icon-btn" disabled={position === last} aria-label="Next migration" title="Next migration (Shift + Right)" onClick={() => onScene(1)}><SkipForward aria-hidden="true" /></button>
        </div>
        <p className="rk-transport-place rk-nums"><strong>{label}</strong>{scene && <span>{scene.name || scene.title}</span>}</p>
        <label className="rk-transport-stops"><input type="checkbox" checked={stops} onChange={(event) => onStops(event.target.checked)} /> Stop when a screen breaks</label>
        <button type="button" className="rk-dna-button rk-nums" aria-label={`Speed ${speed}`} title="Change the speed" onClick={() => onSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>{speed}×</button>
        <div className="rk-dna-segment" role="group" aria-label="Move by">
          {[['step', 'Change'], ['migration', 'Migration']].map(([id, text]) => <button key={id} type="button" aria-pressed={by === id} title={`Move one ${text.toLowerCase()} at a time`} onClick={() => onBy(id)}>{text}</button>)}
        </div>
      </div>
      <FilmStrip film={film} cuts={cuts} marks={marks} places={places} position={position} label={label} tell={tell} isDrafting={isDrafting} onGo={go} onDraft={onDraft} />
    </section>
  );
}
