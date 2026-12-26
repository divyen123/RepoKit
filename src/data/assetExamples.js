import { writeGlb } from '../core/assets/glb.js';

// Three files for the Asset Workbench with the usual waste in them: a photo-like PNG, a drawing with everything its
// editor left behind, and a small 3D lighthouse with a wall picture that is far too big. They are made on the spot.

const canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width, height }), blobOf = (canvas) => new Promise((done) => { canvas.toBlob(done, 'image/png'); });
/** Random, but the same every time. */
function dice(seed) { let state = seed; return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; }; }
function addGrain(ink, width, height, strength, next) { const pixels = ink.getImageData(0, 0, width, height); for (let i = 0; i < pixels.data.length; i += 4) { const grain = (next() - 0.5) * strength; for (let c = 0; c < 3; c += 1) pixels.data[i + c] += grain; } ink.putImageData(pixels, 0, 0); }

async function photo() {
  const width = 1600, height = 1000, canvas = canvasOf(width, height), ink = canvas.getContext('2d'), next = dice(7), sky = ink.createLinearGradient(0, 0, 0, 620), sea = ink.createLinearGradient(0, 600, 0, height);
  [['#2c5f86', 0], ['#8db9c9', 0.6], ['#f3cf9a', 1]].forEach(([color, at]) => sky.addColorStop(at, color)); [['#3f7f92', 0], ['#0f3346', 1]].forEach(([color, at]) => sea.addColorStop(at, color));
  ink.fillStyle = sky; ink.fillRect(0, 0, width, 620); ink.fillStyle = sea; ink.fillRect(0, 600, width, 400);
  for (let i = 0; i < 900; i += 1) { const y = 605 + next() ** 1.6 * 395, long = 12 + (y - 600) * 0.22 * next(); ink.strokeStyle = `rgb(${next() > 0.5 ? '235 240 240' : '12 40 55'} / ${0.12 + next() * 0.28})`; ink.lineWidth = 1 + (y - 600) / 190; ink.beginPath(); const x = next() * width; ink.moveTo(x, y); ink.lineTo(x + long, y + next() * 2); ink.stroke(); }
  ink.fillStyle = '#27343b'; ink.beginPath(); ink.moveTo(900, 660); for (let x = 900; x <= width; x += 20) ink.lineTo(x, 560 - Math.sin((x - 900) / 160) * 40 - next() * 14); ink.lineTo(width, 690); ink.fill();
  ink.fillStyle = '#f5f0e6'; ink.beginPath(); ink.moveTo(1130, 560); ink.lineTo(1150, 220); ink.lineTo(1210, 220); ink.lineTo(1230, 560); ink.fill(); ink.fillStyle = '#b3362f'; for (const y of [270, 370, 470]) ink.fillRect(1142 - (y - 270) * 0.05, y, 76 + (y - 270) * 0.1, 46);
  ink.fillStyle = '#20303a'; ink.fillRect(1146, 180, 68, 40); ink.fillStyle = '#ffe9a8'; ink.fillRect(1158, 188, 44, 26); ink.fillStyle = '#20303a'; ink.beginPath(); ink.moveTo(1140, 182); ink.lineTo(1180, 146); ink.lineTo(1220, 182); ink.fill();
  addGrain(ink, width, height, 16, next);
  ink.fillStyle = '#fff'; ink.font = '600 58px Georgia, serif'; ink.fillText('Harbor House', 90, 150); ink.font = '22px Georgia, serif'; ink.fillText('Nine rooms at the end of the pier. Open from April to October.', 92, 192);
  return new File([await blobOf(canvas)], 'harbor.png', { type: 'image/png' });
}

