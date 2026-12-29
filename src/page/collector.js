// The code inside the bookmark. It runs in the developer's own page, so each function has to stand on its own:
// no imports and nothing from outside its braces. Changing it only reaches people who add the bookmark again.

/**
 * Copies the open page: its elements, styles, fonts and pictures, and the code line behind each element. A page that RepoKit runs itself
 * has names for its files, see src/runner: `nameOf(address)` gives one. `keepsRemote` leaves pictures of other sites where they are, and
 * `numberOf(el, i)` lets a part keep its number in the next copy. `running` has the rows that run by themselves, when somebody knows them.
 */
export async function collectPage({ nameOf = () => null, keepsRemote = false, numberOf = (el, i) => i, running = null } = {}) {
  const doc = document, root = doc.documentElement, notes = { missing: [], shadow: 0 };
  const LARGEST = 4_000_000, cache = new Map();
  let budget = 30_000_000;
  const textOf = (blob) => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
  // Not `toDataURL`: that one draws a canvas at a time and is four times slower on pages with several.
  const drawnOn = async (canvas, quality) => { const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/webp', quality); }); return blob && textOf(blob); };
  const asData = (url) => {
    const own = nameOf(url) || (keepsRemote && /^https?:/.test(url) ? url : null);
    if (own) return own;
    if (!cache.has(url)) {
      cache.set(url, (async () => {
        const reply = await fetch(url), blob = await reply.blob();
        if (!reply.ok || blob.size > LARGEST || blob.size > budget) throw new Error('left out');
        budget -= blob.size;
        return textOf(blob);
      })().catch(() => { notes.missing.push(url); return null; }));
    }
    return cache.get(url);
  };
  const withData = async (css, base) => {
    const urls = [...new Set([...css.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/g)].map((found) => found[2]))].filter((url) => url && !/^(?:data:|#|about:)/i.test(url));
    const found = new Map(await Promise.all(urls.map(async (url) => { let full; try { full = new URL(url, base).href; } catch { return [url, null]; } return [url, await asData(full)]; })));
    return css.replace(/url\(\s*(["']?)(.*?)\1\s*\)/g, (whole, quote, url) => (found.get(url) ? `url("${found.get(url)}")` : whole));
  };

  // Styles as the browser holds them now. That includes the ones a build tool or a library added while the page ran.
  const plain = (name) => String(name).replace(/["']/g, '').trim();
  const isUsedFont = ({ style }) => [...doc.fonts].some((font) => font.status === 'loaded' && plain(font.family) === plain(style.getPropertyValue('font-family')) && (!style.getPropertyValue('unicode-range') || font.unicodeRange.replace(/\s/g, '').toLowerCase() === style.getPropertyValue('unicode-range').replace(/\s/g, '').toLowerCase()));
  // Chrome forgets the value of `background: var(--x)` once another line of the rule changes a part of it, such as background-clip. The
  // text of the stylesheet still has it, so it is read once more with each such value under a name of its own.
  const HOLE = /(^|[{;]\s*)(?!--)[a-z-]+:\s*;/g;
  const secondReading = (text) => {
    const twin = new CSSStyleSheet();
    twin.replaceSync(text.replace(/([{;]\s*)([a-z-]+)(\s*:)([^;{}]*\bvar\([^;{}]*)/gi, (whole, start, name, colon, value) => (name.startsWith('--') || /data:/.test(value) ? whole : `${start}--rk-${name}:${value};${name}${colon}${value}`)));
    return [...twin.cssRules];
  };
  // One size or position for several backgrounds gets written down as if it was for the first one only. What Chrome would read back in
  // another way is written once more behind it.
  const probe = doc.createElement('i').style;
  const exact = (text, style) => {
    if (!style || !/(?:background|mask): /.test(text)) return text;
    const own = style.cssText, isPart = text.includes(own);
    probe.cssText = isPart ? own : text;
    const wrong = [...style].filter((name) => /^(?:background|(?:-webkit-)?mask)-/.test(name) && style.getPropertyValue(name) && probe.getPropertyValue(name) !== style.getPropertyValue(name));
    if (!wrong.length) return text;
    const more = wrong.map((name) => `${name}: ${style.getPropertyValue(name)}${style.getPropertyPriority(name) ? ' !important' : ''};`).join(' ');
    return isPart ? text.replace(own, () => `${own} ${more}`) : `${text.replace(/;?\s*$/, ';')} ${more}`;
  };
  const mended = (rule, twin) => {
    const text = exact(rule.cssText, rule.style);
    if (!twin?.style || !rule.style || twin.selectorText !== rule.selectorText) return text;
    const lost = [...twin.style].filter((name) => name.startsWith('--rk-') && !rule.style.getPropertyValue(name.slice(5)) && !rule.style.getPropertyValue(`${name.slice(5)}-color`)).map((name) => `${name.slice(5)}: ${twin.style.getPropertyValue(name).trim()};`);
    let isFirst = true;
    return text.replace(HOLE, (_, start) => { const put = isFirst ? lost.join(' ') : ''; isFirst = false; return start + put; });
  };
  const cssOf = async (rules, base, twins = null) => {
    const parts = [], own = twins && [...rules].filter((rule) => rule.type !== 3);
    for (const rule of rules) {
      if (rule.type === 5 && !isUsedFont(rule)) continue;
      if (rule.type !== 3) {
        const twin = twins?.[own.indexOf(rule)], isGroup = !rule.selectorText && rule.cssRules && /(?:background|mask): |[{;]\s*[a-z-]+:\s*;/.test(rule.cssText);
        const text = isGroup ? `${rule.cssText.slice(0, rule.cssText.indexOf('{') + 1)}${await cssOf(rule.cssRules, base, twin?.cssRules?.length === rule.cssRules.length ? [...twin.cssRules] : null)}}` : mended(rule, twin);
        parts.push(!isGroup && (rule.type === 5 || /url\(/.test(text)) ? await withData(text, base) : text);
        continue;
      }
      let inner;
      try { inner = await cssOf(rule.styleSheet.cssRules, rule.styleSheet.href || base); } catch { if (keepsRemote) parts.push(rule.cssText); else notes.missing.push(rule.href); continue; }
      if (rule.supportsText) inner = `@supports ${rule.supportsText}{${inner}}`;
      if (rule.layerName !== null && rule.layerName !== undefined) inner = `@layer ${rule.layerName}{${inner}}`;
      parts.push(rule.media.mediaText ? `@media ${rule.media.mediaText}{${inner}}` : inner);
    }
    return parts.join('\n');
  };
  const twinsOf = async (sheet) => {
    const rules = [...sheet.cssRules].filter((rule) => rule.type !== 3);
    if (!rules.some((rule) => { HOLE.lastIndex = 0; return HOLE.test(rule.cssText); })) return null;
    try {
      const found = secondReading(sheet.href ? await (await fetch(sheet.href, { cache: 'force-cache' })).text() : sheet.ownerNode?.textContent || '');
      // A script may have changed the rules since.
      return found.length === rules.length ? found : null;
    } catch { return null; }
  };
  const sheets = await Promise.all([...doc.styleSheets, ...doc.adoptedStyleSheets].filter((sheet) => !sheet.disabled && !sheet.ownerNode?.hasAttribute?.('data-rk-own')).map(async (sheet) => {
    const owner = sheet.ownerNode, name = owner?.dataset?.viteDevId || sheet.href || '', base = sheet.href || doc.baseURI;
    let css;
    try { css = await cssOf(sheet.cssRules, base, await twinsOf(sheet)); } catch {
      if (keepsRemote) return { css: `@import url("${sheet.href}");`, name: sheet.href, media: sheet.media.mediaText };
      // A stylesheet of another site can't be read directly, but often still be fetched.
      try { const reply = await fetch(sheet.href); if (!reply.ok) throw new Error(); css = await withData(await reply.text(), sheet.href); } catch { notes.missing.push(sheet.href); return null; }
    }
    return { css, name: name.split('?')[0], media: sheet.media.mediaText };
  }));

  // Where each element was written. Only development builds know this.
  const frames = [], known = new Map();
  const frameId = (url, line, column) => { const key = `${url}|${line}|${column}`; if (!known.has(key)) { known.set(key, frames.length); frames.push([url, line, column]); } return known.get(key); };
  const NOT_YOURS = /node_modules|\/\.vite\/|\/@react-refresh|\/@vite\/|react-stack-top-frame|react-dom|react_jsx|jsx-(?:dev-)?runtime|\(native\)|<anonymous>/;
  const placeOf = (el) => {
    const svelte = el.__svelte_meta?.loc;
    if (svelte?.file) return { text: `${svelte.file}:${svelte.line}:${svelte.column + 1}` };
    const key = Object.keys(el).find((name) => name.startsWith('__reactFiber$') || name.startsWith('__reactInternalInstance$')), fiber = key && el[key];
    if (fiber?._debugSource?.fileName) return { text: `${fiber._debugSource.fileName}:${fiber._debugSource.lineNumber}:${fiber._debugSource.columnNumber || 1}` };
    const stack = fiber?._debugStack && (typeof fiber._debugStack === 'string' ? fiber._debugStack : fiber._debugStack.stack);
    for (const line of (stack || '').split('\n')) {
      if (NOT_YOURS.test(line)) continue;
      const found = line.match(/((?:https?|webpack-internal|file|blob|turbopack):\/\/[^\s]+?):(\d+):(\d+)\)?$/);
      if (found) return { id: frameId(found[1], Number(found[2]), Number(found[3])) };
    }
    const vue = el.__vueParentComponent?.type?.__file;
    return vue ? { text: vue } : null;
  };

  // Bands of words and logos that run by themselves: rows wider than their window that stand somewhere else a moment later.
  const rowsThatRun = async () => {
    const rows = [...doc.body.querySelectorAll('*')].filter((el) => el.scrollWidth > el.parentElement.clientWidth + 1 && /hidden|clip/.test(getComputedStyle(el.parentElement).overflowX)), leftOf = (el) => el.getBoundingClientRect().left, before = rows.map(leftOf);
    if (rows.length) await new Promise((resolve) => { setTimeout(resolve, 60); });
    return new Set(rows.filter((el, i) => Math.abs(leftOf(el) - before[i]) > 0.1));
  };
  const runs = running || await rowsThatRun();

  // The copy is made in an empty document, so nothing in it runs or loads.
  const copyDoc = doc.implementation.createHTMLDocument(''), copy = copyDoc.importNode(root, true);
  const live = [root, ...root.querySelectorAll('*')], twins = [copy, ...copy.querySelectorAll('*')];
  const px = (value) => `${Math.round(value)}px`;
  await Promise.all(live.map(async (el, i) => {
    const twin = twins[i], tag = el.localName;
    twin.setAttribute('data-rk', numberOf(el, i));
    const place = el.hasAttribute('data-rk-src') ? null : placeOf(el);
    if (place?.text) twin.setAttribute('data-rk-src', place.text);
    else if (place) twin.setAttribute('data-rk-at', place.id);
    for (const { name } of [...twin.attributes]) if (/^on/i.test(name) || name === 'autofocus' || name === 'nonce') twin.removeAttribute(name);
    if (el.scrollTop || el.scrollLeft) twin.setAttribute('data-rk-scroll', `${Math.round(el.scrollTop)},${Math.round(el.scrollLeft)}`);
    if (runs.has(el)) twin.setAttribute('data-rk-moves', '');
    if (el.shadowRoot) notes.shadow += 1;
    if (tag === 'textarea') twin.textContent = el.value;
    else if (tag === 'select') [...twin.options].forEach((option, n) => option.toggleAttribute('selected', el.options[n].selected));
    else if (tag === 'input') {
      if (el.type === 'password' || el.type === 'hidden') twin.setAttribute('value', '');
      else if (el.type === 'checkbox' || el.type === 'radio') twin.toggleAttribute('checked', el.checked);
      else if (el.type !== 'file') twin.setAttribute('value', el.value);
    } else if (tag === 'img') {
      for (const name of ['srcset', 'sizes', 'loading']) twin.removeAttribute(name);
      const data = el.currentSrc && (el.currentSrc.startsWith('data:') ? el.currentSrc : await asData(el.currentSrc));
      // A picture that can't be copied still keeps its place.
      twin.setAttribute('src', data || `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${el.naturalWidth || el.width || 1}" height="${el.naturalHeight || el.height || 1}"><rect width="100%" height="100%" fill="#8884"/></svg>`)}`);
      if (el.naturalWidth) twin.setAttribute('data-rk-natural', `${el.naturalWidth}x${el.naturalHeight}`);
      const own = nameOf(el.currentSrc);
      if (el.currentSrc && !el.currentSrc.startsWith('data:')) twin.setAttribute('data-rk-file', own ? decodeURI(own.slice(9)) : el.currentSrc.split('?')[0]);
    } else if (tag === 'source') { twin.removeAttribute('srcset'); twin.removeAttribute('src'); }
    else if (tag === 'canvas' || tag === 'video' || tag === 'iframe' || tag === 'embed' || tag === 'object') {
      const box = el.getBoundingClientRect();
      for (const name of ['src', 'srcdoc', 'data', 'poster', 'autoplay', 'controls']) twin.removeAttribute(name);
      let isSized = tag === 'canvas' || tag === 'iframe'; // by their attributes and the styles, so they still follow the page
      if (tag === 'canvas' && box.width) { try { const data = await drawnOn(el, 0.92); if (data) { twin.style.backgroundImage = `url("${data}")`; twin.style.backgroundSize = '100% 100%'; } } catch { /* drawn from another site's picture */ } }
      if (tag === 'video') {
        // A still of what is playing, or the picture that stands in for it.
        let still = null;
        try { const canvas = doc.createElement('canvas'); canvas.width = el.videoWidth; canvas.height = el.videoHeight; canvas.getContext('2d').drawImage(el, 0, 0); if (canvas.width) still = await drawnOn(canvas, 0.85); } catch { /* a video of another site */ }
        const poster = still || (el.poster && await asData(el.poster));
        if (poster) { twin.setAttribute('poster', poster); isSized = true; }
      }
      if (!isSized) { twin.style.width = px(box.width); twin.style.height = px(box.height); }
    }
    const style = twin.hasAttribute('style') && exact(twin.getAttribute('style'), twin.style);
    if (style && /url\(/.test(style)) twin.setAttribute('style', await withData(style, doc.baseURI));
  }));
  copy.querySelectorAll('script, noscript, style, link, base, meta, template').forEach((el) => el.remove());
  const head = copy.querySelector('head');
  for (const sheet of sheets) {
    if (!sheet) continue;
    const style = copyDoc.createElement('style');
    style.setAttribute('data-rk-sheet', sheet.name);
    if (sheet.media) style.media = sheet.media;
    style.textContent = sheet.css;
    head.append(style);
  }

  // Source maps turn a line of built code back into the line that was written.
  const maps = {};
  const slim = (map) => (map.sections ? { sections: map.sections.map((part) => ({ offset: part.offset, map: slim(part.map) })) } : { sources: map.sources, sourceRoot: map.sourceRoot, mappings: map.mappings });
  await Promise.all([...new Set(frames.map(([url]) => url))].filter((url) => /^https?:/.test(url)).slice(0, 500).map(async (url) => {
    try {
      const code = await (await fetch(url, { cache: 'force-cache' })).text(), ref = [...code.matchAll(/[#@]\s*sourceMappingURL=([^\s'"]+)/g)].at(-1)?.[1];
      if (!ref) return;
      const json = ref.startsWith('data:') ? new TextDecoder().decode(Uint8Array.from(atob(ref.split(',')[1]), (char) => char.charCodeAt(0))) : await (await fetch(new URL(ref, url))).text();
      maps[url] = slim(JSON.parse(json));
    } catch { /* the file name is still known */ }
  }));

  // Requests that failed before the click. The browser keeps their address and status, not their content.
  const failed = performance.getEntriesByType('resource').filter((entry) => entry.responseStatus >= 400).map((entry) => ({ url: entry.name, status: entry.responseStatus }));
  return { title: doc.title, url: location.origin + location.pathname, width: innerWidth, height: innerHeight, html: copy.outerHTML, frames, maps, failed, notes };
}

/** Opens RepoKit, waits until it is ready, and hands the copy over. Nothing goes through a server. */
export async function sendPage(home, collect) {
  const target = window.open(`${home}/#/ui-check`, '_blank');
  if (!target) { alert('RepoKit could not open a tab. Allow pop-ups for this page, then click the bookmark again.'); return; }
  const ready = new Promise((resolve) => {
    addEventListener('message', function listen(event) {
      if (event.source !== target || event.origin !== home || event.data?.repokit !== 'ready') return;
      removeEventListener('message', listen);
      resolve();
    });
  });
  let page;
  try { page = await collect(); } catch (error) { page = { error: String(error?.message || error) }; }
  await ready;
  target.postMessage({ repokit: 'page', page }, home);
}

/** The code to run in the page, for the console. */
export const collectorCode = (home) => `(${sendPage})(${JSON.stringify(home)}, ${collectPage})`;

/** The address of the bookmark. */
export const bookmarkAddress = (home) => `javascript:${encodeURIComponent(`void ${collectorCode(home)}`)}`;
