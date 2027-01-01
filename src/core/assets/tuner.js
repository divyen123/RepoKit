// The code for what the tuner shows: curves, gradients and shaders.

const short = (value, digits = 3) => String(Number(Number(value).toFixed(digits)));

export const CURVES = [
  ['Soft end', [0.16, 1, 0.3, 1]], ['Even', [0.65, 0, 0.35, 1]], ['Quick start', [0.4, 0, 1, 1]],
  ['Overshoot', [0.34, 1.56, 0.64, 1]], ['Pull back', [0.36, 0, 0.66, -0.56]], ['Linear', [0, 0, 1, 1]],
  ['Ease', [0.25, 0.1, 0.25, 1]], ['Ease in', [0.42, 0, 1, 1]], ['Ease out', [0, 0, 0.58, 1]],
  ['Ease in-out', [0.42, 0, 0.58, 1]], ['Snap', [0.85, 0, 0.15, 1]], ['Spring', [0.68, -0.55, 0.27, 1.55]],
];

export function tunerFile(id, format) {
  if (format === 'CSS') return `${id}.css`;
  if (format === 'HTML') return `${id}.html`;
  const extension = { Tailwind: 'jsx', React: 'jsx', TSL: 'js', 'Three.js': 'js' }[format];
  return `${id}-${format === 'Three.js' ? 'three' : format.toLowerCase()}.${extension}`;
}

export function curveCode({ points, duration }) {
  const curve = `cubic-bezier(${points.map((point) => short(point)).join(', ')})`, seconds = short(duration / 1000);
  return [
    ['CSS', `.moving {\n  transition: transform ${duration}ms ${curve};\n}`],
    ['Tailwind', `export function Moving({ children, style }) {
  return <div className="transition-transform duration-${duration} ease-[${curve.replace(/ /g, '')}]" style={style}>{children}</div>;
}

/* Or add this to your CSS
@theme {
  --ease-mine: ${curve};
}
*/`],
    ['React', `import { motion } from 'motion/react';

export function Moving({ children, x = 200 }) {
  return (
    <motion.div
      animate={{ x }}
      transition={{ duration: ${seconds}, ease: [${points.map((point) => short(point)).join(', ')}] }}
    >{children}</motion.div>
  );
}`],
  ];
}

/** Where a curve is at a time from 0 to 1, for previews and for Three.js. */
export function curveAt([x1, y1, x2, y2], time) {
  const at = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let low = 0, high = 1;
  for (let i = 0; i < 24; i += 1) { const middle = (low + high) / 2; if (at(x1, x2, middle) < time) low = middle; else high = middle; }
  return at(y1, y2, (low + high) / 2);
}

export const GRADIENT_KINDS = {
  linear: { label: 'Line', shape: 'linear' },
  radial: { label: 'Circle', shape: 'radial' },
  conic: { label: 'Cone', shape: 'conic' },
  ellipse: { label: 'Ellipse', shape: 'radial' },
  mirror: { label: 'Mirror', shape: 'linear' },
  stripes: { label: 'Stripes', shape: 'linear', repeat: true },
  rings: { label: 'Rings', shape: 'radial', repeat: true },
  rays: { label: 'Rays', shape: 'conic', repeat: true },
};
export const GRADIENTS = Object.keys(GRADIENT_KINDS);
export const SPACES = [['oklch', 'Vivid'], ['oklab', 'Even'], ['srgb', 'Plain']];
export const PALETTES = [
  ['Coast', ['#123a4a', '#3f8fa5', '#f2c48b'], [0, 55, 100]],
  ['Sunset', ['#38155b', '#bd396c', '#ff864c', '#ffda86']],
  ['Iris', ['#1b1a55', '#5e53db', '#e2aeff']],
  ['Lagoon', ['#052b40', '#17bcad', '#c6ffda']],
  ['Peach', ['#f9557d', '#ffad93', '#fff2cf']],
  ['Ink', ['#121826', '#47556b', '#dfe7f2']],
];

export function paletteStops(colors, positions) {
  return colors.map((color, i) => ({ id: i, color, at: positions?.[i] ?? Math.round(100 * i / (colors.length - 1)) }));
}

export const DEFAULT_GRADIENT = {
  kind: 'linear', angle: 135, space: 'oklch', x: 50, y: 50, repeats: 6,
  stops: paletteStops(PALETTES[0][1], PALETTES[0][2]),
};

