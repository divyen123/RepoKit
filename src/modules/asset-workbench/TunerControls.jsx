import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';
import { tunerFile } from '../../core/assets/tuner.js';
import { copyToClipboard, downloadTextFile } from '../../core/download.js';

export function Code({ list, id }) {
  const [shown, setShown] = useState(0), [copied, setCopied] = useState('');
  const [format, text] = list[shown], filename = tunerFile(id, format);
  async function copy() {
    const result = await copyToClipboard(text);
    if (result.ok) {
      setCopied(text);
      setTimeout(() => setCopied((old) => old === text ? '' : old), 1500);
    }
  }
  return (
    <section className="rk-tuner-code">
      <header>
        <div className="rk-dna-segment" role="group" aria-label="Code for">
          {list.map(([name], i) => <button key={name} type="button" aria-pressed={i === shown} onClick={() => setShown(i)}>{name}</button>)}
        </div>
        <div className="flex gap-1.5">
          <button type="button" className="rk-dna-button" onClick={copy}>
            {copied === text ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied === text ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="rk-cta rk-ws-btn" title={filename} onClick={() => downloadTextFile(filename, text)}>
            <Download aria-hidden="true" /> Export
          </button>
        </div>
      </header>
      <pre className="rk-scroll" tabIndex={0}><code>{text}</code></pre>
    </section>
  );
}

export function Range({ name, min = 0, max, step = 1, unit = '', value, onChange }) {
  return (
    <fieldset>
      <legend>{name}</legend>
      <div className="rk-asset-range">
        <input type="range" min={min} max={max} step={step} value={value} aria-label={name} onChange={(event) => onChange(Number(event.target.value))} />
        <output>{value}{unit}</output>
      </div>
    </fieldset>
  );
}
