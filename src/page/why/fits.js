import { asideOf } from '../aside.js';
import { applyChange } from '../changes.js';
import { byId } from '../frame.js';
import { scanPage } from '../overflow.js';
import { changeOf, movedSince, placesOf } from './shared.js';

const OPTIONS = {
  past: (el, around) => [[[el, 'max-width', '100%']], [[el, 'min-width', '0px']], [[el, 'max-width', '100%'], [el, 'min-width', '0px']], [[el, 'white-space', 'normal']], [[around, 'flex-wrap', 'wrap']], [[el, 'overflow-wrap', 'anywhere']], [[around, 'overflow-x', 'auto']]],
  label: (el, around) => [[[el, 'white-space', 'normal']], [[around, 'flex-wrap', 'wrap']], [[el, 'flex-shrink', '0']], [[el, 'height', 'auto']], [[el, 'width', 'auto']], [[el, 'overflow-wrap', 'anywhere']]],
  tap: (el) => [[[el, 'min-width', '24px'], [el, 'min-height', '24px']], [[el, 'min-width', '24px'], [el, 'min-height', '24px'], [el, 'display', 'inline-block']]],
  bars: (el, _, item, doc) => { const other = byId(doc, item.other), side = el.getBoundingClientRect().bottom > doc.defaultView.innerHeight / 2 ? 'bottom' : 'top'; return other ? [[[el, side, `${Math.ceil(other.getBoundingClientRect().height)}px`]]] : []; },
};

/**
 * The first small change with which a part fits on every screen, without breaking another one: { changes, moved } or null.
 * `screens` are [{ id, doc, isTouch }].
 */
export function fixFit(item, screens) {
  const look = ({ doc, isTouch }) => scanPage(doc.defaultView, { isTouch }, asideOf(doc.defaultView)).found, before = screens.map(look), first = screens.find(({ id }) => id === item.screens[0].id);
  const el = first && byId(first.doc, item.part);
  if (!el) return null;
  if (!OPTIONS[item.kind]) return null;
  const parts = item.places.map(({ part }) => part), options = OPTIONS[item.kind](el, el.parentElement, item, first.doc);
  // All places at once if one change can do that, otherwise the first of them.
  for (const [option, wanted] of [...(parts.length > 1 ? options.map((option) => [option, parts]) : []), ...options.map((option) => [option, [item.part]])]) {
    const changes = option.map(([target, prop, value]) => changeOf(first.doc, target, prop, value, item.kind === 'tap')).filter(Boolean);
    if (changes.length < option.length) continue;
    const places = screens.map(({ doc }) => placesOf(doc)), undo = screens.map(({ doc }) => changes.map((change) => applyChange(doc, change)));
    const works = screens.every((screen, i) => {
      const now = look(screen);
      return !now.some((other) => other.kind === item.kind && wanted.includes(other.id) && other.otherId === item.other)
        && now.every((next) => before[i].some((prior) => prior.id === next.id && prior.kind === next.kind &&
          prior.otherId === next.otherId && next.by <= prior.by + 1));
    });
    const moved = works ? Math.max(...screens.map(({ doc }, i) => movedSince(places[i], byId(doc, item.part)))) : 0;
    undo.forEach((steps) => steps.reverse().forEach((step) => step()));
    if (works) return { changes, moved };
  }
  return null;
}
