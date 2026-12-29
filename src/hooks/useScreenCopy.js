import { useEffect, useReducer } from 'react';
import { DEVICES } from '../core/page/widths.js';

const [PHONE, FOLDABLE, TABLET, DESKTOP] = DEVICES;
/** The screen whose copy shows this width best, or null when the page as it was opened does. */
const screenFor = (page, width) => (!page.stand ? null : width < 600 ? PHONE : width < 750 ? FOLDABLE : width < 1024 ? TABLET : width > 1360 ? DESKTOP : null);

// The pages as they are on other screens. Everybody who asks gets the same one: page -> { id: { work, view } }.
const known = new WeakMap();
const made = (page, screen) => { if (!known.has(page)) known.set(page, {}); return (known.get(page)[screen.id] ??= { work: null, view: null }); };
function open(page, screen) {
  const entry = made(page, screen);
  return (entry.work ??= page.stand.on(screen).then((html) => { entry.view = { ...page, key: `${page.key} ${screen.id}`, html, width: screen.width, height: screen.height }; }, () => { entry.view = page; }));
}

/**
 * The page as it is on a screen of this width: { view, isTurning }. A copy bends with its styles, but scripts can arrange a page anew
 * on other screens. Such a page is opened there, and until that is done `view` is the page as it was.
 */
export function useScreenCopy(page, width, isOn = true) {
  const screen = screenFor(page, width), [, redraw] = useReducer((n) => n + 1, 0);
  const view = screen ? made(page, screen).view : page;
  useEffect(() => {
    if (!isOn || !screen || view) return undefined;
    let isOver = false;
    open(page, screen).then(() => { if (!isOver) redraw(); });
    return () => { isOver = true; };
  }, [isOn, page, screen, view]);
  return { view: view || page, isTurning: Boolean(screen) && !view };
}
