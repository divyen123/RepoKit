// The code for what the tuner shows: curves, gradients and shaders.

const short = (value, digits = 3) => String(Number(Number(value).toFixed(digits)));

export const CURVES = [['Soft end', [0.16, 1, 0.3, 1]], ['Even', [0.65, 0, 0.35, 1]], ['Quick start', [0.4, 0, 1, 1]], ['Overshoot', [0.34, 1.56, 0.64, 1]], ['Pull back', [0.36, 0, 0.66, -0.56]]];

export function curveCode({ points, duration }) {
  const curve = `cubic-bezier(${points.map((point) => short(point)).join(', ')})`, seconds = short(duration / 1000);
  return [
    ['CSS', `.moving {\n  transition: transform ${duration}ms ${curve};\n}`],
    ['Tailwind', `<div className="transition-transform duration-${duration} ease-[${curve.replace(/ /g, '')}]" />\n\n/* or once for the whole project, in your CSS */\n@theme {\n  --ease-mine: ${curve};\n}`],
    ['React', `import { motion } from 'motion/react';\n\n<motion.div\n  animate={{ x: 200 }}\n  transition={{ duration: ${seconds}, ease: [${points.map((point) => short(point)).join(', ')}] }}\n/>`],
  ];
}

/** Where a curve is at a time from 0 to 1, for previews and for Three.js. */
export function curveAt([x1, y1, x2, y2], time) {
  const at = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let low = 0, high = 1;
  for (let i = 0; i < 24; i += 1) { const middle = (low + high) / 2; if (at(x1, x2, middle) < time) low = middle; else high = middle; }
  return at(y1, y2, (low + high) / 2);
}

export const GRADIENTS = ['linear', 'radial', 'conic'], SPACES = [['oklch', 'Vivid'], ['oklab', 'Even'], ['srgb', 'Plain']];

export function gradientCss({ kind, angle, space, stops }) {
  const list = stops.toSorted((a, b) => a.at - b.at).map(({ color, at }) => `${color} ${short(at, 0)}%`).join(', '), mix = space === 'srgb' ? '' : `in ${space}`;
  const how = kind === 'linear' ? [`${angle}deg`, mix] : kind === 'conic' ? [`from ${angle}deg`, mix] : ['circle at center', mix];
  return `${kind}-gradient(${how.filter(Boolean).join(' ')}, ${list})`;
}
export function gradientCode(gradient) {
  const { kind, angle, space, stops } = gradient, css = gradientCss(gradient), list = stops.toSorted((a, b) => a.at - b.at), mix = `/${space}`;
  const base = kind === 'linear' ? `bg-linear-${angle}${mix}` : kind === 'conic' ? `bg-conic-${angle}${mix}` : `bg-radial-[circle_at_center${space === 'srgb' ? '' : `_in_${space}`}]`, names = ['from', 'via', 'to'];
  // Tailwind has names for up to three colours. More of them need the whole value.
  const classes = list.length <= 3 ? [base, ...list.flatMap(({ color, at }, i) => { const name = list.length === 2 ? ['from', 'to'][i] : names[i]; return [`${name}-[${color}]`, `${name}-${short(at, 0)}%`]; })].join(' ') : `bg-[${css.replace(/, /g, ',').replace(/ /g, '_')}]`;
  return [['CSS', `.panel {\n  background: ${css};\n}`], ['Tailwind', `<div className="${classes}" />`], ['React', `<div style={{ background: '${css}' }} />`]];
}

export const SHADERS = [
  { id: 'flow', label: 'Flowing colours', on: 'plane', values: { low: '#123a4a', high: '#f2b56b', size: 2.2, speed: 0.25, strength: 1.1 } },
  { id: 'rim', label: 'Light at the edge', on: 'ball', values: { low: '#10202b', high: '#7fd4ea', size: 2.4, speed: 0.6, strength: 1.4 } },
  { id: 'ripples', label: 'Ripples', on: 'plane', values: { low: '#0f3b46', high: '#bfe6df', size: 14, speed: 1.2, strength: 0.8 } },
];
export const SHADER_VALUES = [['size', 'Size', 0.5, 24, 0.1], ['speed', 'Speed', 0, 3, 0.05], ['strength', 'Strength', 0, 3, 0.05]];

/** `source` is the file of the shader itself, the same one that draws the preview. */
export function shaderCode({ id, on, values }, source) {
  const given = `{ low: '${values.low}', high: '${values.high}', size: ${short(values.size)}, speed: ${short(values.speed)}, strength: ${short(values.strength)} }`, shader = `${source.trim()}\n`, plain = shader.replace(/^export /gm, '');
  const shape = on === 'ball' ? 'new THREE.IcosahedronGeometry(1, 12)' : 'new THREE.PlaneGeometry(2, 2)', camera = on === 'ball' ? 'new THREE.PerspectiveCamera(40, 1, 0.1, 10)' : 'new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10)', away = on === 'ball' ? '3.4' : '1';
  const [imports, ...rest] = plain.split('\n\n');
  return [
    ['TSL', `${shader}\n// Use it on any material:\n// material.colorNode = ${id}(${given});`],
    ['Three.js', `import * as THREE from 'three/webgpu';\n${imports}\n\n${rest.join('\n\n')}\nconst material = new THREE.MeshBasicNodeMaterial();\nmaterial.colorNode = ${id}(${given});\nscene.add(new THREE.Mesh(${shape}, material));`],
    ['React', `import { useEffect, useRef } from 'react';\nimport * as THREE from 'three/webgpu';\n${imports}\n\n${rest.join('\n\n')}\nexport function Shader({ className }) {\n  const canvas = useRef(null);\n  useEffect(() => {\n    const renderer = new THREE.WebGPURenderer({ canvas: canvas.current, antialias: true });\n    const scene = new THREE.Scene(), camera = ${camera};\n    const shape = ${shape}, material = new THREE.MeshBasicNodeMaterial();\n    camera.position.z = ${away};\n    material.colorNode = ${id}(${given});\n    scene.add(new THREE.Mesh(shape, material));\n    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {\n      renderer.setSize(width, height, false);${on === 'ball' ? '\n      camera.aspect = width / height;\n      camera.updateProjectionMatrix();' : ''}\n    });\n    observer.observe(canvas.current);\n    renderer.setAnimationLoop(() => renderer.render(scene, camera));\n    return () => { observer.disconnect(); renderer.setAnimationLoop(null); shape.dispose(); material.dispose(); renderer.dispose(); };\n  }, []);\n  return <canvas ref={canvas} className={className} />;\n}`],
  ];
}
