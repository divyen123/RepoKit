import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { copyToClipboard } from '../../core/download.js';
import { asFetch, fixFor, shortAddress, verdictsOf } from '../../core/helper/requests.js';

const stateOf = (sent) => (sent.endAt === undefined ? 'waiting' : sent.isAborted ? 'stopped by the page' : sent.error ? 'no answer' : sent.failedOnce || (sent.scenario && sent.scenario.answer !== 'pass') ? sent.status + ' · simulated' : sent.status);
const time = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** One request: a bar from when it was sent until its answer came, and what the page did with it. */
export default function RequestRow({ sent, from, span, now, home }) {
  const [isOpen, setIsOpen] = useState(false), [isCopied, setIsCopied] = useState(false), verdicts = verdictsOf(sent), end = sent.endAt ?? now, fixes = [...new Set(verdicts.map(({ fix }) => fix).filter(Boolean))].map((fix) => fixFor(fix, sent));
  return (
    <li className="rk-ask" data-open={isOpen || undefined}>
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <span className="rk-ask-name"><b>{sent.method}</b> <code>{sent.operation || shortAddress(sent.url, home)}</code><em data-bad={sent.status >= 400 || Boolean(sent.error && !sent.isAborted) || undefined}>{stateOf(sent)}{sent.touched?.includes('fixture') && ' · mock'}</em></span>
        <span className="rk-ask-line"><i data-state={sent.endAt === undefined ? 'open' : sent.isAborted ? 'stopped' : 'done'} data-late={sent.isLate || undefined} style={{ left: `${(sent.sentAt - from) / span * 100}%`, width: `max(3px, ${Math.max(0, end - sent.sentAt) / span * 100}%)` }} /></span>
      </button>
      {verdicts.map(({ tone, text }) => <p key={text} data-tone={tone}>{text}</p>)}
      {isOpen && (
        <div className="rk-ask-more">
          <dl>{sent.by && <div><dt>Sent in</dt><dd>{sent.by.file}:{sent.by.line}</dd></div>}{sent.endAt !== undefined && <div><dt>Took</dt><dd>{time(sent.endAt - sent.sentAt)}</dd></div>}{sent.isLate && <div><dt>Order</dt><dd>A newer one was answered before it</dd></div>}</dl>
          {sent.answer && <pre tabIndex={0}><code>{sent.answer.slice(0, 700)}</code></pre>}
          {fixes.map(({ title, before, after }) => <section key={title}><h4>{title}</h4><div className="rk-fe-diff rk-scroll" tabIndex={0}><span>{before.split('\n').map((line, i) => <code key={`-${i}`} data-type="remove">{line || ' '}</code>)}{after.split('\n').map((line, i) => <code key={`+${i}`} data-type="add">{line || ' '}</code>)}</span></div></section>)}
          <button type="button" className="rk-dna-button" onClick={async () => { setIsCopied((await copyToClipboard(asFetch(sent))).ok); setTimeout(() => setIsCopied(false), 1500); }}>{isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {isCopied ? 'Copied' : 'Copy as fetch'}</button>
        </div>
      )}
    </li>
  );
}