const drawing = () => new File([`<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with an editor (http://www.example.com/) -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/" width="240" height="240" viewBox="0 0 240 240" version="1.1" id="svg8" inkscape:version="1.3" sodipodi:docname="lighthouse.svg">
  <sodipodi:namedview id="base" pagecolor="#ffffff" bordercolor="#666666" inkscape:zoom="2.8284271" inkscape:cx="112.4392" inkscape:cy="98.112044"><inkscape:grid type="xygrid" id="grid10"/></sodipodi:namedview>
  <metadata id="metadata5"><rdf:RDF><cc:Work rdf:about=""><dc:format>image/svg+xml</dc:format></cc:Work></rdf:RDF></metadata>
  <g inkscape:label="Layer 1" inkscape:groupmode="layer" id="layer1">
    <path style="fill:#ffdd66;fill-opacity:1" d="M 142.00000 62.000000 L 226.00000 34.000000 L 226.00000 98.000000 L 142.00000 74.000000 Z" id="beam"/>
    <path style="fill:#ffffff;stroke:#113344;stroke-width:4.0000000" d="M 96.000000,210.00000 L 104.000000,82.000000 L 136.000000,82.000000 L 144.000000,210.00000 Z" id="tower"/>
    <path fill="#cc3333" d="M 101.875000,116.000000 L 138.125000,116.000000 L 139.375000,136.000000 L 100.625000,136.000000 Z M 99.375000,156.000000 L 140.625000,156.000000 L 141.875000,176.000000 L 98.125000,176.000000 Z" id="stripes"/>
    <path fill="#113344" d="M 100.00000,82.000000 L 100.00000,56.000000 L 140.00000,56.000000 L 140.00000,82.000000 Z M 92.000000,56.000000 C 100.000000,42.000000 110.000000,34.000000 120.000000,30.000000 C 130.000000,34.000000 140.000000,42.000000 148.000000,56.000000 Z" id="lamp"/>
    <path fill="none" stroke="#2288aa" stroke-width="5.0000000" stroke-linecap="round" d="M 24.000000,214.00000 C 36.000000,204.00000 48.000000,204.00000 60.000000,214.00000 C 72.000000,224.00000 84.000000,224.00000 96.000000,214.00000 C 108.00000,204.00000 120.00000,204.00000 132.00000,214.00000 C 144.00000,224.00000 156.00000,224.00000 168.00000,214.00000 C 180.00000,204.00000 192.00000,204.00000 204.00000,214.00000" id="waves"/>
  </g>
  <g id="layer2"></g>
</svg>
`], 'lighthouse.svg', { type: 'image/svg+xml' });

/** A body that is turned around its middle: `profile` is a list of [radius, height]. */
function turned(profile, sides) {
  const positions = [], normals = [], uvs = [], indices = [];
  profile.forEach(([radius, height], row) => { const [below, above] = [profile[Math.max(0, row - 1)], profile[Math.min(profile.length - 1, row + 1)]], slope = Math.hypot(above[1] - below[1], above[0] - below[0]) || 1; for (let side = 0; side <= sides; side += 1) { const turn = side / sides * Math.PI * 2; positions.push(Math.cos(turn) * radius, height, -Math.sin(turn) * radius); normals.push(Math.cos(turn) * (above[1] - below[1]) / slope, (below[0] - above[0]) / slope, -Math.sin(turn) * (above[1] - below[1]) / slope); uvs.push(side / sides * 2, 1 - row / (profile.length - 1)); } });
  for (let row = 0; row < profile.length - 1; row += 1) for (let side = 0; side < sides; side += 1) { const at = row * (sides + 1) + side, up = at + sides + 1; indices.push(at, at + 1, up, up, at + 1, up + 1); }
  return { positions, normals, uvs, indices };
}

