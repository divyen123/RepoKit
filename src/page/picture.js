import { styleOf } from './frame.js';

// Turns a page into a picture. Nothing can be loaded while it is drawn, so styles and pictures have to be inside of it.
// In a copied page they are; in a running app they are put into the copy here, as far as the browser allows it.

const load = (src) => new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('The page could not be drawn.')); image.src = src; });

/** The styles and pictures that a running app has loaded, written into the copy. */
function bringAlong(doc, live, twins, currentStyles) {
  const textOf = (sheet) => { try { return [...sheet.cssRules].map(({ cssText }) => cssText).join('\n'); } catch { return ''; } };
  live.forEach((el, i) => {
    if (el.localName === 'link' && el.sheet) { const style = doc.createElement('style'); style.textContent = textOf(el.sheet); twins[i].replaceWith(style); }
    // Edits to CSSStyleRule.style change the CSSOM without updating the original style text.
    if (el.localName === 'style' && el.sheet && (currentStyles || !el.textContent)) twins[i].textContent = textOf(el.sheet);
    if (el.localName === 'img' && el.naturalWidth && !el.src.startsWith('data:')) try { const canvas = doc.createElement('canvas'); canvas.width = el.naturalWidth; canvas.height = el.naturalHeight; canvas.getContext('2d').drawImage(el, 0, 0); twins[i].setAttribute('src', canvas.toDataURL()); twins[i].removeAttribute('srcset'); } catch { /* it belongs to another site */ }
  });
}

/** In a picture nothing scrolls, so every part is moved to where it is right now. The whole page is drawn as if nobody had scrolled. */
function stillCopy(doc, isWhole, currentStyles) {
  const { documentElement: root, defaultView: view } = doc, copy = root.cloneNode(true), live = [root, ...root.querySelectorAll('*')], twins = [copy, ...copy.querySelectorAll('*')];
  bringAlong(doc, live, twins, currentStyles);
  live.forEach((el, i) => {
    const twin = twins[i];
    if (!el.style || el === root || el === doc.body) return;
    const css = styleOf(el);
    if (css.position === 'fixed') {
      const box = el.getBoundingClientRect();
      // Its place counts from the page, unless something around it holds it.
      twin.style.cssText += `;position:absolute!important;inset:auto!important;left:${box.left}px!important;top:${box.top + (isWhole ? 0 : view.scrollY)}px!important;width:${box.width}px!important;height:${box.height}px!important;margin:0!important;translate:none!important;transform:none!important;box-sizing:border-box!important`;
    } else if (el.scrollTop || el.scrollLeft) for (const child of twin.children) child.style.translate = `${-el.scrollLeft}px ${-el.scrollTop}px`;
    if (el.localName === 'input' && !/checkbox|radio/.test(el.type)) twin.setAttribute('value', el.value);
  });
  copy.querySelectorAll('script, meta, noscript, [data-rk-own]:not(style)').forEach((el) => el.remove());
  const body = copy.querySelector('body');
  if (styleOf(doc.body).position === 'static') body.style.position = 'relative';
  return copy;
}

/**
 * Draws a page as [canvas], one screen at a time, so that heights measured in screens stay right. `height` is how much of
 * the page is wanted. Everything starts at `top`.
 */
export async function drawPage(doc, { top = 0, height, scale = 1, currentStyles = false } = {}) {
  const view = doc.defaultView, wide = view.innerWidth, tall = view.innerHeight, total = Math.min(height || tall, Math.max(doc.documentElement.scrollHeight, tall) - top);
  const canvas = document.createElement('canvas'), ink = canvas.getContext('2d'), copy = stillCopy(doc, !top && total > tall, currentStyles), serializer = new XMLSerializer(), shift = document.createElement('style');
  canvas.width = Math.round(wide * scale); canvas.height = Math.round(total * scale);
  copy.querySelector('head').append(shift);
  const background = [doc.body, doc.documentElement].map((el) => styleOf(el).backgroundColor).find((color) => !/, 0\)$|transparent/.test(color)) || '#fff';
  ink.fillStyle = background; ink.fillRect(0, 0, canvas.width, canvas.height);
  for (let done = 0; done < total; done += tall) {
    shift.textContent = `html{margin-top:${-(top + done)}px!important;overflow:visible!important}`;
    const image = await load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${tall}"><foreignObject width="100%" height="100%">${serializer.serializeToString(copy)}</foreignObject></svg>`)}`), part = Math.min(tall, total - done);
    ink.drawImage(image, 0, 0, wide, part, 0, Math.round(done * scale), Math.round(wide * scale), Math.round(part * scale));
  }
  return canvas;
}
