import { ArrowRight, Check, CheckCircle2, Circle, GitBranch, Moon, RotateCcw, Sun, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { title } from '../../../core/assets/components/catalog.js';
import { flatten, MODES, ratioOf } from '../../../core/assets/tokens/theme.js';

function Contrast({ colours }) {
  const pairs = [
    ['Text', colours.text, colours.surface],
    ['Muted', colours.muted, colours.surface],
    ['Button', colours['on-primary'], colours.primary],
  ];
  return (
    <div className="rk-tk-contrast">
      {pairs.map(([label, ink, fill]) => {
        const ratio = ratioOf(ink, fill), low = ratio < 4.5;
        return <span key={label} data-low={low} title={`${ink} on ${fill}${low ? ' · Below 4.5:1' : ''}`}>
          {low ? <TriangleAlert aria-label="Low contrast" /> : <Check aria-hidden="true" />} {label} {ratio.toFixed(2)}:1
        </span>;
      })}
    </div>
  );
}

export default function ThemePreview({ tokens, mode, setMode }) {
  const [ready, setReady] = useState(false);
  return (
    <section className="rk-tk-comparison" aria-label="Theme comparison">
      {MODES.map((id) => {
        const theme = tokens[id];
        const values = flatten({ ...tokens.common, ...theme });
        const style = Object.fromEntries(Object.entries(values).map(([key, value]) => ['--sample-' + key, value]));
        return (
          <div className="rk-tk-mode" data-mode={id} key={id}>
            <button type="button" aria-label={`Edit ${id} colours`} className="rk-tk-mode-label" aria-pressed={mode === id} onClick={() => setMode(id)}>
              {id === 'light' ? <Sun /> : <Moon />} {title(id)} {mode === id && <Check />}
            </button>
            <div className="rk-tk-paper" style={style}>
              <div className="rk-tk-card">
                <div className="rk-tk-branch"><GitBranch aria-hidden="true" /> main <span>v2.4.0</span></div>
                <strong>{ready ? 'Ready to ship' : 'Release checklist'}</strong>
                <div className="rk-tk-check"><CheckCircle2 /> Tests passed</div>
                <div className="rk-tk-check">{ready ? <CheckCircle2 /> : <Circle />} Review changes</div>
                <div className="rk-tk-progress"><i style={{ width: ready ? '100%' : '50%' }} /></div>
                <button type="button" onClick={() => setReady(!ready)}>
                  {ready ? <>Reset demo <RotateCcw /></> : <>Mark reviewed <ArrowRight /></>}
                </button>
              </div>
            </div>
            <Contrast colours={theme.color} />
          </div>
        );
      })}
    </section>
  );
}
