import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';
import { damageText, LOOKS_CLOSE, LOOKS_SAME } from '../../core/assets/damage.js';
import { newName, savedText, sizeText } from '../../core/assets/kinds.js';
import { asComponent } from '../../core/assets/svg.js';
import { copyToClipboard, downloadBlob } from '../../core/download.js';
import { memoryOf } from '../../hooks/useAssets.js';

const FORMATS = [['image/webp', 'WebP'], ['image/avif', 'AVIF'], ['image/jpeg', 'JPEG'], ['image/png', 'PNG']];

function codeOf(asset) {
  const { kind, result, name } = asset;
  if (kind === 'svg') return ['Copy as React', asComponent(result.text, name)];
  if (kind === 'model') return ['Copy for Three.js', `import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';\n\nconst { scene: model } = await new GLTFLoader().loadAsync('/${newName(asset)}');\nscene.add(model);\n`];
  return ['Copy as React', `<img src="/${newName(asset)}" width={${result.width}} height={${result.height}} alt="" loading="lazy" decoding="async" className="h-auto w-full" />\n`];
}

/** What was found in one file, how it is made smaller, and the way out. */
export default function AssetPanel({ asset, onSettings, onPicture, picture }) {
  const [copied, setCopied] = useState(''), { kind, settings, result, counts, pictures, step, progress, error } = asset, set = (next) => onSettings({ ...settings, ...next }), score = result?.damage?.worst.score;
  if (step === 'reading') return <p className="rk-fe-hint" role="status">Opening the file…</p>;
  if (step === 'broken') return <p className="rk-asset-error" role="alert">{error}</p>;
  const [label, code] = result ? codeOf(asset) : [];
  return (
    <div className="rk-asset">
      <h3>{asset.name}</h3>
      <div className="rk-asset-sizes" role="status">
        <b>{sizeText(asset.size)}</b>{result && <><span>becomes</span><b>{sizeText(result.size)}</b><em data-good={result.size < asset.size || undefined}>{savedText(asset.size, result.size)}</em></>}
        {step === 'working' && <span>{progress || 'Working…'}</span>}
      </div>
      {error && <p className="rk-asset-error" role="alert">{error}</p>}
      {score !== undefined && <p className="rk-asset-damage" data-tone={score >= LOOKS_SAME ? 'right' : score >= LOOKS_CLOSE ? 'close' : 'wrong'}><b>{damageText(score)}.</b> The worst place is {(score * 100).toFixed(1)}% like the original{kind === 'model' ? ', in the worst picture of the model' : ''}.</p>}

      {kind === 'svg' ? (
        <fieldset><legend>Digits after the point</legend><div className="rk-asset-range"><button type="button" className="rk-dna-button" aria-pressed={settings.digits === 'auto'} onClick={() => set({ digits: settings.digits === 'auto' ? result?.digits ?? 2 : 'auto' })}>As few as it needs</button><input type="range" min="0" max="5" value={settings.digits === 'auto' ? result?.digits ?? 2 : settings.digits} aria-label="Digits after the point" onChange={(event) => set({ digits: Number(event.target.value) })} /><output>{settings.digits === 'auto' ? result?.digits ?? '' : settings.digits}</output></div></fieldset>
      ) : (
        <>
          <fieldset><legend>{kind === 'model' ? 'Pictures in the model become' : 'Format'}</legend><div className="rk-dna-segment">{FORMATS.filter(([type]) => kind === 'picture' || type !== 'image/avif').map(([type, name]) => <button key={type} type="button" aria-pressed={settings.type === type} onClick={() => set({ type })}>{name}</button>)}</div></fieldset>
          {settings.type !== 'image/png' && <fieldset><legend>Quality</legend><div className="rk-asset-range"><button type="button" className="rk-dna-button" aria-pressed={settings.quality === 'auto'} onClick={() => set({ quality: settings.quality === 'auto' ? result?.quality || 80 : 'auto' })}>As small as it can be</button><input type="range" min="1" max="100" value={settings.quality === 'auto' ? result?.quality || 80 : settings.quality} aria-label="Quality" onChange={(event) => set({ quality: Number(event.target.value) })} /><output>{settings.quality === 'auto' ? result?.quality || '' : settings.quality}</output></div></fieldset>}
          <fieldset><legend>Longest side</legend><div className="rk-dna-segment">{[512, 1024, 2048, 4096].map((side) => <button key={side} type="button" aria-pressed={settings.longest === side} onClick={() => set({ longest: side })}>{side}</button>)}</div></fieldset>
        </>
      )}

      {result && <div className="rk-asset-out"><button type="button" className="rk-cta rk-ws-btn" onClick={() => downloadBlob(newName(asset), result.blob)}><Download aria-hidden="true" /> Save {newName(asset)}</button><button type="button" className="rk-dna-button" onClick={async () => { setCopied((await copyToClipboard(code)).ok ? label : ''); setTimeout(() => setCopied(''), 1500); }}>{copied === label ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied === label ? 'Copied' : label}</button></div>}

      {kind === 'model' && (
        <>
          <dl className="rk-asset-facts"><div><dt>Triangles</dt><dd>{counts.triangles.toLocaleString('en')}</dd></div><div><dt>Draw calls</dt><dd>{counts.drawCalls}</dd></div><div><dt>Texture memory</dt><dd>{sizeText(memoryOf(result?.pictures || pictures))}{result && memoryOf(result.pictures) < memoryOf(pictures) && <s>{sizeText(memoryOf(pictures))}</s>}</dd></div><div><dt>Materials</dt><dd>{counts.materials}</dd></div>{counts.animations > 0 && <div><dt>Animations</dt><dd>{counts.animations}</dd></div>}</dl>
          {counts.joined < counts.drawCalls && <p className="rk-asset-tip">{counts.drawCalls} draw calls could be {counts.joined}: parts with the same material can be joined, or drawn as copies of one part.</p>}
          {pictures.length > 0 && <section><h4>Pictures in it</h4><ul className="rk-asset-list">{pictures.map((item) => { const next = result?.results?.get(item.index); return <li key={item.index}><button type="button" aria-pressed={picture === item.index} onClick={() => onPicture(picture === item.index ? null : item.index)}><b>{item.name}</b><span>{item.width} × {item.height}{item.roles.length ? `, ${item.roles.join(' and ')}` : ''}</span><em>{sizeText(item.bytes.length)}{next ? ` to ${sizeText(next.size)}` : ''}</em></button></li>; })}</ul></section>}
          <section><h4>Heaviest parts</h4><ul className="rk-asset-list">{counts.parts.slice(0, 6).map((part, i) => <li key={`${part.name} ${i}`}><div><b>{part.name}{part.times > 1 ? `, ${part.times} times` : ''}</b><em>{part.triangles.toLocaleString('en')} triangles</em></div></li>)}</ul></section>
        </>
      )}
      {kind !== 'model' && <dl className="rk-asset-facts"><div><dt>Size</dt><dd>{Math.round(asset.width)} × {Math.round(asset.height)}{result?.width && kind === 'picture' && result.width !== asset.width ? ` to ${result.width} × ${result.height}` : ''}</dd></div>{/\.gif$/i.test(asset.name) && <div><dt>Moving pictures</dt><dd>Only the first one is kept</dd></div>}</dl>}
    </div>
  );
}
