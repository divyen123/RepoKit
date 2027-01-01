// Loaded only while the preview is visible. Keep the renderer out of the code editor.
export { createPlayer } from '../../../page/scenePlayer.js';

const modules = import.meta.glob('../../../shaders/scenes/*.js', { eager: true });
export const getScene = (id) => modules[`../../../shaders/scenes/${id}.js`].buildScene;
