import { tunerFile } from '../tuner.js';

// The live renderer, frame and selected shader are bundled as source, with no dependency on RepoKit.
export function sceneCode(settings, { shader, player, frame, css }) {
  const config = JSON.stringify(settings, null, 2).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  const standalone = player.replace(/^import .* from '\.\/sceneFrame\.js';\r?\n/m, '');
  const runtime = `// Requires three (npm install three). Mount in an empty container with a width and height.
export const sceneOptions = ${config};

${shader.trim()}

${frame.trim()}

${standalone.trim()}

export function mountScene(host, { onAction, onChange, ...options } = {}) {
  const styles = document.createElement('style');
  styles.textContent = ${JSON.stringify(css.trim())};
  host.append(styles);
  const player = createPlayer(host, { onAction, onChange });
  let current = sceneOptions;
  function update(patch) {
    current = { ...current, ...patch, id: sceneOptions.id };
    player.set(buildScene, current);
  }
  update(options);
  return {
    update,
    pause: player.pause,
    dispose() { player.dispose(); styles.remove(); },
  };
}`;
  const height = settings.text != null ? 'auto' : 'min(70vh, 560px)';
  const react = `import { useEffect, useRef } from 'react';

${runtime}

export function InteractiveScene({ className, style, settings, onAction, onChange }) {
  const host = useRef(null), view = useRef(null), events = useRef({});
  useEffect(() => { events.current = { onAction, onChange }; }, [onAction, onChange]);
  useEffect(() => {
    view.current = mountScene(host.current, {
      onAction: (event) => events.current.onAction?.(event),
      onChange: (status) => events.current.onChange?.(status),
    });
    return () => view.current.dispose();
  }, []);
  useEffect(() => view.current.update({ ...sceneOptions, ...settings }), [settings]);
  return <div ref={host} className={className} style={{ width: '100%', height: '${height}', ...style }} />;
}`;
  return [
    ['Three.js', runtime + '\n\n// const view = mountScene(document.querySelector("#scene"));\n// view.dispose(); // when the component is removed'],
    ['React', react],
  ];
}

export function sceneFiles(settings, formats) {
  const name = 'scene-' + settings.id;
  const module = tunerFile(name, 'Three.js'), react = tunerFile(name, 'React');
  const index = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Interactive scene</title>
<style>
  body { background: #0b0c14; color: #eee; margin: 0; font: 16px system-ui; }
  main { height: 100dvh; display: grid; place-items: center; }
  #scene { width: 100%; height: 100%; display: grid; place-items: center; grid-template: minmax(0,1fr) / minmax(0,1fr); }
  output { position: fixed; bottom: 1rem; }
</style>
<main><div id="scene"></div><output></output></main>
<script type="module">
  import { mountScene } from './${module}';
  const message = document.querySelector('output');
  let clicks = 0;
  const view = mountScene(document.querySelector('#scene'), {
    onAction() { message.textContent = 'Clicked ' + ++clicks; },
    onChange(status) { if (status.failed) message.textContent = 'This scene requires WebGPU or WebGL 2.'; },
  });
  if (import.meta.hot) import.meta.hot.dispose(() => view.dispose());
</script>
</html>`;
  const readme = `# ${settings.label}

Run npm install and npm run dev in this folder, then open the local address printed by Vite.
The example uses Three.js with WebGPU or WebGL 2. There are no remote models or textures.

For an existing app, install three and copy ${module}. Give the empty container a width and height.
Use mountScene(host) to start, view.update({ speed: 0.5 }) to change settings, view.pause(true) to freeze time, and view.dispose() on removal.

In a React app, copy ${react} and import { InteractiveScene }. It includes its own renderer.
Pass a settings object to override sceneOptions, for example <InteractiveScene settings={{ light: 1.2 }} />.
Use onAction for button clicks and onChange for renderer status.

Arrow keys move the view when pointer control is enabled. Home recentres it.
Playback pauses for reduced motion and when the scene is off screen.
`;
  return {
    'index.html': index, [module]: formats[0][1], [react]: formats[1][1], 'README.md': readme,
    'package.json': JSON.stringify({
      name, private: true, type: 'module', scripts: { dev: 'vite', build: 'vite build' },
      dependencies: { three: '0.188.0' }, devDependencies: { vite: '^8.4.5' },
    }, null, 2),
  };
}
