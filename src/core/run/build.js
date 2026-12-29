import { applyCuts } from '../page/files.js';
import { markHtml, startTags } from '../page/html.js';
import { giveAddress } from './address.js';
import { ASSET, classWords, isTailwindCss, joinCss, mapUrls } from './css.js';
import { addNotes, createGraph, createNotes, isUrl } from './graph.js';
import { createReader } from './modules.js';
import { createResolver, looseJson, readAliases } from './resolve.js';

// Turns a page of a project into something RepoKit can run in a frame of its own: one HTML text, the modules its scripts need, and the
// pictures and fonts it asks for. Packages come from the project's own node_modules folder.

const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''), join = (...parts) => parts.filter(Boolean).join('/');
const plain = (href) => { const name = href.split(/[?#]/)[0]; try { return decodeURI(name); } catch { return name; } };
const isFixed = (href) => !href || /^(?:data|blob|about|javascript|mailto|tel):|^#/i.test(href);
const safe = (code, tag) => code.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`);
/** Counters of visitors. Looking at your own page in RepoKit is not a visit. */
export const COUNTERS = /(?:googletagmanager|google-analytics|googlesyndication|doubleclick|connect\.facebook|hotjar|clarity\.ms|segment\.(?:com|io)|mixpanel|plausible\.io|posthog|fullstory|hs-scripts|cloudflareinsights|static\.cloudflare)/;
const MEDIA = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp|mp4|webm|ogv|mov|mp3|wav|ogg|m4a|woff2?|ttf|otf|eot|glb|gltf|bin|ktx2|hdr|exr|obj|mtl|stl|fbx|json|txt|csv|vtt|wasm|webmanifest|pdf)$/i;
const PRIVATE = /(?:^|\/)(?:\.[^/]*|node_modules|package(?:-lock)?\.json|tsconfig[\w.]*\.json|jsconfig\.json|composer\.json|components\.json)(?:\/|$)/;

/** Folders with the finished site. Everything a page in there asks for is in there too. */
export const BUILT = /^((?:.*\/)?(?:dist|build|out|_site|www|\.output\/public|storybook-static))\/(?:.*\/)?[^/]+$/;
/** The folder that is the top of the site: a finished one, the one with package.json, or the highest one that has an index.html. */
export async function siteRoot(disk, path) {
  const built = path.match(BUILT)?.[1];
  if (built && !path.includes('node_modules/')) return built;
  const folders = [folderOf(path)];
  while (folders.at(-1)) folders.push(folderOf(folders.at(-1)));
  for (const folder of folders) if (await disk.isFile(join(folder, 'package.json'))) return folder;
  let root = folders[0];
  for (const folder of folders) if (await disk.isFile(join(folder, 'index.html'))) root = folder;
  return root;
}
/**
 * Prepares pages of one project. `disk` reads it (see disk.js), and `load(url)` reads a stylesheet or script from the internet, or gives
 * null. Everything that was prepared is kept, so the next page of the same project opens faster.
 */
export async function createSite({ disk, path, load = () => null, entry = null, runApp = false }) {
  const root = await siteRoot(disk, path), inRoot = (name) => join(root, name);
  const read = async (name) => ((await disk.isFile(name)) ? disk.text(name) : '');
  const manifest = looseJson(await read(inRoot('package.json'))), wanted = { ...manifest?.peerDependencies, ...manifest?.devDependencies, ...manifest?.dependencies };
  const tsconfig = looseJson(await read(inRoot('tsconfig.json')))?.compilerOptions || {}, aliases = await readAliases(disk, root), find = createResolver({ disk, root, aliases });
  const isReactScripts = 'react-scripts' in wanted, isOwnName = (name) => aliases.some(([alias]) => name === alias || name.startsWith(alias.endsWith('/') ? alias : `${alias}/`));
  const env = { MODE: 'production', PROD: true, DEV: false, SSR: false, BASE_URL: '/', NODE_ENV: 'production', PUBLIC_URL: '' };
  if (runApp) for (const name of ['.env', '.env.local', '.env.development', '.env.production']) Object.assign(env, await disk.publicEnv(inRoot(name)));

  const styles = new Map(), extra = new Map(), sentTo = new Map();
  const assetFor = (notes) => (file) => { notes.assets.add(file); return ASSET + encodeURI(file); };
  function lost(name, from, notes) {
    // Packages look for others that may be there or not, and a finished site brings all it needs. What is really needed stops the page, and then that is what people hear.
    if (from.includes('node_modules/') || BUILT.test(from)) return;
    if (/^[./]/.test(name) || isUrl(from) || isUrl(name)) { notes.missing.add(name); return; }
    const own = name.match(/^(?:@[^/]+\/)?[^/]+/)[0];
    if (/\.\w+$/.test(name) && own === name && !(own in wanted)) notes.missing.add(name); else notes.packages.set(own, wanted[own] || '');
  }
  /** A file that a page or a stylesheet names: next to it, in `public`, or from the top. */
  async function linked(href, from) {
    const name = plain(href);
    if (!name || isUrl(href) || /^[a-z][\w+.-]*:/i.test(href)) return null;
    const near = name.startsWith('/') ? inRoot(name.slice(1)) : decodeURI(new URL(encodeURI(name), `x://y/${encodeURI(from)}`).pathname.slice(1)), short = name.replace(/^\.?\/+/, '');
    for (const option of [near, inRoot(`public/${short}`), short, inRoot(`static/${short}`)]) if (await disk.isFile(option)) return option;
    return null;
  }

  /** A stylesheet with everything it imports, ready for the page: { css, isTailwind, notes }. */
  function styleOf(file, text) {
    const key = text === undefined ? file : `${file}\n${text}`;
    if (!styles.has(key)) {
      styles.set(key, (async () => {
        const found = new Map(), own = text ?? await disk.text(file), notes = createNotes(), asset = assetFor(notes);
        const collect = async (css, from) => { const hrefs = new Set(); mapUrls(css, (href) => { if (!isUrl(href)) hrefs.add(href); return null; }); await Promise.all([...hrefs].map(async (href) => { found.set(`${from}\n${href}`, await linked(href, from) || await find(href.replace(/^~/, ''), from)); })); };
        const cssFile = async (href, from) => { const name = href.replace(/^~/, ''); return await linked(href, from) || await linked(`${href}.css`, from) || await cssOfPackage(disk, name, from) || await find(name, from); };
        await collect(own, file);
        const css = await joinCss({
          css: own, from: file, load, find: cssFile, keep: (href) => /^tailwindcss(?:\/|$)/.test(href),
          read: async (name) => { const inner = await disk.text(name); await collect(inner, name); return inner; },
          onMissing: (href) => lost(href, file, notes),
          asset: (href, from) => { const at = found.get(`${from}\n${href}`); if (!at) { notes.missing.add(href); return 'data:,'; } return asset(at) + (href.match(/#.*$/)?.[0] || ''); },
        });
        return { css, notes, isTailwind: isTailwindCss(css) || ('tailwindcss' in wanted && /@apply\b|@theme\b/.test(css)) };
      })());
    }
    return styles.get(key);
  }

  const importMap = {};
  const mapped = (name, from) => {
    // Tailwind 3 reads one file of its own from the disk.
    if (/^(?:node:)?(?:fs|path)$/.test(name) && /node_modules\/tailwindcss\//.test(from)) return `rk:${name.replace('node:', '')}`;
    const key = name in importMap ? name : Object.keys(importMap).filter((one) => one.endsWith('/') && name.startsWith(one)).sort((a, b) => b.length - a.length)[0];
    return key ? importMap[key] + name.slice(key.length) : null;
  };
  const jsxImportSource = tsconfig.jsxImportSource || ('preact' in wanted && !('react' in wanted) ? 'preact' : undefined);
  const graph = createGraph({ disk, find, mapped, lost, read: createReader({ disk, find, extra, styleOf, assetFor, load, root, isReactScripts, jsxImportSource, isOwnName }) });

  /** The code of Tailwind that fits this project, with its settings and plugins. Null without Tailwind. Adds the classes that packages use to `words`. */
  async function tailwind(words) {
    const sheets = await Promise.all([...styles].map(async ([key, style]) => [key.split('\n')[0], await style])), own = sheets.filter(([, one]) => one.isTailwind);
    if (!own.length) return null;
    const css = own.map(([, one]) => one.css).join('\n'), version = looseJson(await read(inRoot('node_modules/tailwindcss/package.json')))?.version || (await find('tailwindcss/package.json', path) ? looseJson(await disk.text(await find('tailwindcss/package.json', path)))?.version : '') || '';
    const isThree = /^3/.test(version || (wanted.tailwindcss || '').replace(/^[^\d]*/, '')) || (!version && /@tailwind\s+base/.test(css));
    let config = css.match(/@config\s+["']([^"']+)["']/)?.[1] || null;
    for (const end of ['js', 'ts', 'cjs', 'mjs']) if (isThree && !config && await disk.isFile(inRoot(`tailwind.config.${end}`))) config = `/${inRoot(`tailwind.config.${end}`)}`;
    // Packages whose classes the project asks for by name.
    const asks = css + (isThree && config?.startsWith('/') ? await disk.text(config.slice(1)) : '');
    for (const [, name] of asks.matchAll(/node_modules\/((?:@[\w.-]+\/)?[\w.-]+)/g)) for (const file of (await disk.under(inRoot(`node_modules/${name}`), 600)).filter((one) => /\.(?:[cm]?js|html)$/.test(one))) classWords(await disk.text(file), words);
    const add = (code) => { const id = `rk:tailwind ${ids.join(' ')}`; extra.set(id, { code, from: own[0][0] }); return id; }, ids = [...new Set([...css.matchAll(/@(?:plugin|config)\s+["']([^"']+)["']/g)].map(([, id]) => id))];
    if (isThree) {
      const preflight = await find('tailwindcss/lib/css/preflight.css', path);
      extra.set('rk:fs', { code: `module.exports = { readFileSync: () => ${JSON.stringify(preflight ? await disk.text(preflight) : '')}, existsSync: () => false };`, from: path });
      extra.set('rk:path', { code: 'const join = (...parts) => parts.join("/"); module.exports = { join, resolve: join, dirname: (name) => name, relative: (_, to) => to, sep: "/" };', from: path });
      return { version: 3, words: [...words], module: add(`const pick = (one) => (one && one.default) || one, postcss = pick(require('postcss')), run = pick(require('tailwindcss/lib/processTailwindFeatures.js')), config = pick(require('tailwindcss/lib/public/resolve-config.js'))({ ...pick(${config ? `require(${JSON.stringify(config)})` : '{}'}), content: [] });
module.exports = (words) => async (css) => (await postcss([run((how) => () => how.createContext(config, [{ content: words.join('\\n'), extension: 'html' }]))]).process(css, { from: undefined })).css;`) };
    }
    return { version: 4, words: [...words], module: ids.length ? add(`module.exports = { ${ids.map((id) => `${JSON.stringify(id)}: require(${JSON.stringify(id)})`).join(', ')} };`) : null };
  }

  /** Files that a script may ask for while the page runs: everything in `public`, and pictures, fonts and data from the other folders. */
  async function shared(assets, isApp) {
    const files = new Set(assets), open = inRoot('public/');
    for (const file of [...await disk.under(inRoot('public')), ...await disk.under(root)]) if (files.size < 1500 && !PRIVATE.test(file) && (file.startsWith(open) || (MEDIA.test(file) && !(isApp && /\.(?:json|txt|csv)$/i.test(file))))) files.add(file);
    return [...files];
  }

  /** One page of the project. `run` names the frame it is for, so that `more` knows what that frame has. */
  async function open(page, run = 0) {
    const notes = createNotes(), { missing, words } = notes, asset = assetFor(notes), sent = new Map();
    if (runApp) sentTo.set(run, { sent, words });
    const source = await disk.text(page), html = markHtml(source, page).replace(/%([A-Z][A-Z0-9_]*)%/g, (whole, name) => (name in env ? String(env[name]) : whole)), cuts = [], entries = [], late = [], jobs = [];
    const base = startTags(html).find((tag) => tag.name === 'base')?.attrs.find((one) => one.name === 'href')?.value, from = base && !isUrl(base) ? join(root, `${base.replace(/^\/|[^/]*$/g, '')}x`) : page;
    const low = html.toLowerCase();
    let hasScript = isReactScripts, usesTailwind = false;
    for (const tag of startTags(html)) {
      const attr = (name) => tag.attrs.find((one) => one.name === name), value = (name) => attr(name)?.value || '', isText = tag.name === 'script' || tag.name === 'style', end = isText ? low.indexOf(`</${tag.name}`, tag.end) : tag.end, body = isText ? html.slice(tag.end, end < 0 ? html.length : end) : '', all = end < 0 ? html.length : isText ? html.indexOf('>', end) + 1 : end;
      if (tag.name === 'script') {
        const type = value('type').toLowerCase(), src = value('src');
        if (COUNTERS.test(src)) { cuts.push([tag.start, all || html.length, '']); continue; }
        if (!runApp || isUrl(src)) {
          if (!/^application\/(?:ld\+)?json$/.test(type)) hasScript = true;
          if (isUrl(src)) missing.add(src);
          cuts.push([tag.start, all || html.length, '']);
          continue;
        }
        if (type === 'importmap') { for (const [name, to] of Object.entries(looseJson(body)?.imports || {})) importMap[name] = isUrl(to) ? to : await linked(to, from) || `${join(root, plain(to).replace(/^\.?\/+/, ''))}`; cuts.push([tag.start, all, '']); continue; }
        if (/^application\/(?:ld\+)?json$/.test(type) || type === 'speculationrules') continue;
        if (attr('nomodule') || (!src && COUNTERS.test(body) && /createElement|gtag|dataLayer/.test(body))) { cuts.push([tag.start, all, '']); continue; }
        hasScript = true;
        if (type === 'module') {
          cuts.push([tag.start, all, '']);
          const file = src ? await linked(src, from) : null;
          if (file) entries.push(file);
          else if (src) missing.add(src);
          else if (body.trim() && !/RefreshRuntime|@vite\/client/.test(body)) { const id = `rk:page${extra.size}`; extra.set(id, { code: body, from }); entries.push(id); }
          continue;
        }
        const file = src ? await linked(src, from) : null;
        if (src && !file) { missing.add(src); cuts.push([tag.start, all, '']); continue; }
        const code = file ? await disk.text(file) : body;
        classWords(code, words);
        const text = `<script${type ? ` type="${type}"` : ''}>${safe(type && !/javascript/.test(type) ? code : giveAddress(code), 'script')}</script>`;
        // Scripts that wait for the page come after it, in their order.
        if (src && attr('defer') && !attr('async')) { late.push(text); cuts.push([tag.start, all, '']); } else if (file || text !== html.slice(tag.start, all)) cuts.push([tag.start, all, text]);
      } else if (tag.name === 'link') {
        const rel = value('rel').toLowerCase(), href = value('href'), media = value('media'), isLater = /preload/.test(rel) && value('as') === 'style';
        if (!/\bstylesheet\b/.test(rel) && !isLater) { if (/icon|manifest|preload|prefetch|preconnect|canonical|alternate/.test(rel)) cuts.push([tag.start, tag.end, '']); continue; }
        const mark = (name, isTailwind) => ` data-rk-sheet="${name.replace(/"/g, '%22')}" data-vite-dev-id="${name.replace(/"/g, '%22')}"${isTailwind ? ' data-rk-tailwind' : ''}${media && !(media === 'print' && attr('onload')) ? ` media="${media}"` : ''}`;
        jobs.push((async () => {
          if (isUrl(href)) {
            const url = new URL(href, 'https://x/').href, css = await load(url);
            if (css === null) { missing.add(href); cuts.push([tag.start, tag.end, '']); }
            else cuts.push([tag.start, tag.end, `<style${mark(url)}>${safe(await joinCss({ css, from: url, load, find: () => null, read: () => '', asset: () => null }), 'style')}</style>`]);
            return;
          }
          const file = await linked(href, from);
          if (!file) { missing.add(href); cuts.push([tag.start, tag.end, '']); return; }
          const { css, isTailwind, notes: found } = await styleOf(file);
          addNotes(notes, found);
          usesTailwind ||= isTailwind;
          cuts.push([tag.start, tag.end, `<style${mark(file, isTailwind)}>${safe(css, 'style')}</style>`]);
        })());
      } else if (tag.name === 'style') {
        jobs.push((async () => { const { css, isTailwind, notes: found } = await styleOf(page, body); addNotes(notes, found); usesTailwind ||= isTailwind; cuts.push([tag.nameEnd, tag.nameEnd, ` data-rk-sheet="${page}" data-vite-dev-id="${page}"${isTailwind ? ' data-rk-tailwind' : ''}`], [tag.end, tag.end + body.length, safe(css, 'style')]); })());
      } else if (tag.name === 'base' || (tag.name === 'meta' && value('http-equiv'))) cuts.push([tag.start, tag.end, '']);
      else {
        for (const { name, value: href, start, end: stop } of tag.attrs) {
          if (!runApp && (/^on/.test(name) || name === 'srcdoc' || /^\s*javascript:/i.test(href))) {
            hasScript = true;
            cuts.push([start, stop, '']);
          } else if (/^(?:src|poster|data|xlink:href)$/.test(name) || (name === 'href' && /^(?:image|use)$/.test(tag.name))) {
            if (isFixed(href)) continue;
            if (isUrl(href)) { missing.add(href); cuts.push([start, stop, '']); continue; }
            jobs.push((async () => { const file = tag.name === 'iframe' ? null : await linked(href, from); if (file) cuts.push([start, stop, `${name}="${asset(file)}${href.match(/#.*$/)?.[0] || ''}"`]); else { if (tag.name !== 'iframe') missing.add(href); cuts.push([start, stop, `data-rk-lost="${href.replace(/"/g, '&quot;')}"`]); } })());
          } else if (name === 'srcset') {
            jobs.push((async () => { const parts = await Promise.all(href.split(/,\s+/).map(async (part) => { const [url, ...size] = part.trim().split(/\s+/), file = isFixed(url) ? null : await linked(url, from); if (!file && !isFixed(url)) { missing.add(url); return ''; } return [file ? asset(file) : url, ...size].join(' '); })); cuts.push([start, stop, `srcset="${parts.filter(Boolean).join(', ')}"`]); })());
          } else if (name === 'loading' || name === 'onload') { if (name === 'loading' || tag.name === 'link') cuts.push([start, stop, '']); } else if (/^on/.test(name)) { hasScript = true; const code = href.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), next = giveAddress(code); if (next !== code) cuts.push([start, stop, `${name}="${next.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`]); } else if (name === 'style' && /url\(/.test(href)) {
            jobs.push((async () => { const css = href.replace(/&quot;/g, "'"), found = new Map(); mapUrls(css, (one) => { found.set(one, null); return null; }); for (const one of found.keys()) { const file = isUrl(one) ? null : await linked(one, from); if (file) found.set(one, asset(file)); else { missing.add(one); found.set(one, 'data:,'); } } cuts.push([start, stop, `style="${mapUrls(css, (one) => found.get(one)).replace(/"/g, "'")}"`]); })());
          }
        }
      }
    }
    await Promise.all(jobs);
    if (!runApp) {
      // Return only inert markup and local styles. Do not resolve modules or read their code.
      return {
        path: page, html: applyCuts(html, cuts), title: source.match(/<title[^>]*>([^<]*)/i)?.[1].trim() || page,
        needsRun: hasScript || usesTailwind,
        missing: [...missing], assets: [...notes.assets],
      };
    }
    if (entry) entries.push(...await entry({ disk, root, find, extra }));
    if (isReactScripts && !entries.length) { const main = await find('/src/index', page); if (main) { entries.push(main); hasScript = true; } }
    classWords(html, words);
    const { modules, notes: inside } = await graph.load(entries, sent);
    addNotes(notes, inside);
    const wind = await tailwind(words);
    if (wind?.module) modules.push(...(await graph.load([wind.module], sent)).modules);
    const text = applyCuts(html, cuts), close = text.toLowerCase().lastIndexOf('</body'), tail = `${late.join('')}${entries.length ? '<script>__rk.start()</script>' : ''}`;
    const path0 = page.slice(root ? root.length + 1 : 0).replace(/(?:^|\/)index\.html$/, '');
    return {
      path: page, root, address: `/${isReactScripts || entries.some((id) => !id.startsWith('rk:')) ? path0.replace(/^public\/?/, '') : path0}`, html: close < 0 ? text + tail : text.slice(0, close) + tail + text.slice(close), title: source.match(/<title[^>]*>([^<]*)/i)?.[1].trim() || page,
      needsRun: hasScript || Boolean(wind), entries, modules, env, tailwind: wind, assets: await shared(notes.assets, entries.length > 0),
      missing: [...missing], packages: [...notes.packages].map(([name, version]) => ({ name, version })), unsupported: [...notes.unsupported], problems: [...notes.problems],
    };
  }

  /** What a running page asks for later: the modules behind `name`, as seen from `from`, and classes that Tailwind has not seen yet. */
  async function more(name, from, run = 0) {
    const { sent, words } = sentTo.get(run), id = await graph.resolve(name, from), { modules, notes } = await graph.load([id], sent), fresh = [...notes.words].filter((word) => !words.has(word));
    for (const word of fresh) words.add(word);
    return { id, modules, words: fresh, assets: [...notes.assets] };
  }
  return { root, open, more, wanted };
}

/** The stylesheet that a package offers under a name. */
async function cssOfPackage(disk, name, from) {
  const [, own, part] = name.match(/^((?:@[^/]+\/)?[^./][^/]*)(?:\/(.*))?$/) || [];
  if (!own) return null;
  for (let folder = folderOf(from); ; folder = folderOf(folder)) {
    const home = join(folder, 'node_modules', own);
    if (await disk.isFolder(home)) {
      const json = (await disk.isFile(`${home}/package.json`)) ? looseJson(await disk.text(`${home}/package.json`)) : null, pick = (value) => (typeof value === 'string' ? value : value && (pick(value.style) || pick(value.default)));
      for (const option of [pick(json?.exports?.[part ? `./${part}` : '.']), part, !part && json?.style, !part && 'index.css'].filter(Boolean)) for (const end of ['', '.css']) { const file = `${home}/${option.replace(/^\.\//, '')}${end}`; if (/\.css$/.test(file) && await disk.isFile(file)) return file; }
    }
    if (!folder) return null;
  }
}
