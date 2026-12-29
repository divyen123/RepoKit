import { TriangleAlert } from 'lucide-react';
import { coreOf, partName } from '../../core/page/tree.js';

const isNode = (item) => typeof item !== 'string';

/** The new page as a list, nested the way its parts are. Rows can be dragged onto each other and onto the page. */
export default function Outline({ tree, picked, warned, drop, onPick, onGrab }) {
  const rows = [], walk = (node, depth) => { const core = coreOf(node); rows.push({ node, core, depth }); if (core.box) core.children.filter(isNode).forEach((child) => walk(child, depth + 1)); };
  for (const child of tree.children) if (child.tag === 'main') child.children.filter(isNode).forEach((one) => walk(one, 0)); else walk(child, 0);
  return (
    <ul className="rk-outline">
      {rows.map(({ node, core, depth }) => (
        <li key={node.id}>
          <button type="button" data-outline={node.id} data-drop={drop?.id === node.id ? drop.where : undefined} data-box={core.box ? true : undefined} aria-current={core.id === picked || undefined} style={{ paddingLeft: 8 + depth * 14 }} onPointerDown={(event) => onGrab(event, node.id)} onClick={() => onPick(core.id)}>
            <span>{partName(node)}</span>{warned.has(core.id) && <TriangleAlert aria-label="In the wrong place" />}
          </button>
        </li>
      ))}
    </ul>
  );
}
