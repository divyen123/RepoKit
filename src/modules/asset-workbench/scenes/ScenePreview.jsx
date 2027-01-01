import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export default function ScenePreview({ settings }) {
  const host = useRef(null);
  const [live, setLive] = useState(null);
  const [status, setStatus] = useState({});
  const [clicks, setClicks] = useState(0);

  useEffect(() => {
    let done = false, player;
    import('./sceneModules.js').then(({ createPlayer, getScene }) => {
      if (done) return;
      player = createPlayer(host.current, { onChange: setStatus, onAction: () => setClicks((n) => n + 1) });
      setLive({ player, getScene });
    }).catch(() => { if (!done) setStatus({ failed: true }); });
    return () => { done = true; player?.dispose(); };
  }, []);
  useEffect(() => {
    if (!live) return;
    live.player.set(live.getScene(settings.id), settings);
  }, [live, settings]);

  const { failed, paused, reduced, width, height, engine } = status;
  const ready = engine && !failed;
  const hint = settings.id === 'liquid' && clicks ? `Clicked ${clicks}${clicks === 1 ? ' time' : ' times'}`
    : reduced && paused ? 'Reduced motion is on. Press Play to animate.'
    : settings.pointer ? 'Move the pointer or use arrow keys' : 'Pointer control off';
  return (
    <section className="rk-scene-stage" aria-label="Scene preview">
      <div className="rk-scene-host" data-inset={settings.text != null} ref={host} />
      <header>
        <span role="status" title={failed || undefined}>{failed ? '3D unavailable. You can still export the code.'
          : ready ? `${engine} · ${width} × ${height}` : 'Opening the 3D view…'}</span>
        {ready && <button type="button" className="rk-dna-button" onClick={() => live.player.pause(!paused)}>
          {paused ? <Play /> : <Pause />} {paused ? 'Play' : 'Pause'}
        </button>}
      </header>
      {ready && <small aria-live="polite">{hint}</small>}
    </section>
  );
}
