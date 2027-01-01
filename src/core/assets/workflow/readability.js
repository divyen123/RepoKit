import { colorText, contrast, inkFor } from '../../page/contrast.js';

// A gradient is estimated by paperOf. This is a design check, not a certification of the whole image.
export function contrastIssue({ id, text, ink, paper, size, weight }) {
  if (!ink || !paper) return null;
  const minimum = size >= 24 || (weight >= 700 && size >= 18.67) ? 3 : 4.5;
  const ratio = contrast(ink, paper);
  if (ratio >= minimum) return null;
  const better = inkFor(paper);
  const fixes = contrast(better, paper) > ratio ? [{
    text: 'Try ' + colorText(better), edits: [{ target: id, prop: 'color', value: colorText(better) }],
  }] : [];
  return {
    id: 'contrast ' + id, ids: [id], kind: 'contrast', group: 'fit', fixes,
    title: 'Low text contrast',
    detail: `“${text.slice(0, 40)}” has an estimated contrast of ${ratio.toFixed(2)}:1. Aim for ${minimum}:1 or higher.`,
  };
}
