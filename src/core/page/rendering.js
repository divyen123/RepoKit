import { KINDS } from './devices.js';

// Only aggregate measurements and anonymous geometry cross the helper boundary.
export const landmarks = ['main', 'header', 'footer', 'nav', 'form', 'h1', 'h2', 'button', 'input', 'select', 'textarea', 'img'];
const numeric = ['width', 'height', 'available', 'pageWidth', 'pageHeight', 'styles', 'failedStyles', 'unreadable',
  'images', 'failedImages', 'pendingImages', 'fonts', 'failedFonts', 'pendingFonts', 'controls', 'emptyRoots',
  'moving', 'resources', 'shadow'];
const count = (value) => Number.isInteger(value) && value >= 0 && value <= 1e8;

export function countFindings(found) {
  return Object.fromEntries(KINDS.map(([key]) => [key, found.filter((item) => item.kind === key).length]));
}

export function readRendering(value) {
  if (!value || !numeric.every((key) => count(value[key])) || !value.width || !value.height ||
    !Array.isArray(value.parts) || value.parts.length > 80 || !KINDS.every(([key]) => count(value.findings?.[key])) ||
    value.failedStyles + value.unreadable > value.styles || value.failedImages + value.pendingImages > value.images ||
    value.failedFonts + value.pendingFonts > value.fonts) return null;
  const parts = [], orders = new Map();
  for (const part of value.parts) {
    if (!part || !landmarks.includes(part.tag) || part.order !== (orders.get(part.tag) || 0) + 1 ||
      ![part.x, part.y, part.w, part.h].every((n) => Number.isFinite(n) && Math.abs(n) < 1e8) || part.w < 0 || part.h < 0) return null;
    const { tag, order, x, y, w, h } = part;
    orders.set(tag, order);
    parts.push({ tag, order, x, y, w, h });
  }
  const findings = Object.fromEntries(KINDS.map(([key]) => [key, value.findings[key]]));
  return { ...Object.fromEntries(numeric.map((key) => [key, value[key]])), parts, findings };
}

function missingFiles(files) {
  const counts = {};
  for (const file of files) {
    const name = String(file).split(/[?#]/)[0];
    const kind = /\.css$/i.test(name) ? 'stylesheets' : /\.(?:woff2?|ttf|otf|eot)$/i.test(name) ? 'fonts'
      : /\.(?:jpe?g|png|webp|avif|gif|svg|ico)$/i.test(name) ? 'images' : 'other files';
    counts[kind] = (counts[kind] || 0) + 1;
  }
  return Object.entries(counts).map(([kind, total]) => `Missing ${kind} · ${total}`);
}

export function renderingNotes(data, page = {}, width, height) {
  if (!data) return ['Waiting for the preview to load.'];
  const notes = missingFiles(new Set(page.missing || []));
  if (width && (data.width !== width || (height && data.height !== height))) notes.push('The measured viewport differs from the requested size.');
  if (data.failedStyles) notes.push(`Stylesheets that failed to load · ${data.failedStyles}`);
  if (data.unreadable) notes.push(`Stylesheets the browser cannot inspect · ${data.unreadable}`);
  if (data.failedImages) notes.push(`Images that failed to load · ${data.failedImages}`);
  if (data.failedFonts) notes.push(`Font faces that failed to load · ${data.failedFonts}`);
  if (data.pendingImages || data.pendingFonts) notes.push(`Still loading or deferred · ${data.pendingImages} images and ${data.pendingFonts} font faces`);
  if (data.resources) notes.push(`Failed resource requests · ${data.resources}`);
  if (data.moving) notes.push('Animations are still changing the page.');
  if (data.emptyRoots) notes.push('An app root is empty. Its scripts or data may be missing.');
  if (page.withoutScripts) notes.push('Scripts are disabled in this copy. Compare with a running app.');
  if (page.bundledReact) notes.push('RepoKit supplied the React renderer for this copy.');
  if (page.errors?.length || page.packages?.length || page.unsupported?.length) notes.push('Project errors or missing dependencies can change this preview.');
  if (page.failed?.length || page.server?.length) notes.push('Some requests failed or require a running server.');
  if (page.shadow || data.shadow) notes.push('Shadow DOM content is outside these measurements.');
  if (page.follows?.length && data.width !== page.width) notes.push('Scripts may reposition elements at this width.');
  if (page.ranApp || page.source === 'bookmark') notes.push('This is a captured state. Use a running app to verify interactions.');
  return notes;
}

export function compareRenderings(copy, live) {
  if (!copy || !live || copy.width !== live.width || copy.height !== live.height) return null;
  const differences = [];
  const key = (part) => part.tag + ' ' + part.order;
  const remaining = new Map(live.parts.map((part) => [key(part), part]));
  for (const part of copy.parts) {
    const target = key(part), next = remaining.get(target);
    remaining.delete(target);
    if (!next) { differences.push({ target, text: 'Only in the preview' }); continue; }
    const changes = ['x', 'y', 'w', 'h'].filter((k) => Math.abs(part[k] - next[k]) > 1);
    if (changes.length) differences.push({ target, text: changes.map((k) => `${k} ${part[k]} → ${next[k]}px`).join(' · ') });
  }
  for (const target of remaining.keys()) differences.push({ target, text: 'Only in the running app' });
  return differences;
}
