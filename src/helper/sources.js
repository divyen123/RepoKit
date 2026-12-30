import { isSourceFile, normalizeFileName, parseStack, symbolicateStack } from 'bippy/source';

const isOwn = (name = '') => /__repokit|repokit-helper|chrome-extension:/.test(name), isLibrary = (name) => /node_modules|\/\.vite\/|webpack\/runtime|^(?:async\s+)?</.test(name);
const known = new Map();

/** The lines of the project in a stack, the innermost first: [{ file, line, name }]. Source maps come from the app's own dev server. */
export function linesOf(stack) {
  if (!stack) return Promise.resolve([]);
  if (!known.has(stack)) known.set(stack, read(stack).catch(() => []));
  return known.get(stack);
}
async function read(stack) {
  const frames = parseStack(stack).filter(({ fileName }) => fileName && !isOwn(fileName) && !isLibrary(fileName)).slice(0, 8), list = await symbolicateStack(frames);
  return list.filter(({ fileName }) => fileName && isSourceFile(fileName) && !isLibrary(fileName)).map(({ fileName, lineNumber, functionName }) => ({ file: fileOf(fileName), line: lineNumber || null, name: functionName || '' }));
}
/** Source maps often name only the file. Its folder is the one the browser loaded it from. */
function withFolder(name) {
  if (/[\\/]/.test(name)) return name;
  const found = new Set(performance.getEntriesByType('resource').map(({ name: url }) => url.split(/[?#]/)[0]).filter((url) => url.endsWith(`/${name}`)));
  return found.size === 1 ? [...found][0] : name;
}
/** The path as the project knows it. */
export const fileOf = (name) => withFolder(normalizeFileName(name)).replace(/^https?:\/\/[^/]+\//, '').replace(/^\/(?=src\/|app\/|pages\/|components\/|lib\/)/, '').split('?')[0];
