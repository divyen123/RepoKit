import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy } from 'lucide-react';
import { useState } from 'react';
import { copyToClipboard } from '../../../core/download.js';
import { kindOf } from '../../../core/mongo/documents.js';

function Value({ value, depth = 0, path = '', highlight }) {
  const [open, setOpen] = useState(depth < 2 || highlight?.startsWith(path + '.'));
  const [limit, setLimit] = useState(40);
  const type = kindOf(value);
  if (type !== 'array' && type !== 'object') return <span data-type={type}>{JSON.stringify(value)}</span>;
  const array = type === 'array';
  const [start, end] = array ? '[]' : '{}';
  const keys = Object.keys(value);
  if (!keys.length) return start + end;
  const label = path || 'document';
  return (
    <>
      <button type="button" className="mg-fold" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        {start}{!open && ` ${keys.length} … ${end}`}
      </button>
      {open && <>
        <div className="mg-branches">
          {keys.slice(0, limit).map((key, i) => {
            const next = path ? path + '.' + key : key;
            return (
              <div key={key} data-marked={next === highlight || undefined}>
                {!array && <span className="mg-key">{JSON.stringify(key)}: </span>}
                <Value value={value[key]} path={next} depth={depth + 1} highlight={highlight} />
                {i + 1 < keys.length ? ',' : ''}
              </div>
            );
          })}
          {limit < keys.length && <button type="button" className="mg-link" onClick={() => setLimit(limit + 40)}>Show more</button>}
        </div>
        {end}
      </>}
    </>
  );
}

export function DocumentView({ value, highlight, tone }) {
  return <div className="mg-json" data-tone={tone}><Value value={value} highlight={highlight} /></div>;
}

export function Pager({ index, total, onChange, name = 'document' }) {
  function jump(event) {
    const number = Number(event.target.value);
    if (Number.isInteger(number) && number > 0 && number <= total) onChange(number - 1);
    else event.target.value = index + 1;
  }
  return (
    <div className="mg-page">
      <button type="button" className="rk-ws-icon-btn" aria-label={'Previous ' + name} disabled={!index} onClick={() => onChange(index - 1)}><ChevronLeft size={15} /></button>
      {total > 10 ? (
        <label>
          <input key={index} aria-label={'Go to ' + name} inputMode="numeric" defaultValue={index + 1} onBlur={jump}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /> / {total}
        </label>
      ) : <span>{total ? index + 1 : 0} / {total}</span>}
      <button type="button" className="rk-ws-icon-btn" aria-label={'Next ' + name} disabled={index + 1 >= total} onClick={() => onChange(index + 1)}><ChevronRight size={15} /></button>
    </div>
  );
}

export function CopyDocument({ value }) {
  const [message, setMessage] = useState('');
  async function copy() {
    const result = await copyToClipboard(JSON.stringify(value, null, 2));
    setMessage(result.ok ? 'Copied' : 'Copy failed');
    setTimeout(() => setMessage(''), 1600);
  }
  return (
    <button type="button" className="rk-ws-icon-btn" aria-label={message || 'Copy document'} title={message || 'Copy document'} onClick={copy}>
      {message === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}
