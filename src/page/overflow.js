/**
 * Looks for what does not fit on this screen: parts that stick out of the page, labels that are cut off, bars that lie
 * on each other, and buttons too small for a finger. Returns { width, height, pageWidth, pageHeight, found }, where found is
 * [{ kind, selector, id, name, by, box, other, otherName, hiddenBy, side }] and boxes are measured from the top of the page.
 *
 * The command-line scanner runs this function inside of other pages, so it uses nothing from outside of itself, and gets `isAside` as well.
 */
export function scanPage(win, { isTouch = true, smallest = 24 } = {}, isAside = () => false) {
  const doc = win.document, root = doc.documentElement, wide = root.clientWidth, tall = win.innerHeight, found = [];
  const css = (el) => win.getComputedStyle(el), boxOf = (el) => el.getBoundingClientRect(), round = (value) => Math.round(value * 10) / 10;
  const isShown = (el) => { const box = boxOf(el); return el.namespaceURI === 'http://www.w3.org/1999/xhtml' && box.width > 1 && box.height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const texts = (el) => [...el.childNodes].filter((node) => node.nodeType === 3 && node.data.trim());
  const nameOf = (el) => { const words = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('alt') || '').trim().replace(/\s+/g, ' '); return words.length > 34 ? `${words.slice(0, 33)}…` : words || `<${el.localName}>`; };
  const selectorOf = (el) => {
    const parts = [], isOnly = (selector) => { try { return doc.querySelectorAll(selector).length === 1; } catch { return false; } };
    for (let node = el; node && node !== root; node = node.parentElement) {
      if (node.id && isOnly(`#${win.CSS.escape(node.id)}`)) { parts.unshift(`#${win.CSS.escape(node.id)}`); break; }
      let part = node.localName + [...node.classList].filter((name) => /^[a-z][\w-]*$/i.test(name)).slice(0, 2).map((name) => `.${name}`).join('');
      if (node.parentElement && [...node.parentElement.children].filter((other) => other.matches(part)).length > 1) part = `${node.localName}:nth-child(${[...node.parentElement.children].indexOf(node) + 1})`;
      parts.unshift(part);
      if (isOnly(parts.join(' > '))) break;
    }
    return parts.join(' > ');
  };
  const add = (kind, el, by, more = {}) => { const box = boxOf(el); found.push({ kind, selector: selectorOf(el), id: el.getAttribute('data-rk'), name: nameOf(el), by: round(by), box: { x: round(box.left + win.scrollX), y: round(box.top + win.scrollY), width: round(box.width), height: round(box.height) }, ...more }); };
  const all = [...doc.body.querySelectorAll('*')].filter((el) => !el.parentElement.closest('svg, canvas, [inert], [data-rk-own]') && !el.closest('[data-rk-own]') && isShown(el));

  // The nearest box that keeps wide content to itself, by scrolling or by hiding it.
  const keeperOf = (el) => {
    for (let node = el.parentElement; node && node !== root; node = node.parentElement) {
      const over = css(node).overflowX;
      if (over === 'visible' || (node === doc.body && css(root).overflowX === 'visible')) continue;
      return { node, scrolls: /auto|scroll/.test(over) };
    }
    return null;
  };
  const isAway = (box) => box.left >= wide - 1 || box.right <= 1;
  /** True inside of something fixed that is beside the window, such as a menu that nobody has opened. */
  const isWaiting = (el) => { for (let node = el; node && node !== root; node = node.parentElement) if (css(node).position === 'fixed') return isAway(boxOf(node)); return false; };
  const past = new Set();
  for (const el of all) {
    const box = boxOf(el), by = Math.max(box.right - wide, -box.left);
    if (by <= 1 || past.has(el.parentElement)) { if (by > 1) past.add(el); continue; }
    const keeper = keeperOf(el);
    if (keeper?.scrolls && keeper.node.scrollWidth > keeper.node.clientWidth + 1) continue;
    if (isAway(box) && (keeper || box.right <= 1 || isWaiting(el))) continue; // waits outside until it is opened
    if (keeper && isAside(el)) continue;
    if (keeper && !(el.innerText || '').trim() && !el.querySelector('img, input, button')) continue; // decoration
    if (box.left < 0 && box.right <= wide + 1 && !keeper) continue; // to the left nobody can scroll, and it is mostly decoration
    past.add(el);
    add('past', el, by, keeper ? { hiddenBy: selectorOf(keeper.node) } : {});
  }

  for (const el of all) {
    if (!texts(el).length || past.has(el) || el.matches('textarea, option')) continue;
    const style = css(el), isItem = /flex|grid/.test(css(el.parentElement).display) || /flex|grid/.test(style.display);
    if (/hidden|clip/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1) add('label', el, el.scrollWidth - el.clientWidth, { side: 'x' });
    else if (/hidden|clip/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 3) add('label', el, el.scrollHeight - el.clientHeight, { side: 'y' });
    else if (isItem && style.overflowX === 'visible') { const range = doc.createRange(); range.selectNodeContents(el); const out = range.getBoundingClientRect().right - boxOf(el).right; if (out > 2) add('label', el, out, { side: 'out' }); }
  }

  const bars = all.filter((el) => /fixed|sticky/.test(css(el).position) && boxOf(el).width * boxOf(el).height < wide * tall * 0.6), seen = new Set(), was = [win.scrollX, win.scrollY];
  for (const top of [0, Math.max(0, (root.scrollHeight - tall) / 2)]) {
    win.scrollTo({ top, behavior: 'instant' });
    for (let i = 0; i < bars.length; i++) for (let j = i + 1; j < bars.length; j++) {
      const [first, second] = [bars[i], bars[j]], a = boxOf(first), b = boxOf(second), x = Math.min(a.right, b.right, wide) - Math.max(a.left, b.left, 0), y = Math.min(a.bottom, b.bottom, tall) - Math.max(a.top, b.top, 0);
      if (x < 4 || y < 4 || first.contains(second) || second.contains(first) || seen.has(`${i} ${j}`)) continue;
      seen.add(`${i} ${j}`);
      add('bars', second, y, { other: selectorOf(first), otherId: first.getAttribute('data-rk'), otherName: nameOf(first), side: b.bottom > tall / 2 ? 'bottom' : 'top' });
    }
  }
  win.scrollTo({ left: was[0], top: was[1], behavior: 'instant' });

  if (isTouch) {
    const TAPS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"]';
    for (const el of all) {
      if (!el.matches(TAPS) || el.disabled || el.parentElement.closest(TAPS)) continue;
      if (css(el).display === 'inline' && texts(el.parentElement).length) continue; // a link in the middle of a sentence
      const box = boxOf(el);
      if (isAway(box) && isWaiting(el)) continue;
      const label = el.closest('label') || (el.id && doc.querySelector(`label[for="${win.CSS.escape(el.id)}"]`)), around = label && isShown(label) ? boxOf(label) : box;
      const width = Math.max(box.width, around.width), height = Math.max(box.height, around.height);
      if (width < smallest - 0.5 || height < smallest - 0.5) add('tap', el, smallest - Math.min(width, height));
    }
  }
  return { width: wide, height: tall, pageWidth: Math.max(root.scrollWidth, wide), pageHeight: Math.max(root.scrollHeight, tall), found };
}
