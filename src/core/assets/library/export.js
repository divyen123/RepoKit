import { componentExport } from '../components/export.js';
import { tokenFiles } from '../tokens/export.js';
import { generateTokens } from '../tokens/theme.js';
import { curveCode, gradientCode, shaderCode, tunerFile } from '../tuner.js';
import { surfaceCode } from '../surfaceCode.js';
import { animationCode } from '../motion/code.js';
import { sceneCode, sceneFiles } from '../scenes/export.js';
import { sampleDesign } from './items.js';

function filesFor({ kind, value }, sources) {
  if (kind === 'component') {
    const design = sampleDesign(value);
    const { files } = componentExport(design, 'React');
    for (const format of ['Vue', 'TypeScript', 'Tailwind']) {
      const { file, text, usage } = componentExport(design, format);
      files[file] = text;
      files['README.md'] += '\n\n## ' + format + '\n\n' + usage;
    }
    return files;
  }
  if (kind === 'tokens') return tokenFiles(generateTokens(value.theme));
  if (kind === 'scene') return sceneFiles(value, sceneCode(value, sources.scene(value.id)));
  const code = kind === 'curve' ? curveCode(value) : kind === 'gradient' ? gradientCode(value)
    : kind === 'shader' ? shaderCode(value, sources.shader(value.id))
      : kind === 'motion' ? animationCode(value) : surfaceCode(kind, value);
  const id = kind === 'shader' ? value.id : kind;
  return Object.fromEntries(code.map(([format, text]) => [tunerFile(id, format), text]));
}

// Separate directories keep colliding names and multiple variations of a preset independent.
export function* libraryFiles(items, sources) {
  let index = 0;
  for (const item of items) {
    const slug = item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const folder = String(++index).padStart(2, '0') + '-' + (slug || item.kind);
    for (const [name, text] of Object.entries(filesFor(item, sources))) yield [folder + '/' + name, text];
  }
}
