import { useCallback, useEffect, useRef, useState } from 'react';
import { textureMemory } from '../core/assets/budget.js';
import { countModel, packGltf, picturesOf, readGlb, replacePictures, writeGlb } from '../core/assets/glb.js';
import { sortFiles } from '../core/assets/kinds.js';
import { digitsFor, shrinkSvg, sizeOf } from '../core/assets/svg.js';

const FIRST = { picture: { type: 'image/webp', quality: 'auto', longest: 4096 }, model: { type: 'image/webp', quality: 'auto', longest: 2048 }, svg: { digits: 'auto' } };
const SEEN = 512, DRAWN_SAME = 0.99; // how big drawings are when they are compared, and how alike they must be
let nextId = 1;

/** One worker for all jobs, one job after the other: a big picture needs all the memory it can get. */
function openWorker() {
  const worker = new Worker(new URL('../modules/asset-workbench/shrink.worker.js', import.meta.url), { type: 'module' }), waiting = new Map();
  let next = 1, line = Promise.resolve();
  worker.onmessage = ({ data: { id, result, error } }) => { const { done, fail } = waiting.get(id); waiting.delete(id); if (error) fail(new Error(error)); else done(result); };
  worker.onerror = () => { for (const { fail } of waiting.values()) fail(new Error('This picture is too big for the browser.')); waiting.clear(); };
  return { run: (order) => { const job = line.then(() => new Promise((done, fail) => { const id = next++; waiting.set(id, { done, fail }); worker.postMessage({ id, ...order }); })); line = job.catch(() => {}); return job; }, close: () => worker.terminate() };
}
const urlOf = (data, type) => URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));

async function pixelsOfSvg(text) {
  const { width, height } = sizeOf(text), scale = SEEN / Math.max(width, height), image = new Image(), url = urlOf(text, 'image/svg+xml'), wide = Math.max(1, Math.round(width * scale)), tall = Math.max(1, Math.round(height * scale));
  try { image.src = url; await image.decode(); const ink = Object.assign(document.createElement('canvas'), { width: wide, height: tall }).getContext('2d'); ink.drawImage(image, 0, 0, wide, tall); return { data: ink.getImageData(0, 0, wide, tall).data, width: wide, height: tall }; } catch { throw new Error('The browser can’t draw this file.'); } finally { URL.revokeObjectURL(url); }
}

