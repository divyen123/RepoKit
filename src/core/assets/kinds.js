// Which files the Asset Workbench takes, and how big they may be. They are read in memory and never kept or sent.

const MB = 1024 * 1024;
export const KINDS = {
  model: { extensions: ['.glb', '.gltf'], most: 400 * MB },
  svg: { extensions: ['.svg'], most: 5 * MB },
  picture: { extensions: ['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.bmp'], most: 80 * MB },
};
export const ACCEPT = Object.values(KINDS).flatMap(({ extensions }) => extensions).join(',');
const endOf = (name) => /\.[^./\\]+$/.exec(name.toLowerCase())?.[0] || '';
export const kindOf = (name) => Object.keys(KINDS).find((kind) => KINDS[kind].extensions.includes(endOf(name))) || null;

/** Sorts what was dropped: { assets: [{ kind, file, name, path }], others: Map(path → file), tooBig: [names] }. */
export function sortFiles(files) {
  const assets = [], others = new Map(), tooBig = [], hasGltf = files.some(({ name }) => endOf(name) === '.gltf');
  for (const file of files) {
    const path = (file.webkitRelativePath || file.path || file.name).replace(/\\/g, '/').replace(/^\.?\//, ''), kind = kindOf(file.name);
    if (hasGltf && endOf(file.name) !== '.gltf') others.set(path, file);
    if (!kind) continue;
    if (file.size > KINDS[kind].most) tooBig.push(file.name); else assets.push({ kind, file, name: file.name, path });
  }
  return { assets, others, tooBig };
}

export function sizeText(bytes) {
  if (bytes < 1000) return `${bytes} B`;
  return bytes < 1e6 ? `${(bytes / 1000).toFixed(bytes < 1e4 ? 1 : 0)} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
}
/** "61% smaller", or how much bigger it got. */
export function savedText(before, after) {
  const share = Math.round((1 - after / before) * 100);
  return share > 0 ? `${share}% smaller` : share < 0 ? `${-share}% bigger` : 'the same size';
}

const ENDS = { 'image/webp': 'webp', 'image/avif': 'avif', 'image/jpeg': 'jpg', 'image/png': 'png' };
/** What the lighter file is called: the ending follows what is inside of it. */
export const newName = ({ name, kind, settings }) => (kind === 'picture' ? name.replace(/\.[^.]+$/, `.${ENDS[settings.type]}`) : kind === 'model' ? name.replace(/\.gltf$/i, '.glb') : name);
