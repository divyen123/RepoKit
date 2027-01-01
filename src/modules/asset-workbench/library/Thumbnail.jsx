import { memo } from 'react';
import { sampleDesign } from '../../../core/assets/library/items.js';
import { generateTokens } from '../../../core/assets/tokens/theme.js';
import { gradientCss } from '../../../core/assets/tuner.js';
import { shadowCss, surfaceFill } from '../../../core/assets/surfaces.js';
import { borderRules } from '../../../core/assets/surfaceCode.js';
import Preview from '../components/Preview.jsx';
import '../scenes/scenes.css';

function Theme({ theme }) {
  const tokens = generateTokens(theme);
  return (
    <div className="rk-lib-themes">
      {['light', 'dark'].map((mode) => {
        const { color } = tokens[mode];
        return <div key={mode} style={{ background: color.page, color: color.text, fontFamily: tokens.common.font.body }}>
          <strong>Aa</strong>
          <div>{['primary', 'success', 'error'].map((role) => <i key={role} style={{ background: color[role] }} />)}</div>
        </div>;
      })}
    </div>
  );
}

function Timing({ value }) {
  const [x1, y1, x2, y2] = value.points;
  return <div className="rk-lib-timing">
    <svg viewBox="-2 -6 104 82" fill="none" stroke="currentColor">
      <path strokeDasharray="2 3" opacity=".4" d="M0 10H100M0 60H100" />
      <path strokeWidth="2.5" strokeLinecap="round" d={`M0 60C${x1 * 100} ${60 - y1 * 50}, ${x2 * 100} ${60 - y2 * 50}, 100 10`} />
      {value.frames?.map(({ at }) => <rect key={at} x={at - 2} y="69" width="4" height="4" fill="currentColor" />)}
    </svg>
    <span>{value.label} {value.duration} ms</span>
  </div>;
}

function Artwork({ item }) {
  const { kind, value, id } = item;
  const scope = 'rk-saved-' + id;
  switch (kind) {
    case 'component': {
      const design = sampleDesign(value);
      const state = design.type === 'tooltip' && value.state === 'default' ? 'hover' : value.state;
      return <div className="rk-lib-example" data-type={design.type}>
        <Preview design={design} state={state} scopePrefix={scope + '-'} running={false} />
      </div>;
    }
    case 'tokens': return <Theme theme={value.theme} />;
    case 'curve':
    case 'motion': return <Timing value={value} />;
    case 'gradient': return <div className="rk-lib-fill" style={{ background: gradientCss(value) }} />;
    case 'background': return <div className="rk-lib-fill" style={{ background: surfaceFill(value) }} />;
    case 'glass': return <div className="rk-lib-block" style={{ background: surfaceFill(null, value) }} />;
    case 'shadow': return <div className="rk-lib-block" style={{ boxShadow: shadowCss(value) }} />;
    case 'border': return <>
      <style>{borderRules('.' + scope, value, scope)}</style><div className={'rk-lib-block ' + scope} />
    </>;
    case 'shader': return <div className="rk-lib-swatch rk-shader-choices">
      <i data-effect={value.id} style={{ '--low': value.values.low, '--high': value.values.high }} />
    </div>;
    case 'scene': return <div className="rk-lib-swatch rk-scene-grid">
      <i data-art={value.id} style={{ '--a': value.base, '--b': value.tint, '--c': value.highlight }} />
    </div>;
  }
}

export default memo(function Thumbnail({ item }) {
  return (
    <div className="rk-lib-art" data-kind={item.kind} data-theme-mode={item.value.mode} inert aria-hidden="true">
      <Artwork item={item} />
    </div>
  );
});
