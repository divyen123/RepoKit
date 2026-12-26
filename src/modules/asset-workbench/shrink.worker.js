import { compare, hardestPlaces, LOOKS_SAME, smallestQuality } from '../../core/assets/damage.js';

// Makes pictures smaller next to the page, so that nothing on the screen stops. Every try is opened again and compared
// with the original at the same size.

const NAMES = { 'image/webp': 'WebP', 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/avif': 'AVIF' };
const BIG = 1.2e6, PART = 256, ACROSS = 4, DOWN = 3; // a big picture is searched on twelve of its places
let avif = null;

const inkOf = (width, height) => new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
async function pixelsOf(blob, width, height) { const bitmap = await createImageBitmap(blob), ink = inkOf(width, height); ink.drawImage(bitmap, 0, 0, width, height); bitmap.close(); return ink.getImageData(0, 0, width, height); }

async function write(ink, pixels, type, quality) {
  if (type === 'image/avif') { avif ??= import('@jsquash/avif/encode.js'); return new Blob([await (await avif).default(pixels, { quality, speed: 8 })], { type }); }
  const blob = await ink.canvas.convertToBlob({ type, quality: quality / 100 });
  if (blob.type !== type) throw new Error(`This browser can’t write ${NAMES[type]}. Take AVIF or JPEG.`);
  return blob;
}

/**
 * Finds the smallest quality that looks the same. A big picture is written once to see where it suffers, then only those
 * places are tried again and again, and the answer is checked on the whole picture.
 */
async function search(ink, type, lookAt, options) {
  const { width, height } = ink.canvas;
  if (width * height < BIG) return smallestQuality(lookAt, options);
  const { damage } = await lookAt(80), sheet = inkOf(PART * ACROSS, PART * DOWN);
  hardestPlaces(damage, PART, ACROSS * DOWN).forEach(({ x, y }, i) => sheet.drawImage(ink.canvas, x, y, PART, PART, i % ACROSS * PART, Math.floor(i / ACROSS) * PART, PART, PART));
  const before = sheet.getImageData(0, 0, PART * ACROSS, PART * DOWN), tried = await smallestQuality(async (quality) => ({ damage: compare(before.data, (await pixelsOf(await write(sheet, before, type, quality), before.width, before.height)).data, before.width, before.height) }), options);
  for (let { quality } = tried; ; quality = Math.min(95, quality + 3)) { const result = await lookAt(quality); if (quality >= 95 || result.damage.worst.score >= LOOKS_SAME) return { quality, ...result }; }
}

async function shrink({ file, type, quality, longest, least = 1 }) {
  const bitmap = await createImageBitmap(file), scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height)), width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale)), ink = inkOf(width, height);
  // JPEG has no see-through parts. White is what most pages have behind their pictures.
  if (type === 'image/jpeg') { ink.fillStyle = '#fff'; ink.fillRect(0, 0, width, height); }
  ink.imageSmoothingQuality = 'high'; ink.drawImage(bitmap, 0, 0, width, height); bitmap.close();
  const before = ink.getImageData(0, 0, width, height), lookAt = async (wanted) => { const blob = await write(ink, before, type, wanted), after = await pixelsOf(blob, width, height); return { blob, damage: compare(before.data, after.data, width, height) }; };
  const best = type === 'image/png' ? { quality: null, ...await lookAt(100) } : quality === 'auto' ? await search(ink, type, lookAt, { from: Math.max(20, least), steps: type === 'image/avif' ? 4 : 5 }) : { quality, ...await lookAt(quality) };
  return { ...best, width, height };
}

/** Compares two pictures of any kind, such as two drawings that the page has turned into pixels. */
const damageOf = ({ before, after, width, height }) => ({ damage: compare(before, after, width, height) });

self.onmessage = async ({ data: { id, job, ...order } }) => { try { self.postMessage({ id, result: job === 'compare' ? damageOf(order) : await shrink(order) }); } catch (error) { self.postMessage({ id, error: error.message || 'This picture can’t be opened.' }); } };
