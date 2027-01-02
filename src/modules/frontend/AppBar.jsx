import { ArrowRight, Puzzle } from 'lucide-react';
import { useState } from 'react';
import { readAddress } from '../../hooks/useLiveApp.js';

/** The bar above a running app: its address, the way back to the example, and the helper it needs. */
export default function AppBar({ address, onAddress, onHelper, children, backLabel = 'Back to the example' }) {
  const [text, setText] = useState(address || ''), [error, setError] = useState('');
  const open = (event) => { event.preventDefault(); const read = readAddress(text); setError(read.error || ''); if (read.address) { setText(read.address); onAddress(read.address); } };
  return (
    <header className="rk-module-header rk-fe-bar">
      <form className="rk-app-address" onSubmit={open}>
        <input className="rk-ws-input" aria-label="Address of your app" aria-describedby="rk-app-error" aria-invalid={Boolean(error)} placeholder="Your app, such as localhost:3000" value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
        <button type="submit" className="rk-dna-button">Open <ArrowRight aria-hidden="true" /></button>
        {address && <button type="button" className="rk-dna-button" onClick={() => { setText(''); setError(''); onAddress(null); }}>{backLabel}</button>}
        <span id="rk-app-error" role="alert">{error}</span>
      </form>
      <div className="rk-fe-tools">{children}<button type="button" className="rk-dna-button" onClick={onHelper}><Puzzle aria-hidden="true" /> Get the helper</button></div>
    </header>
  );
}