/** Reads one file: everything the screen needs to show it as it is. */
async function open({ kind, file, path }, others, used) {
  if (kind === 'picture') { const bitmap = await createImageBitmap(file), size = { width: bitmap.width, height: bitmap.height }; bitmap.close(); return { url: urlOf(file), size: file.size, ...size }; }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === 'svg') { const text = new TextDecoder().decode(bytes), size = sizeOf(text); return { text, url: urlOf(text, 'image/svg+xml'), size: file.size, ...size }; }
  let model, whole = bytes;
  if (/\.gltf$/i.test(file.name)) {
    const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '', parts = [...others];
    ({ model } = await packGltf(JSON.parse(new TextDecoder().decode(bytes)), async (uri) => { const wanted = uri.replace(/^\.\//, ''), [name, found] = parts.find(([at]) => at === folder + wanted) || parts.find(([at]) => at.split('/').pop() === wanted.split('/').pop()) || []; if (!found) return null; used.add(name); return new Uint8Array(await found.arrayBuffer()); }));
    whole = writeGlb(model);
  } else model = readGlb(bytes);
  return { model, bytes: whole, size: whole.length, counts: countModel(model), pictures: await measure(picturesOf(model)) };
}
/** The size of each picture in a model. Packed ones (KTX2) say it in their head. */
const measure = (pictures) => Promise.all(pictures.map(async (picture) => {
  if (picture.type === 'image/ktx2') { const view = new DataView(picture.bytes.buffer, picture.bytes.byteOffset); return { ...picture, width: view.getUint32(20, true), height: view.getUint32(24, true) }; }
  try { const bitmap = await createImageBitmap(new Blob([picture.bytes], { type: picture.type })), size = { width: bitmap.width, height: bitmap.height }; bitmap.close(); return { ...picture, ...size }; } catch { return { ...picture, width: 0, height: 0 }; }
}));
export const memoryOf = (pictures) => pictures.reduce((sum, picture) => sum + textureMemory(picture), 0);

const JOBS = {
  picture: async ({ file }, { type, quality, longest }, run) => { const result = await run({ file, type, quality, longest }); return { ...result, size: result.blob.size, url: urlOf(result.blob) }; },
  async svg({ text, width, height }, { digits: wanted }, run) {
    const before = await pixelsOfSvg(text), isAuto = wanted === 'auto';
    // The size of a drawing only says how many digits should do. Whether they do shows when it is drawn.
    for (let digits = isAuto ? digitsFor(Math.max(width, height)) : wanted; ; digits += 1) {
      const next = shrinkSvg(text, digits), after = await pixelsOfSvg(next), result = await run({ job: 'compare', before: before.data, after: after.data, width: before.width, height: before.height });
      if (isAuto && digits < 5 && result.damage.worst.score < DRAWN_SAME) continue;
      const blob = new Blob([next], { type: 'image/svg+xml' });
      return { ...result, digits, text: next, blob, size: blob.size, url: urlOf(blob) };
    }
  },
  async model({ model, pictures, bytes }, { type, quality, longest }, run, tell) {
    const replacements = new Map(), results = new Map(), wanted = pictures.filter((picture) => picture.type !== 'image/ktx2' && picture.width);
    for (const [i, picture] of wanted.entries()) {
      tell(`Picture ${i + 1} of ${wanted.length}`);
      // Bumps and roughness are numbers, not colours: damage there shows as dirty light.
      const isData = picture.roles.some((role) => /bumps|roughness/.test(role)), result = await run({ file: new Blob([picture.bytes], { type: picture.type }), type, quality, longest, least: isData ? 80 : 1 });
      if (result.blob.size >= picture.bytes.length && result.width === picture.width) continue;
      replacements.set(picture.index, { bytes: new Uint8Array(await result.blob.arrayBuffer()), type }); results.set(picture.index, { ...result, size: result.blob.size, url: urlOf(result.blob) });
    }
    const next = replacements.size ? replacePictures(model, replacements) : model, out = replacements.size ? writeGlb(next) : bytes, worst = [...results.values()].sort((a, b) => a.damage.worst.score - b.damage.worst.score)[0];
    return { model: next, bytes: out, blob: new Blob([out], { type: 'model/gltf-binary' }), size: out.length, damage: worst?.damage || null, quality: Math.min(...[...results.values()].map((picture) => picture.quality ?? 100), 100), results, pictures: pictures.map((picture) => ({ ...picture, ...(results.has(picture.index) ? { width: results.get(picture.index).width, height: results.get(picture.index).height, type } : {}) })) };
  },
};
const forget = (asset) => { for (const url of [asset?.url, asset?.result?.url, ...[...(asset?.result?.results?.values() || [])].map((picture) => picture.url)]) if (url) URL.revokeObjectURL(url); };

/** The files on the workbench. They stay in memory and are gone when RepoKit is closed. */
export function useAssets() {
  const [assets, setAssets] = useState([]), [note, setNote] = useState(''), worker = useRef(null), latest = useRef(assets), turns = useRef(new Map());
  useEffect(() => { latest.current = assets; }, [assets]);
  useEffect(() => () => { worker.current?.close(); latest.current.forEach(forget); }, []);
  const change = useCallback((id, next) => setAssets((old) => old.map((asset) => (asset.id === id ? { ...asset, ...(typeof next === 'function' ? next(asset) : next) } : asset))), []);

  const remove = useCallback((id) => setAssets((old) => { forget(old.find((asset) => asset.id === id)); return old.filter((asset) => asset.id !== id); }), []);

  const shrink = useCallback(async (asset, settings) => {
    // Somebody who drags a slider asks many times. Only the last answer counts.
    const turn = (turns.current.get(asset.id) || 0) + 1, isLast = () => turns.current.get(asset.id) === turn;
    turns.current.set(asset.id, turn);
    change(asset.id, { settings, step: 'working', progress: '', error: '' });
    try {
      worker.current ??= openWorker();
      const result = await JOBS[asset.kind](asset, settings, (order) => (isLast() ? worker.current.run(order) : Promise.reject(new Error('old'))), (progress) => isLast() && change(asset.id, { progress }));
      if (!isLast()) { forget({ result }); return; }
      change(asset.id, (old) => { forget({ result: old.result }); return { result, step: 'ready' }; });
    } catch (error) { if (isLast()) change(asset.id, { step: 'ready', error: error.message }); }
  }, [change]);

  const add = useCallback(async (files) => {
    const { assets: found, others, tooBig } = sortFiles([...files]), list = found.map((asset) => ({ ...asset, id: nextId++, step: 'reading', times: 1, settings: FIRST[asset.kind] }));
    setNote([!found.length && !tooBig.length ? 'Nothing here is a picture, a drawing or a 3D model.' : '', tooBig.length ? `Too big to open: ${tooBig.join(', ')}.` : ''].filter(Boolean).join(' '));
    const used = new Set();
    setAssets((old) => [...old, ...list]);
    // Loose models go first: the pictures they use are part of them, and leave the list.
    for (const asset of list.toSorted((a, b) => Number(/\.gltf$/i.test(b.name)) - Number(/\.gltf$/i.test(a.name)))) try { if (used.has(asset.path)) { remove(asset.id); continue; } const ready = { ...asset, ...await open(asset, others, used) }; change(asset.id, ready); shrink(ready, ready.settings); } catch (error) { change(asset.id, { step: 'broken', error: error.name === 'InvalidStateError' ? 'The browser can’t open this picture.' : error.message }); }
    return list.find(({ path }) => !used.has(path))?.id ?? null;
  }, [change, shrink, remove]);
  return { assets, note, add, remove, change, shrink };
}
