// Reads and writes 3D files (glTF 2.0). A .gltf with loose files becomes one .glb, so everything after that is the same.

const GLB = 0x46546c67, JSON_PART = 0x4e4f534a, BIN_PART = 0x004e4942, padded = (size) => (size + 3) & ~3;
const MODES = { 4: (count) => Math.floor(count / 3), 5: (count) => Math.max(0, count - 2), 6: (count) => Math.max(0, count - 2) };

export function readGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== GLB) throw new Error('This is not a .glb file.');
  if (view.getUint32(4, true) !== 2) throw new Error('This .glb file is of an older kind. Export it again as glTF 2.0.');
  let json = null, bin = new Uint8Array(0);
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const size = view.getUint32(at, true), type = view.getUint32(at + 4, true), part = bytes.subarray(at + 8, at + 8 + size);
    if (type === JSON_PART) json = JSON.parse(new TextDecoder().decode(part)); else if (type === BIN_PART) bin = part;
    at += 8 + size;
  }
  if (!json) throw new Error('This .glb file has no content.');
  return { json, bin };
}

export function writeGlb({ json, bin }) {
  const text = new TextEncoder().encode(JSON.stringify(json)), textSize = padded(text.length), binSize = padded(bin.length), out = new Uint8Array(12 + 8 + textSize + (binSize ? 8 + binSize : 0)), view = new DataView(out.buffer);
  view.setUint32(0, GLB, true); view.setUint32(4, 2, true); view.setUint32(8, out.length, true);
  view.setUint32(12, textSize, true); view.setUint32(16, JSON_PART, true); out.fill(0x20, 20, 20 + textSize); out.set(text, 20);
  if (binSize) { view.setUint32(20 + textSize, binSize, true); view.setUint32(24 + textSize, BIN_PART, true); out.set(bin, 28 + textSize); }
  return out;
}

function fromDataUri(uri) {
  const [head, data] = [uri.slice(0, uri.indexOf(',')), uri.slice(uri.indexOf(',') + 1)], text = /;base64/.test(head) ? atob(data) : decodeURIComponent(data);
  return { bytes: Uint8Array.from(text, (letter) => letter.charCodeAt(0)), type: /^data:([^;,]+)/.exec(head)?.[1] || '' };
}
const typeOf = (name) => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', ktx2: 'image/ktx2' }[name.split('.').pop().toLowerCase()] || 'image/png');

/** Everything that lies inside of the first buffer, also the packed parts of meshopt. */
const rangesOf = (json) => (json.bufferViews || []).flatMap((view) => [view, view.extensions?.EXT_meshopt_compression].filter((range) => range && (range.buffer || 0) === 0 && json.buffers?.[0]));

/** Puts pieces one after the other, each at an even place: { bin, at: [offsets] }. */
function lineUp(pieces) {
  const at = []; let size = 0;
  for (const piece of pieces) { at.push(size); size += padded(piece.length); }
  const bin = new Uint8Array(size);
  pieces.forEach((piece, i) => bin.set(piece, at[i]));
  return { bin, at };
}

/** Joins a .gltf with its files. `read(path)` gives the bytes of a file, or null when it was not dropped. */
export async function packGltf(source, read) {
  const json = structuredClone(source), missing = [], pieces = [], bytesOf = async (uri) => {
    if (uri.startsWith('data:')) return fromDataUri(uri);
    const bytes = await read(decodeURIComponent(uri));
    if (!bytes) missing.push(uri);
    return { bytes, type: typeOf(uri) };
  };
  const buffers = await Promise.all((json.buffers || []).map(({ uri }) => (uri ? bytesOf(uri) : { bytes: null })));
  if (missing.length) throw new Error(`Drop the whole folder: ${missing.join(', ')} is missing.`);
  buffers.forEach(({ bytes }) => pieces.push(bytes || new Uint8Array(0)));
  const views = [], images = await Promise.all((json.images || []).map(async (image) => (image.uri ? { image, ...await bytesOf(image.uri) } : null)));
  for (const found of images) if (found?.bytes) { views.push({ image: found.image, type: found.type }); pieces.push(found.bytes); }
  const { bin, at } = lineUp(pieces);
  for (const view of json.bufferViews || []) for (const range of [view, view.extensions?.EXT_meshopt_compression]) if (range && buffers[range.buffer || 0].bytes) { range.byteOffset = (range.byteOffset || 0) + at[range.buffer || 0]; range.buffer = 0; }
  json.bufferViews ??= [];
  views.forEach(({ image, type }, i) => { delete image.uri; image.mimeType = type; image.bufferView = json.bufferViews.push({ buffer: 0, byteOffset: at[buffers.length + i], byteLength: pieces[buffers.length + i].length }) - 1; });
  json.buffers = bin.length ? [{ byteLength: bin.length }] : [];
  return { model: { json, bin }, missing };
}