async function lighthouse() {
  const size = 2048, canvas = canvasOf(size, size), ink = canvas.getContext('2d'), next = dice(3);
  ink.fillStyle = '#e9e1d2'; ink.fillRect(0, 0, size, size);
  for (let row = 0; row < 32; row += 1) for (let column = -1; column < 16; column += 1) { const isRed = Math.floor(row / 6) % 2, light = 84 + next() * 9; ink.fillStyle = isRed ? `hsl(6 55% ${light - 44}%)` : `hsl(40 30% ${light}%)`; ink.fillRect(column * 128 + (row % 2) * 64 + 3, row * 64 + 3, 122, 58); }
  addGrain(ink, size, size, 26, next);
  const wall = new Uint8Array(await (await blobOf(canvas)).arrayBuffer()), shapes = { tower: turned(Array.from({ length: 40 }, (_, i) => [0.62 - i / 39 * 0.24, i / 39 * 3]), 96), roof: turned([[0.5, 3.45], [0.3, 3.7], [0.02, 3.95]], 48), lamp: turned([[0.27, 3], [0.27, 3.45]], 48), rock: turned([[1.25, -0.35], [1.1, -0.1], [0.8, 0.03], [0.01, 0.06]], 40), window: turned([[0.075, -0.03], [0.075, 0.03], [0.001, 0.031]], 24) };
  const pieces = [], views = [], accessors = [], put = (data, type, count, more = {}) => { const bytes = new Uint8Array(data.buffer); accessors.push({ bufferView: views.length, componentType: type, count, ...more }); views.push(bytes); return accessors.length - 1; };
  const meshes = Object.entries(shapes).map(([name, { positions, normals, uvs, indices }], i) => { const axis = (j, pick) => positions.reduce((best, value, at) => (at % 3 === j ? pick(best, value) : best), pick === Math.min ? Infinity : -Infinity), count = positions.length / 3; return { name, primitives: [{ attributes: { POSITION: put(new Float32Array(positions), 5126, count, { type: 'VEC3', min: [0, 1, 2].map((j) => axis(j, Math.min)), max: [0, 1, 2].map((j) => axis(j, Math.max)) }), NORMAL: put(new Float32Array(normals), 5126, count, { type: 'VEC3' }), TEXCOORD_0: put(new Float32Array(uvs), 5126, count, { type: 'VEC2' }) }, indices: put(new Uint16Array(indices), 5123, indices.length, { type: 'SCALAR' }), material: i }] }; });
  views.push(wall);
  let at = 0;
  const bufferViews = views.map((bytes) => { const view = { buffer: 0, byteOffset: at, byteLength: bytes.length }; pieces.push([at, bytes]); at += (bytes.length + 3) & ~3; return view; }), bin = new Uint8Array(at);
  pieces.forEach(([offset, bytes]) => bin.set(bytes, offset));
  const plain = (name, color, rough = 0.7, more = {}) => ({ name, pbrMetallicRoughness: { baseColorFactor: [...color, 1], metallicFactor: 0, roughnessFactor: rough }, ...more });
  // Every window is a part of its own, which costs a draw call each.
  const windows = Array.from({ length: 24 }, (_, i) => { const turn = i * 2.4, height = 0.35 + i * 0.105, out = 0.62 - height / 3 * 0.24; return { name: `window ${i + 1}`, mesh: 4, translation: [Math.cos(turn) * out, height, -Math.sin(turn) * out], rotation: (() => { const half = Math.PI / 4, spin = turn / 2; return [-Math.sin(spin) * Math.sin(half), Math.sin(spin) * Math.cos(half), -Math.cos(spin) * Math.sin(half), Math.cos(spin) * Math.cos(half)]; })() }; });
  const json = { asset: { version: '2.0', generator: 'RepoKit example' }, scene: 0, scenes: [{ nodes: [...Array(4).keys(), ...windows.map((_, i) => i + 4)] }], nodes: [...['tower', 'roof', 'lamp', 'rock'].map((name, mesh) => ({ name, mesh })), ...windows], meshes, accessors, bufferViews, buffers: [{ byteLength: bin.length }], images: [{ name: 'wall', bufferView: views.length - 1, mimeType: 'image/png' }], samplers: [{ wrapS: 10497, wrapT: 10497 }], textures: [{ source: 0, sampler: 0 }], materials: [{ name: 'wall', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.8 } }, plain('roof', [0.05, 0.11, 0.15], 0.4), plain('light', [1, 0.8, 0.35], 0.3, { emissiveFactor: [0.9, 0.62, 0.2] }), plain('rock', [0.1, 0.13, 0.14], 0.95), plain('window', [0.03, 0.07, 0.1], 0.15, { doubleSided: true })] };
  return new File([writeGlb({ json, bin })], 'lighthouse.glb', { type: 'model/gltf-binary' });
}

export const assetExamples = async () => [await photo(), drawing(), await lighthouse()];
