import { allowedSize } from '../core/page/visualDiff.js';
import { drawPage } from './picture.js';

function checkSize(width, height) {
  if (!allowedSize(width, height)) throw new Error('Use up to 6 megapixels, with each side at most 8192 px.');
}

async function importedCanvas(file) {
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose a PNG smaller than 12 MB.');
  const bytes = new DataView(await file.slice(0, 24).arrayBuffer());
  if (bytes.byteLength < 24 || bytes.getUint32(0) !== 0x89504e47 || bytes.getUint32(4) !== 0x0d0a1a0a || bytes.getUint32(12) !== 0x49484452) {
    throw new Error('Choose a PNG screenshot.');
  }
  checkSize(bytes.getUint32(16), bytes.getUint32(20));
  const image = await createImageBitmap(file);
  try {
    checkSize(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas;
  } finally { image.close(); }
}

export async function snapshot(doc, file) {
  let canvas;
  if (file) canvas = await importedCanvas(file);
  else {
    if (!doc?.defaultView) throw new Error('Wait for the preview to finish loading.');
    const view = doc.defaultView;
    checkSize(view.innerWidth, view.innerHeight);
    canvas = await drawPage(doc, { top: Math.max(0, Math.round(view.scrollY)), currentStyles: true });
  }
  const { width, height } = canvas;
  return { canvas, width, height, data: canvas.getContext('2d').getImageData(0, 0, width, height).data };
}

export function paintComparison(canvas, before, after, result, highlight) {
  const width = Math.max(before?.width || 0, after?.width || 0), height = Math.max(before?.height || 0, after?.height || 0);
  if (!allowedSize(width, height)) return;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage((after || before).canvas, 0, 0);
  if (!highlight || !result?.report) return;
  const frame = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < result.mask.length; i++) {
    if (result.mask[i] !== 1) continue;
    const p = i * 4;
    frame.data[p] = 255;
    frame.data[p + 1] *= 0.28;
    frame.data[p + 2] = 86;
    frame.data[p + 3] = 255;
  }
  ctx.putImageData(frame, 0, 0);
  ctx.strokeStyle = '#f42053';
  ctx.lineWidth = 2;
  for (const rect of result.report.regions) ctx.strokeRect(rect.x - 2, rect.y - 2, rect.width + 4, rect.height + 4);
}

export function pngBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error('Could not save this picture.'));
  }, 'image/png'));
}
