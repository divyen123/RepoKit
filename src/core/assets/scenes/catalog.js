// Each preset has one material-specific control. All values are in display units.
export const SCENES = [
  ['mesh', 'Mesh gradient', '#1d105c', '#af48ff', '#55ffe8', ['Flow scale', 1, 6, 0.1, 2.4]],
  ['liquid', 'Liquid button', '#231270', '#6c42ed', '#55cff8', ['Folds', 1, 8, 0.1, 3.4], { text: 'Get started', radius: 36 }],
  ['orb', 'Glowing orb', '#080923', '#6841fc', '#5effeb', ['Pulse depth', 0, 1, 0.05, 0.5], { spatial: true }],
  ['spotlight', 'Spotlight', '#080e20', '#458afd', '#a9fff8', ['Beam width', 0.15, 1, 0.01, 0.56]],
  ['hologram', 'Holographic card', '#241552', '#577cf7', '#ff9eda', ['Diffraction', 1, 12, 0.1, 5], { text: 'Spectrum', radius: 22 }],
  ['water', 'Water distortion', '#041f41', '#017ba7', '#afffee', ['Ripple size', 0.5, 3, 0.1, 1.4]],
  ['particles', 'Particle field', '#090e25', '#9650fc', '#5ffbff', ['Particle count', 100, 2400, 50, 1200], { spatial: true }],
  ['product', 'Product display', '#131b32', '#28ac99', '#ffd7a6', ['Metallic finish', 0, 1, 0.05, 0.4], { spatial: true }],
  ['noise', 'Noise texture', '#190f31', '#f0616c', '#ffe8a6', ['Grain size', 0.5, 4, 0.1, 1.5]],
  ['geometry', 'Rotating shapes', '#110c30', '#9262ef', '#66efff', ['Roughness', 0.1, 0.95, 0.05, 0.3], { spatial: true, shape: 'Knot' }],
].map(([id, label, base, tint, highlight, control, extra = {}]) => ({
  id, label, control,
  initial: {
    id, label, base, tint, highlight, detail: control[4],
    speed: 1, light: 1, pointer: true, resolution: 1, fps: 30,
    ...(extra.spatial && { zoom: 100, angle: 0, elevation: id === 'product' ? 9 : 0 }),
    ...(extra.text && { text: extra.text, radius: extra.radius }),
    ...(extra.shape && { shape: extra.shape }),
  },
}));

export const SHAPES = ['Knot', 'Crystal', 'Rings'];
export const RESOLUTIONS = [['Economy', 0.6], ['Standard', 1], ['High', 1.5]];
export const FRAME_RATES = [24, 30, 60];