/** The pictures inside of a model: [{ index, name, type, bytes, roles }]. */
export function picturesOf({ json, bin }) {
  const roles = new Map(), add = (texture, role) => { const source = texture && json.textures?.[texture.index], index = source?.source ?? source?.extensions?.EXT_texture_webp?.source ?? source?.extensions?.KHR_texture_basisu?.source ?? source?.extensions?.EXT_texture_avif?.source; if (index !== undefined) roles.set(index, [...new Set([...(roles.get(index) || []), role])]); };
  for (const material of json.materials || []) { add(material.pbrMetallicRoughness?.baseColorTexture, 'colour'); add(material.pbrMetallicRoughness?.metallicRoughnessTexture, 'roughness'); add(material.normalTexture, 'bumps'); add(material.occlusionTexture, 'shade'); add(material.emissiveTexture, 'glow'); }
  return (json.images || []).flatMap((image, index) => { const view = json.bufferViews?.[image.bufferView]; return view ? [{ index, name: image.name || `Picture ${index + 1}`, type: image.mimeType || 'image/png', bytes: bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength), roles: roles.get(index) || [] }] : []; });
}

/** Puts smaller pictures in: Map(index → { bytes, type }). Everything else stays byte by byte. */
export function replacePictures({ json: source, bin }, replacements) {
  const json = structuredClone(source), ranges = rangesOf(json), newOf = new Map([...replacements].map(([index, picture]) => [json.bufferViews[json.images[index].bufferView], { index, ...picture }]));
  const pieces = ranges.map((range) => newOf.get(range)?.bytes || bin.subarray(range.byteOffset || 0, (range.byteOffset || 0) + range.byteLength)), { bin: next, at } = lineUp(pieces);
  ranges.forEach((range, i) => { range.byteOffset = at[i]; range.byteLength = pieces[i].length; });
  if (json.buffers?.[0]) json.buffers[0].byteLength = next.length;
  for (const [index, { type }] of replacements) {
    json.images[index].mimeType = type;
    const name = { 'image/webp': 'EXT_texture_webp', 'image/avif': 'EXT_texture_avif' }[type];
    for (const texture of json.textures || []) {
      const old = texture.source ?? texture.extensions?.EXT_texture_webp?.source ?? texture.extensions?.EXT_texture_avif?.source;
      if (old !== index) continue;
      delete texture.source; if (texture.extensions) { delete texture.extensions.EXT_texture_webp; delete texture.extensions.EXT_texture_avif; }
      if (name) { texture.extensions = { ...texture.extensions, [name]: { source: index } }; for (const list of ['extensionsUsed', 'extensionsRequired']) json[list] = [...new Set([...(json[list] || []), name])]; } else texture.source = index;
    }
  }
  return { json, bin: next };
}

/** Counts what the graphics card has to do: { triangles, drawCalls, joined, meshes, materials, animations, parts: [{ name, triangles, drawCalls, times }] }. */
export function countModel({ json }) {
  const parts = new Map(), looks = new Set(), visit = (index, seen) => {
    const node = json.nodes?.[index];
    if (!node || seen.has(index)) return;
    const next = new Set(seen).add(index), instances = node.extensions?.EXT_mesh_gpu_instancing, times = instances ? json.accessors?.[Object.values(instances.attributes || {})[0]]?.count || 1 : 1, mesh = json.meshes?.[node.mesh];
    if (mesh) {
      const part = parts.get(node.mesh) || { name: mesh.name || node.name || `Part ${node.mesh + 1}`, triangles: 0, drawCalls: 0, times: 0 };
      for (const primitive of mesh.primitives) {
        const count = json.accessors?.[primitive.indices ?? primitive.attributes.POSITION]?.count || 0;
        part.triangles += (MODES[primitive.mode ?? 4]?.(count) || 0) * times; part.drawCalls += 1;
        looks.add(`${primitive.material ?? 'none'} ${node.skin ?? ''} ${primitive.targets ? node.mesh : ''} ${primitive.mode ?? 4}`);
      }
      part.times += times; parts.set(node.mesh, part);
    }
    for (const child of node.children || []) visit(child, next);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  for (const node of scene?.nodes || (json.nodes || []).map((_, i) => i)) visit(node, new Set());
  const list = [...parts.values()].sort((a, b) => b.triangles - a.triangles), sum = (name) => list.reduce((total, part) => total + part[name], 0);
  return { triangles: sum('triangles'), drawCalls: sum('drawCalls'), joined: looks.size, meshes: json.meshes?.length || 0, materials: json.materials?.length || 0, animations: json.animations?.length || 0, parts: list };
}