export function gradientCss({ kind, angle, space, stops, x = 50, y = 50, repeats = 6 }) {
  const { shape, repeat } = GRADIENT_KINDS[kind];
  const center = x === 50 && y === 50 ? 'center' : `${x}% ${y}%`;
  const direction = shape === 'linear' ? `${angle}deg` : shape === 'conic'
    ? `from ${angle}deg${center === 'center' ? '' : ' at ' + center}`
    : `${kind === 'ellipse' ? 'ellipse' : 'circle'} at ${center}`;
  const mix = space === 'srgb' ? '' : ` in ${space}`;
  const ordered = stops.toSorted((a, b) => a.at - b.at);
  // Keep each repeat the same width even when its first or last colour moves.
  if (repeat) {
    if (ordered[0].at > 0) ordered.unshift({ ...ordered[0], at: 0 });
    if (ordered.at(-1).at < 100) ordered.push({ ...ordered.at(-1), at: 100 });
  }
  const position = (color, at) => `${color} ${short(at)}%`;
  const scale = repeat ? repeats : kind === 'mirror' ? 2 : 1;
  const list = ordered.map(({ color, at }) => position(color, at / scale));
  if (kind === 'mirror') {
    if (ordered.at(-1).at === 100) ordered.pop();
    for (const { color, at } of ordered.reverse()) list.push(position(color, 100 - at / 2));
  }
  return `${repeat ? 'repeating-' : ''}${shape}-gradient(${direction}${mix}, ${list.join(', ')})`;
}
export function gradientCode(gradient) {
  const { kind, angle, space, stops } = gradient, css = gradientCss(gradient), list = stops.toSorted((a, b) => a.at - b.at), mix = `/${space}`;
  const base = kind === 'linear' ? `bg-linear-${angle}${mix}` : kind === 'conic' ? `bg-conic-${angle}${mix}` : `bg-radial-[circle_at_center${space === 'srgb' ? '' : `_in_${space}`}]`, names = ['from', 'via', 'to'];
  // Tailwind has names for up to three colours. More of them need the whole value.
  const centered = (gradient.x ?? 50) === 50 && (gradient.y ?? 50) === 50;
  const simple = ['linear', 'radial', 'conic'].includes(kind) && list.length <= 3 && (kind === 'linear' || centered);
  const classes = simple ? [base, ...list.flatMap(({ color, at }, i) => { const name = list.length === 2 ? ['from', 'to'][i] : names[i]; return [`${name}-[${color}]`, `${name}-${short(at, 0)}%`]; })].join(' ') : `bg-[image:${css.replace(/, /g, ',').replace(/ /g, '_')}]`;
  return [
    ['CSS', `.panel {\n  background: ${css};\n}`],
    ['Tailwind', `export function Panel({ children }) {\n  return <div className="${classes}">{children}</div>;\n}`],
    ['React', `export function Panel({ children }) {\n  return <div style={{ background: '${css}' }}>{children}</div>;\n}`],
  ];
}

export const SHADERS = [
  { id: 'flow', label: 'Flowing colours', on: 'plane', values: { low: '#123a4a', high: '#f2b56b', size: 2.2, speed: 0.25, strength: 1.1 } },
  { id: 'rim', label: 'Light at the edge', on: 'ball', values: { low: '#10202b', high: '#7fd4ea', size: 2.4, speed: 0.6, strength: 1.4 } },
  { id: 'ripples', label: 'Ripples', on: 'plane', values: { low: '#0f3b46', high: '#bfe6df', size: 14, speed: 1.2, strength: 0.8 } },
  { id: 'aurora', label: 'Aurora', on: 'plane', values: { low: '#100f35', high: '#47f6c3', size: 3.6, speed: 0.5, strength: 1.2 } },
  { id: 'marble', label: 'Marble', on: 'ball', values: { low: '#362657', high: '#f7dfda', size: 5, speed: 0.25, strength: 1.5 } },
  { id: 'halftone', label: 'Halftone', on: 'plane', values: { low: '#221b42', high: '#ff8e78', size: 12, speed: 0.6, strength: 1 } },
  { id: 'contours', label: 'Contours', on: 'plane', values: { low: '#072c37', high: '#8cdadc', size: 3, speed: 0.15, strength: 1 } },
  { id: 'bands', label: 'Silk bands', on: 'ball', values: { low: '#130d35', high: '#be9aff', size: 7, speed: 0.8, strength: 1 } },
  { id: 'flare', label: 'Starburst', on: 'plane', values: { low: '#6c1038', high: '#ffcc66', size: 12, speed: 0.3, strength: 1.3 } },
];
export const SHADER_VALUES = [['size', 'Size', 0.5, 24, 0.1], ['speed', 'Speed', 0, 3, 0.05], ['strength', 'Strength', 0, 3, 0.05]];

/** `source` is the file of the shader itself, the same one that draws the preview. */
export function shaderCode({ id, on, values }, source) {
  const given = `{ low: '${values.low}', high: '${values.high}', size: ${short(values.size)}, speed: ${short(values.speed)}, strength: ${short(values.strength)} }`, shader = `${source.trim()}\n`, plain = shader.replace(/^export /gm, '');
  const shape = on === 'ball' ? 'new THREE.IcosahedronGeometry(1, 12)' : 'new THREE.PlaneGeometry(2, 2)', camera = on === 'ball' ? 'new THREE.PerspectiveCamera(40, 1, 0.1, 10)' : 'new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10)', away = on === 'ball' ? '3.4' : '1';
  const [imports, ...rest] = plain.split('\n\n');
  const makeMesh = `import * as THREE from 'three/webgpu';
${imports}

${rest.join('\n\n')}
export function createShaderMesh() {
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = ${id}(${given});
  return new THREE.Mesh(${shape}, material);
}`;
  return [
    ['TSL', `${shader}
// Assign tunedColor to material.colorNode.
export const tunedColor = ${id}(${given});`],
    ['Three.js', `${makeMesh}\n\n// scene.add(createShaderMesh());`],
    ['React', `import { useEffect, useRef } from 'react';
${makeMesh}

export function Shader({ className }) {
  const canvas = useRef(null);
  useEffect(() => {
    const renderer = new THREE.WebGPURenderer({ canvas: canvas.current, antialias: true, alpha: true });
    const scene = new THREE.Scene(), camera = ${camera};
    const mesh = createShaderMesh();
    scene.add(mesh);
    camera.position.z = ${away};
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {
      if (!width || !height) return;
      renderer.setSize(width, height, false);${on === 'ball' ? '\n      camera.aspect = width / height;\n      camera.updateProjectionMatrix();' : ''}
    });
    observer.observe(canvas.current);
    renderer.setAnimationLoop(() => renderer.render(scene, camera));
    return () => {
      observer.disconnect();
      renderer.setAnimationLoop(null);
      mesh.geometry.dispose();
      mesh.material.dispose();
      renderer.dispose();
    };
  }, []);
  return <canvas ref={canvas} className={className} />;
}`],
  ];
}
