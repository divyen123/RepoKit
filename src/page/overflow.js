/**
 * Shared checks for viewport bounds, clipping, overlap, hit targets and repeated layout geometry.
 * Returns { width, height, pageWidth, pageHeight, found }, where found is
 * [{ kind, selector, id, name, by, box, other, otherName, hiddenBy, side }] and boxes are measured from the top of the page.
 *
 * The command-line scanner runs this function inside of other pages, so it uses nothing from outside of itself, and gets `isAside` as well.
 */
export function scanPage(win, { isTouch = true, smallest = 24, sampleScroll = true } = {}, isAside = () => false) {
  const doc = win.document, root = doc.documentElement, wide = root.clientWidth, tall = win.innerHeight, found = [];
  const styles = new Map();
  const css = (el) => {
    if (!styles.has(el)) styles.set(el, win.getComputedStyle(el));
    return styles.get(el);
  };
  const boxOf = (el) => el.getBoundingClientRect(), round = (value) => Math.round(value * 10) / 10;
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
  const controls = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"]';
  const all = [doc.body, ...doc.body.querySelectorAll('*')].filter((el) =>
    !el.closest('svg, canvas, [inert], [data-rk-own], [aria-hidden="true"], [hidden]') && isShown(el));
  const isAway = (box) => box.left >= wide - 1 || box.right <= 1;
  const otherPart = (el) => ({ other: selectorOf(el), otherId: el.getAttribute('data-rk'), otherName: nameOf(el) });
  const past = new Set(), clipped = new Set(), fragments = [], limits = new Map();
  const viewport = { left: 0, right: wide, top: 0, bottom: tall };
  const intersect = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });

  // A nested scrollport can reveal its contents. A clipping parent cannot. Check each axis independently.
  function bounds(el) {
    if (limits.has(el)) return limits.get(el);
    const parent = el.parentElement;
    const result = parent && parent !== root ? { ...bounds(parent) } : {};
    if (parent && parent !== root) {
      const style = css(parent), box = boxOf(parent);
      if (style.position === 'fixed') result.fixed = parent;
      for (const axis of ['X', 'Y']) {
        const overflow = style['overflow' + axis], horizontal = axis === 'X';
        if (overflow === 'visible' || style.display === 'inline') continue;
        if (parent === doc.body && css(root)['overflow' + axis] === 'visible') {
          if (/hidden|clip/.test(overflow)) result['locked' + axis] = true;
          continue;
        }
        const size = horizontal ? 'Width' : 'Height';
        if (/auto|scroll/.test(overflow) && parent['scroll' + size] > parent['client' + size] + 1) {
          result['scroll' + axis] = true;
          continue;
        }
        if (!/hidden|clip/.test(overflow)) continue;
        const start = horizontal ? 'left' : 'top', end = horizontal ? 'right' : 'bottom';
        const factor = box[size.toLowerCase()] / (parent['offset' + size] || 1);
        const low = box[start] + (horizontal ? parent.clientLeft : parent.clientTop) * factor;
        const high = low + parent['client' + size] * factor;
        if (low > (result[start] ?? -Infinity) || high < (result[end] ?? Infinity)) result[axis] = parent;
        result[start] = Math.max(result[start] ?? -Infinity, low);
        result[end] = Math.min(result[end] ?? Infinity, high);
      }
    }
    if (css(el).position === 'fixed') {
      for (const key of Object.keys(result)) delete result[key];
      result.fixed = el;
    }
    limits.set(el, result);
    return result;
  }

  for (const el of all) {
    const box = boxOf(el), style = css(el), room = bounds(el), parent = el.parentElement;
    const touch = el.matches(controls), words = texts(el), media = el.matches('img, video, iframe');
    const content = touch || words.length || media;
    const scroll = room.fixed ? 0 : win.scrollX;
    const left = -(box.left + scroll), right = box.right + scroll - wide, by = Math.max(left, right);
    const hiddenX = Math.max(0, (room.left ?? -Infinity) - box.left, box.right - (room.right ?? Infinity));
    const hiddenY = Math.max(0, (room.top ?? -Infinity) - box.top, box.bottom - (room.bottom ?? Infinity));
    if (room.fixed && isAway(boxOf(room.fixed))) continue;
    const offLeft = box.right + scroll <= 1 && !room.fixed && !room.X && style.transform === 'none' && style.translate === 'none';
    if ((by > 1 || hiddenX > 1) && isAside(el) && !(touch && offLeft)) continue;
    const decorative = !content && (!el.textContent.trim() && !el.querySelector('input,button,select,textarea,img'));
    const out = by > 1 && !room.scrollX && !decorative;
    if (out && (!past.has(parent) || touch)) {
      const hiddenBy = (hiddenX > 1 && room.X) || (room.lockedX || /hidden|clip/.test(css(root).overflowX) ? root : null);
      add('past', el, by, { side: right > left ? 'right' : 'left', viewport: wide, ...(hiddenBy && { hiddenBy: selectorOf(hiddenBy) || 'html' }) });
    }
    if (out) past.add(el);
    if (decorative || el === doc.body) continue;
    const cutX = !room.scrollX && hiddenX > 1, cutY = !room.scrollY && hiddenY > 1;
    if (content && (cutX || cutY) && (!out || cutY) && !clipped.has(parent)) {
      const vertical = cutY && (!cutX || hiddenY >= hiddenX);
      const keeper = vertical ? room.Y : room.X;
      const length = vertical ? box.height : box.width;
      const lost = vertical ? hiddenY : hiddenX;
      if (!(media && (box.width >= boxOf(keeper).width && box.height >= boxOf(keeper).height))) {
        add('clip', el, Math.min(lost, length), { hiddenBy: selectorOf(keeper), side: vertical ? 'y' : 'x', full: lost >= length - 1 });
        clipped.add(el);
      }
    }
    if (words.length && !out && !clipped.has(el) && !el.matches('textarea, option')) {
      const isItem = /flex|grid/.test(css(parent).display) || /flex|grid/.test(style.display);
      if (/hidden|clip/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1) add('label', el, el.scrollWidth - el.clientWidth, { side: 'x' });
      else if (/hidden|clip/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 3) add('label', el, el.scrollHeight - el.clientHeight, { side: 'y' });
      else if (isItem && style.overflowX === 'visible') {
        const range = doc.createRange(); range.selectNodeContents(el);
        const spill = range.getBoundingClientRect().right - box.right;
        if (spill > 2) add('label', el, spill, { side: 'out' });
      }
    }
    if (touch && !el.disabled && !el.closest('[aria-disabled="true"]') && !parent.closest(controls)) {
      if (!room.scrollY && !cutY && (room.fixed || room.lockedY || /hidden|clip/.test(css(root).overflowY)) &&
        (box.top < -1 || box.bottom > tall + 1)) {
        add('cropped', el, Math.max(-box.top, box.bottom - tall), { fixed: !!room.fixed });
      }
      // Multiple blocked hit tests avoid reporting a badge or a small icon as an unreachable button.
      const area = intersect(box, viewport);
      if (area.right - area.left > 5 && area.bottom - area.top > 5 && style.pointerEvents !== 'none' && !clipped.has(el)
        && !room.scrollX && !room.scrollY) {
        const covers = [[.5,.5], [.15,.25], [.85,.25], [.15,.75], [.85,.75]].map(([x, y]) =>
          doc.elementFromPoint(area.left + x * (area.right - area.left), area.top + y * (area.bottom - area.top)));
        if (covers.every((hit) => hit && !el.contains(hit) && !hit.contains(el) && !hit.closest('[data-rk-own]') &&
          hit.closest('label')?.control !== el && !hit.closest('dialog[open], [aria-modal="true"], [popover]'))) {
          add('blocked', el, Math.min(box.width, box.height), otherPart(covers[0]));
        }
      }
    }

    // Text line rectangles avoid treating the blank padding of two containers as overlapping text.
    if (!content || clipped.has(el) || room.fixed || style.position === 'sticky' || room.scrollX || room.scrollY ||
      el.closest('pre, [aria-roledescription="carousel"], [data-rk-moves]') || parent.closest(controls)) continue;
    const clip = { left: room.left ?? -scroll, right: room.right ?? wide - scroll, top: room.top ?? -Infinity, bottom: room.bottom ?? Infinity };
    const remember = (rect) => {
      const area = intersect(rect, clip);
      if (area.right - area.left > 4 && area.bottom - area.top > 4) fragments.push({ ...area, el });
    };
    if (touch || media) remember(box);
    else for (const node of words) {
      const range = doc.createRange(); range.selectNodeContents(node);
      for (const rect of range.getClientRects()) remember(rect);
    }
  }

  fragments.sort((a, b) => a.top - b.top);
  const overlaps = new Set();
  for (let i = 0; i < fragments.length; i++) {
    const a = fragments[i];
    for (let j = i + 1; j < fragments.length && fragments[j].top < a.bottom - 3; j++) {
      const b = fragments[j], area = intersect(a, b), depth = Math.min(area.right - area.left, area.bottom - area.top);
      if (depth <= 3 || a.el.contains(b.el) || b.el.contains(a.el) || overlaps.has(b.el)) continue;
      if (area.bottom - area.top < .35 * Math.min(a.bottom - a.top, b.bottom - b.top)) continue;
      if (a.el.matches('img,video') || b.el.matches('img,video')) {
        const image = a.el.matches('img,video') ? a : b, text = image === a ? b : a;
        if (image.left <= text.left && image.right >= text.right && image.top <= text.top && image.bottom >= text.bottom) continue;
      }
      if (a.el.parentElement === b.el.parentElement && css(a.el).gridArea !== 'auto' && css(a.el).gridArea === css(b.el).gridArea) continue;
      overlaps.add(b.el);
      add('collision', b.el, depth, otherPart(a.el));
    }
  }

  // Compare consecutive, similarly sized peers only. Large isolated gaps are hints, not proof of a bug.
  for (const parent of all) {
    if (parent.children.length < 4 || !/flex|grid/.test(css(parent).display) || css(parent).justifyContent.includes('space-')) continue;
    const peers = [...parent.children].filter((el) => limits.has(el) && !/absolute|fixed/.test(css(el).position));
    if (peers.length < 4 || !peers.every((el) => el.localName === peers[0].localName && el.className === peers[0].className)) continue;
    const rects = peers.map(boxOf);
    const row = rects.every((r, i) => !i || r.left >= rects[i - 1].right - 1);
    const start = row ? 'left' : 'top', end = row ? 'right' : 'bottom', cross = row ? 'top' : 'left';
    const gaps = rects.slice(1).map((r, i) => r[start] - rects[i][end]);
    if (gaps.some((value) => value < -1) || rects.some((r) => Math.abs(r.width - rects[0].width) > 2 || Math.abs(r.height - rects[0].height) > 2)) continue;
    for (const [side, values] of [['edge', rects.map((r) => r[cross])], ['gap', gaps]]) {
      const median = [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
      const unusual = values.filter((v) => Math.abs(v - median) > 2);
      const delta = unusual[0] - median;
      if (unusual.length === 1 && (side === 'gap' ? delta > Math.max(48, median * 3) : Math.abs(delta) >= 6)) {
        add('spacing', peers[values.indexOf(unusual[0]) + (side === 'gap' ? 1 : 0)], Math.abs(delta), { side });
        break;
      }
    }
  }

  const bars = all.filter((el) => /fixed|sticky/.test(css(el).position) && boxOf(el).width * boxOf(el).height < wide * tall * 0.6), seen = new Set(), was = [win.scrollX, win.scrollY];
  for (const top of sampleScroll && bars.length > 1 ? [0, Math.max(0, (root.scrollHeight - tall) / 2)] : []) {
    win.scrollTo({ top, behavior: 'instant' });
    for (let i = 0; i < bars.length; i++) for (let j = i + 1; j < bars.length; j++) {
      const [first, second] = [bars[i], bars[j]], a = boxOf(first), b = boxOf(second), x = Math.min(a.right, b.right, wide) - Math.max(a.left, b.left, 0), y = Math.min(a.bottom, b.bottom, tall) - Math.max(a.top, b.top, 0);
      if (x < 4 || y < 4 || first.contains(second) || second.contains(first) || seen.has(`${i} ${j}`)) continue;
      seen.add(`${i} ${j}`);
      add('bars', second, y, { other: selectorOf(first), otherId: first.getAttribute('data-rk'), otherName: nameOf(first), side: b.bottom > tall / 2 ? 'bottom' : 'top' });
    }
  }
  if (sampleScroll && bars.length > 1) win.scrollTo({ left: was[0], top: was[1], behavior: 'instant' });

  if (isTouch) {
    for (const el of all) {
      if (!el.matches(controls) || el.disabled || el.parentElement.closest(controls)) continue;
      if (css(el).display === 'inline' && texts(el.parentElement).length) continue; // a link in the middle of a sentence
      const box = boxOf(el);
      if (isAway(box) && bounds(el).fixed) continue;
      const label = el.closest('label') || (el.id && doc.querySelector(`label[for="${win.CSS.escape(el.id)}"]`)), around = label && isShown(label) ? boxOf(label) : box;
      const width = Math.max(box.width, around.width), height = Math.max(box.height, around.height);
      if (width < smallest - 0.5 || height < smallest - 0.5) add('tap', el, smallest - Math.min(width, height));
    }
  }
  return { width: wide, height: tall, pageWidth: Math.max(root.scrollWidth, wide), pageHeight: Math.max(root.scrollHeight, tall), found };
}
