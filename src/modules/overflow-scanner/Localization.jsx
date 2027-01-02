import { LOCALES } from '../../core/page/localization.js';

export default function Localization({ sample, onChange }) {
  const { mode, amount } = sample;
  const lengths = mode === 'longer' ? [30, 50, 100, 200] : [32, 50, 80, 120, 200];
  return <div className="rk-scan-locale">
    <label>Localization
      <select className="rk-ws-input" value={mode} onChange={(e) => onChange({ mode: e.target.value, amount: 50 })}>
        {Object.entries(LOCALES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {mode !== 'original' && mode !== 'arabic' && <select className="rk-ws-input" aria-label="Sample length" value={amount}
      onChange={(e) => onChange({ mode, amount: Number(e.target.value) })}>
      {lengths.map((length) => <option key={length} value={length}>{mode === 'longer' ? `+${length}%` : `${length} characters`}</option>)}
    </select>}
  </div>;
}
