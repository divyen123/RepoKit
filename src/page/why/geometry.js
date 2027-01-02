import { KINDS, sentence } from '../../core/page/devices.js';
import { asideOf } from '../aside.js';
import { byId } from '../frame.js';
import { scanPage } from '../overflow.js';
import { firstThatWorks, link } from './shared.js';

const titles = new Map(KINDS);
const inspect = (win) => scanPage(win, { isTouch: false, sampleScroll: false }, asideOf(win)).found;

// Report the observed problem even when none of the CSS changes can safely solve it.
export async function geometryCauses(doc, pace, picked = null) {
  const win = doc.defaultView, before = inspect(win), causes = [];
  let attempts = 0;
  for (const item of before) {
    if (!item.id || (picked && item.id !== picked && item.otherId !== picked)) continue;
    const el = byId(doc, item.id), other = byId(doc, item.otherId);
    if (!el) continue;
    const cause = {
      id: `geometry ${item.kind} ${item.id} ${item.otherId || ''}`, target: item.id, kind: 'geometry',
      title: titles.get(item.kind), story: sentence(item), rival: item.otherId,
      chain: [link(el, item.selector, 'target'), ...(other ? [link(other, item.other, item.kind === 'blocked' ? 'rival' : '')] : [])],
    };
    if (item.kind === 'past' && attempts++ < 4) {
      await pace();
      const fit = [el, 'max-width', '100%'];
      cause.fix = await firstThatWorks(doc, el, [[fit], [fit, [el, 'min-width', '0px'], [el, 'box-sizing', 'border-box']]], () => {
        const after = inspect(win);
        return el.getBoundingClientRect().width > 1 && !after.some((next) => next.kind === 'past' && next.id === item.id)
          && after.every((next) => before.some((prior) => prior.kind === next.kind && prior.id === next.id &&
            prior.otherId === next.otherId && next.by <= prior.by + 1));
      });
      if (cause.fix) cause.result = `the element fits the ${item.viewport}px viewport`;
    }
    causes.push(cause);
  }
  return causes;
}
