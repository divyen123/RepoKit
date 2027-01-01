import JSZip from 'jszip';
import { downloadBlob } from '../../../core/download.js';
import { libraryFiles } from '../../../core/assets/library/export.js';
import player from '../../../page/scenePlayer.js?raw';
import frame from '../../../page/sceneFrame.js?raw';
import css from '../scenes/frame.css?raw';

const shaders = import.meta.glob('../../../shaders/*.js', { eager: true, query: '?raw', import: 'default' });
const scenes = import.meta.glob('../../../shaders/scenes/*.js', { eager: true, query: '?raw', import: 'default' });

export async function downloadLibrary(items) {
  const zip = new JSZip();
  const sources = {
    shader: (id) => shaders[`../../../shaders/${id}.js`],
    scene: (id) => ({ shader: scenes[`../../../shaders/scenes/${id}.js`], frame, player, css }),
  };
  for (const [path, text] of libraryFiles(items, sources)) zip.file(path, text);
  downloadBlob('repokit-library.zip', await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }));
}
