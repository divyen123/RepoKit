import { title } from '../components/catalog.js';
import { bindings, scopeFor } from '../components/design.js';
import { structure } from '../components/structure.js';
import { componentCss } from '../components/effects.js';
import { element, toHtml } from '../../page/tree.js';

const names = {
  strokeWidth: 'stroke-width', strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin',
  tabIndex: 'tabindex', defaultChecked: 'checked',
};

// Resolve the same bindings as the interactive editor. No event handlers or user-provided markup.
function componentNode(design, state) {
  const scope = scopeFor(design), root = element('div');
  const uid = 'workbench-' + root.id, values = bindings(design, state, uid, 0);
  const read = (entry) => entry?.key ? values[entry.key] : entry;
  function build(entry, node = element(entry.tag)) {
    const attrs = {}, part = node === root ? scope : entry.part;
    if (part) attrs.class = part;
    for (const [key, binding] of Object.entries(entry.attrs)) {
      if (key.startsWith('on') || key.startsWith('data-back-')) continue;
      const value = read(binding);
      if (value == null) continue;
      if (typeof value === 'boolean' && !key.startsWith('aria-')) {
        if (value) attrs[names[key] || key] = '';
      } else attrs[names[key] || key] = String(value);
    }
    const children = entry.children.map((child) => child.tag ? build(child) : String(read(child) ?? ''));
    return { ...node, tag: entry.tag, attrs, children };
  }
  return {
    ...build(structure(design), root), name: design.name, workbenchId: uid,
    sheet: componentCss(design, scope, false, false).replace(/<\/style/gi, '<\\/style'),
  };
}

function mediaNode(media) {
  const { alt, src, name, blob, poster } = media;
  const photo = element('img', { src, alt }, [], {
    name: alt || 'Image', style: { display: 'block', width: '100%', 'max-width': '100%', height: 'auto' },
  });
  const base = name.replace(/\.[^.]+$/, '').replace(/[^a-z\d-]+/gi, '-').slice(0, 48) || 'asset';
  const stem = base + '-' + photo.id, extension = name.match(/\.(?:glb|svg|webp|avif|png|jpg|jpeg)$/i)?.[0] || '.bin';
  const file = { name: stem + extension, blob };
  if (!poster) return { ...photo, attachment: file };
  photo.attachment = { name: stem + '.png', blob: poster };
  return element('a', { href: './' + file.name, download: file.name }, [photo], {
    name: 'Download model', attachment: file, style: { display: 'block', 'max-width': '100%' },
  });
}

export function workbenchSnapshot({ design, state, name, media }) {
  const node = media ? mediaNode(media) : componentNode(design, state);
  const label = media ? name : (name || design.name) + ' · ' + title(state);
  const paper = design?.tokens?.[design.mode]?.color.page || '#f5f7fb';
  const css = `body{margin:0;background:${paper};font-family:system-ui,sans-serif}
main{display:grid;grid-template-columns:minmax(0,1fr);place-items:center;min-height:100vh;padding:24px;box-sizing:border-box}
${node.sheet || ''}`;
  return {
    node, page: {
      source: 'workbench', key: 'workbench-' + node.id, title: label, url: '', missing: [], failed: [],
      width: 390, height: 844, html: `<style>${css}</style><main>${toHtml(node)}</main>`,
    },
  };
}
