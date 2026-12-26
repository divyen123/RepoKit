// The code inside the bookmark. It runs in the developer's own page, so each function has to stand on its own:
// no imports and nothing from outside its braces. Changing it only reaches people who add the bookmark again.

/** Copies the open page: its elements, styles, fonts and pictures, and the code line behind each element. */
export async function collectPage() {
  const doc = document, root = doc.documentElement, notes = { missing: [], shadow: 0 };
  const LARGEST = 4_000_000, cache = new Map();
  let budget = 30_000_000;
  const asData = (url) => {
    if (!cache.has(url)) {
      cache.set(url, (async () => {
        const reply = await fetch(url), blob = await reply.blob();
        if (!reply.ok || blob.size > LARGEST || blob.size > budget) throw new Error('left out');
        budget -= blob.size;
        return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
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
  const cssOf = async (rules, base) => {
    const parts = [];
    for (const rule of rules) {
      if (rule.type === 5 && !isUsedFont(rule)) continue;
      if (rule.type !== 3) { parts.push(rule.type === 5 || /url\(/.test(rule.cssText) ? await withData(rule.cssText, base) : rule.cssText); continue; }
      let inner;
      try { inner = await cssOf(rule.styleSheet.cssRules, rule.styleSheet.href || base); } catch { notes.missing.push(rule.href); continue; }
      if (rule.supportsText) inner = `@supports ${rule.supportsText}{${inner}}`;
      if (rule.layerName !== null && rule.layerName !== undefined) inner = `@layer ${rule.layerName}{${inner}}`;
      parts.push(rule.media.mediaText ? `@media ${rule.media.mediaText}{${inner}}` : inner);
    }
    return parts.join('\n');
  };
  const sheets = await Promise.all([...doc.styleSheets, ...doc.adoptedStyleSheets].filter((sheet) => !sheet.disabled).map(async (sheet) => {
    const owner = sheet.ownerNode, name = owner?.dataset?.viteDevId || sheet.href || '', base = sheet.href || doc.baseURI;
    let css;
    try { css = await cssOf(sheet.cssRules, base); } catch {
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

  // The copy is made in an empty document, so nothing in it runs or loads.
  const copyDoc = doc.implementation.createHTMLDocument(''), copy = copyDoc.importNode(root, true);
  const live = [root, ...root.querySelectorAll('*')], twins = [copy, ...copy.querySelectorAll('*')];
  const px = (value) => `${Math.round(value)}px`;
  await Promise.all(live.map(async (el, i) => {
    const twin = twins[i], tag = el.localName;
    twin.setAttribute('data-rk', i);
    const place = placeOf(el);
    if (place?.text) twin.setAttribute('data-rk-src', place.text);
    else if (place) twin.setAttribute('data-rk-at', place.id);
    for (const { name } of [...twin.attributes]) if (/^on/i.test(name) || name === 'autofocus' || name === 'nonce') twin.removeAttribute(name);
    if (el.scrollTop || el.scrollLeft) twin.setAttribute('data-rk-scroll', `${Math.round(el.scrollTop)},${Math.round(el.scrollLeft)}`);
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
      if (el.currentSrc && !el.currentSrc.startsWith('data:')) twin.setAttribute('data-rk-file', el.currentSrc.split('?')[0]);
    } else if (tag === 'source') twin.removeAttribute('srcset');
    else if (tag === 'canvas' || tag === 'video' || tag === 'iframe' || tag === 'embed' || tag === 'object') {
      const box = el.getBoundingClientRect();
      for (const name of ['src', 'srcdoc', 'data', 'poster', 'autoplay']) twin.removeAttribute(name);
      twin.style.width = px(box.width); twin.style.height = px(box.height);
      if (tag === 'canvas') { try { twin.style.backgroundImage = `url("${el.toDataURL()}")`; twin.style.backgroundSize = '100% 100%'; } catch { /* drawn from another site's picture */ } }
    }
    const style = twin.getAttribute('style');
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
