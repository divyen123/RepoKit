import { Archive, BookmarkPlus, Box, CodeXml, FolderOpen, Image, PenTool, Plus, Upload, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ACCEPT, newName, savedText, sizeText } from '../../core/assets/kinds.js';
import { defaultTools, openTool } from '../../core/assets/library/tuner.js';
import { downloadBlob } from '../../core/download.js';
import { useAssets } from '../../hooks/useAssets.js';
import { useMediaTest } from './workflow/useMediaTest.js';
import AssetPanel from './AssetPanel.jsx';
import Budget from './Budget.jsx';
import PictureStage from './PictureStage.jsx';
import Tuner from './Tuner.jsx';
import './asset-workbench.css';

const ComponentBuilder = lazy(() => import('./components/ComponentBuilder.jsx'));
const TestDialog = lazy(() => import('./workflow/TestDialog.jsx'));
const ModelStage = lazy(() => import('./ModelStage.jsx')), ICONS = { picture: Image, svg: PenTool, model: Box };

/** Files from a drop, also those inside of folders. Their contents are not read here. */
async function filesOf(dataTransfer) {
  const walk = async (entry, path) => {
    if (entry.isFile) { const file = await new Promise((done, fail) => { entry.file(done, fail); }); Object.defineProperty(file, 'path', { value: path + entry.name }); return [file]; }
    const reader = entry.createReader(), list = [];
    for (;;) { const next = await new Promise((done, fail) => { reader.readEntries(done, fail); }); if (!next.length) break; list.push(...next); }
    return (await Promise.all(list.filter(({ name }) => !/^(?:node_modules|\.git)$/.test(name)).map((child) => walk(child, `${path}${entry.name}/`)))).flat();
  };
  const loose = [...dataTransfer.files], entries = [...dataTransfer.items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  return entries.length ? (await Promise.all(entries.map((entry) => walk(entry, '')))).flat() : loose;
}

/** Optimise files, tune visual effects and build interactive UI components in the browser. */
export default function AssetWorkbenchSuite({ active }) {
  const [visited, setVisited] = useState(false), [exporting, setExporting] = useState(false);
  const [tools, setTools] = useState(defaultTools), [applying, setApplying] = useState(null);
  const [saving, setSaving] = useState(false), [saved, setSaved] = useState('');
  const [test, setTest] = useState(null);
  const { model, testAsset, error, pending } = useMediaTest(setTest);
  const changeTools = (patch) => setTools((all) => ({ ...all, ...patch }));
  function visit(next) {
    setVisited(true);
    setSaved('');
    setView(next);
  }
  function tune(kind, value) {
    changeTools({ tab: kind, ...(value && { [kind]: value }) });
    setView('tuner');
  }
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(''), 4000);
    return () => clearTimeout(timer);
  }, [saved]);
  const { assets, note, add, remove, change, shrink } = useAssets(), [view, setView] = useState('files'), [openId, setOpenId] = useState(null), [picture, setPicture] = useState(null), [isOver, setIsOver] = useState(false), [isExample, setIsExample] = useState(true), started = useRef(false), isOwn = useRef(false), files = useRef(null), folder = useRef(null);
  const take = useCallback(async (list) => { const id = await add(list); if (id) { setOpenId(id); setPicture(null); } }, [add]);
  useEffect(() => { if (!active || started.current) return; started.current = true; import('../../data/assetExamples.js').then(async ({ assetExamples }) => { const examples = await assetExamples(); if (!isOwn.current) await take(examples); }); }, [active, take]);
  const asset = assets.find(({ id }) => id === openId) || assets[0], models = assets.filter(({ kind, counts }) => kind === 'model' && counts), done = assets.filter(({ result }) => result), sum = (pick) => done.reduce((total, item) => total + pick(item), 0), inner = asset?.kind === 'model' && picture !== null ? asset.pictures?.find(({ index }) => index === picture) : null, innerNext = inner && asset.result?.results?.get(picture);
  const own = async (list) => { if (!list.length) return; isOwn.current = true; if (isExample) { setIsExample(false); assets.forEach(({ id }) => remove(id)); } await take(list); };
  async function saveAll() { const { default: JSZip } = await import('jszip'), zip = new JSZip(); for (const item of done) zip.file(item.path.replace(/[^/]+$/, newName(item)), item.result.blob); downloadBlob('lighter.zip', await zip.generateAsync({ type: 'blob' })); }

  return (
    <div className="rk-fe-module rk-assets" data-over={isOver || undefined} onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.stopPropagation(); setIsOver(true); } }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setIsOver(false); }} onDrop={async (event) => { event.preventDefault(); event.stopPropagation(); setIsOver(false); const { dataTransfer } = event; setView('files'); await own(await filesOf(dataTransfer)); }}>
      <header className="rk-module-header rk-fe-bar">
        <div className="rk-dna-segment" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'files'} onClick={() => setView('files')}>Files</button>
          <button type="button" aria-pressed={view === 'tuner'} onClick={() => setView('tuner')}>Tuner</button>
          <button type="button" aria-pressed={view === 'components'} onClick={() => visit('components')}>Components</button>
          <button type="button" aria-pressed={view === 'tokens'} onClick={() => visit('tokens')}>Tokens</button>
          <button type="button" aria-pressed={view === 'library'} onClick={() => visit('library')}>My Library</button>
        </div>
        {view === 'files' ? <div className="rk-fe-tools">
          <button type="button" className="rk-dna-button" onClick={() => files.current.click()}><Upload aria-hidden="true" /> Open files</button><button type="button" className="rk-dna-button" onClick={() => folder.current.click()}><FolderOpen aria-hidden="true" /> Open a folder</button>
          <button type="button" className="rk-dna-button" disabled={!done.length} onClick={saveAll}><Archive aria-hidden="true" /> Save all</button>
          <input ref={files} type="file" multiple accept={`${ACCEPT},.bin,.ktx2`} hidden onChange={(event) => { own([...event.target.files]); event.target.value = ''; }} /><input ref={folder} type="file" webkitdirectory="" hidden onChange={(event) => { own([...event.target.files]); event.target.value = ''; }} />
        </div> : view === 'library' ? (
          <button type="button" className="rk-dna-button" onClick={() => visit('components')}><Plus aria-hidden="true" /> Browse components</button>
        ) : <div className="rk-fe-tools">
          {saved && <span className="rk-fe-hint" role="status">Saved {saved}</span>}
          <button type="button" className="rk-dna-button" onClick={() => { setVisited(true); setSaving(true); }}>
            <BookmarkPlus aria-hidden="true" /> Save to library
          </button>
          {view !== 'tuner' && <button type="button" className="rk-cta rk-ws-btn" onClick={() => setExporting(true)}><CodeXml aria-hidden="true" /> Code &amp; export</button>}
        </div>}
      </header>
      {test && <Suspense fallback={<p role="status">Opening responsive test…</p>}>
        <TestDialog test={test} active={active} close={() => { test.release?.(); setTest(null); }} />
      </Suspense>}
      {view === 'files' && isExample && <div className="rk-fe-notice"><p>These are example files. Drop your own pictures, SVG files or 3D models here. Nothing leaves your browser.</p></div>}
      {note && <div className="rk-fe-notice" role="alert"><p>{note}</p></div>}
      <Tuner shown={view === 'tuner'} active={active} tools={tools} change={changeTools}
        apply={(value) => { setVisited(true); setApplying({ kind: tools.tab, value }); }} />
      {visited && <Suspense fallback={<p role="status">Opening components…</p>}>
        <ComponentBuilder view={view} visit={visit} active={active} exporting={exporting} close={() => setExporting(false)} test={setTest}
          saving={saving} closeSave={(name) => { setSaving(false); setSaved(name || ''); }}
          tools={tools} restoreTool={(item) => setTools((all) => openTool(all, item))}
          tune={tune} applying={applying} finish={(applied) => { setApplying(null); if (applied) setView('components'); }} />
      </Suspense>}
      {view === 'files' && (
        <div className="rk-assets-body">
          <nav aria-label="Files" className="rk-scroll">
            <ul>{assets.map((item) => { const Icon = ICONS[item.kind]; return <li key={item.id}><button type="button" aria-current={item === asset || undefined} title={item.path} onClick={() => { setOpenId(item.id); setPicture(null); }}><Icon aria-hidden="true" /><span><b>{item.name}</b><small>{item.step === 'reading' ? 'opening…' : item.step === 'broken' ? 'can’t be opened' : item.result ? `${sizeText(item.size)} to ${sizeText(item.result.size)}` : sizeText(item.size)}</small></span></button><button type="button" className="rk-ws-icon-btn" aria-label={`Remove ${item.name}`} onClick={() => remove(item.id)}><X aria-hidden="true" /></button></li>; })}</ul>
            {!assets.length && <p className="rk-fe-hint">Drop files or a folder here.</p>}
            {done.length > 1 && <p className="rk-assets-sum">All together <b>{sizeText(sum(({ size }) => size))} to {sizeText(sum(({ result }) => result.size))}</b> {savedText(sum(({ size }) => size), sum(({ result }) => result.size))}</p>}
          </nav>
          <main>
            {asset?.step === 'reading' || !asset ? <p className="rk-fe-hint">{asset ? 'Opening the file…' : 'Nothing is open.'}</p>
              : inner ? <PictureStage key={`${asset.id} ${picture}`} label={inner.name} before={addressOf(inner)} after={innerNext?.url} width={inner.width || 1} height={inner.height || 1} damage={innerNext && { ...innerNext.damage, width: innerNext.width }} />
              : asset.kind === 'model' ? asset.bytes && <Suspense fallback={<p className="rk-fe-hint" role="status">Opening the 3D view…</p>}><ModelStage ref={model} key={asset.id} name={asset.name} before={asset.bytes} after={asset.result?.bytes} /></Suspense>
                  : asset.url && <PictureStage key={asset.id} label={asset.name} before={asset.url} after={asset.result?.url} width={asset.width} height={asset.height} damage={asset.result?.damage && { ...asset.result.damage, width: asset.kind === 'svg' ? Math.round(asset.width * 512 / Math.max(asset.width, asset.height)) : asset.result.width }} isDrawing={asset.kind === 'svg'} />}
          </main>
          <aside aria-label="About this file" className="rk-scroll">
            {asset && <AssetPanel key={asset.id} asset={asset} picture={picture} onPicture={setPicture} onSettings={(settings) => shrink(asset, settings)} />}
            {asset?.result && !inner && <>
              <button type="button" className="rk-dna-button" disabled={pending || asset.step !== 'ready'} onClick={() => testAsset(asset)}>
                {pending ? 'Preparing preview…' : 'Test & use in a page'}
              </button>
              {error?.id === asset.id && <p role="alert">{error.text}</p>}
            </>}
            {models.length > 0 && <Budget models={models} onTimes={(id, times) => change(id, { times })} />}
          </aside>
        </div>
      )}
    </div>
  );
}

const URLS = new WeakMap();
/** An address for a picture inside of a model. It goes away together with the picture. */
function addressOf(picture) { if (!URLS.has(picture.bytes)) URLS.set(picture.bytes, URL.createObjectURL(new Blob([picture.bytes], { type: picture.type }))); return URLS.get(picture.bytes); }
