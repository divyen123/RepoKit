import { Tick02Icon } from '@hugeicons/core-free-icons';
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './SpringCheck.css';

const VISUAL_DURATION = 0.24;
const RULE_END = 0.84;
const SWELL = 0.35;
const TICK_PATH = String(Tick02Icon[0][1].d);
const DASH_PATH = 'M5 12H19';
const ORIGIN = { left: 'left center', center: 'center', right: 'right center', none: 'left center' };

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const zetaOf = (bounce) => (bounce <= 0 ? 1 : -Math.log(bounce) / Math.sqrt(Math.PI ** 2 + Math.log(bounce) ** 2));

const readings = (t, doneOpacity, strikeLag, isIndeterminate) => {
  const held = clamp01(t);
  return {
    fill: `scale(${Math.max(t, 0)})`,
    box: `scale(${1 + SWELL * Math.max(0, t - 1)})`,
    tick: 1 - clamp01((held - 0.26) / 0.74),
    word: isIndeterminate ? 1 : 1 - (1 - doneOpacity) * held,
    rule: isIndeterminate ? 'scaleX(0)' : `scaleX(${clamp01((held - strikeLag) / Math.max(0.01, RULE_END - strikeLag))})`,
  };
};

export default function SpringCheck({
  label,
  checked,
  defaultChecked = false,
  indeterminate = false,
  onChange,
  disabled = false,
  color = 'var(--text-primary)',
  fillColor = 'var(--accent)',
  checkColor = '#ffffff',
  boxSize = 16,
  boxRadius = 5,
  fontSize = 12,
  rowHeight,
  bounce = 0.2,
  strikeLag = 0.12,
  doneOpacity = 1,
  strike = 'none',
  align = 'center',
  ariaLabel,
  className = '',
}) {
  const controlled = checked !== undefined;
  const [inner, setInner] = useState(defaultChecked);
  const on = controlled ? Boolean(checked) : inner;
  const visualOn = on || indeterminate;
  const reduce = useReducedMotion();

  const t = useMotionValue(visualOn ? 1 : 0);
  const viaPointer = useRef(false);
  const instant = useRef(false);
  const rowRef = useRef(null);
  const boxRef = useRef(null);
  const fillRef = useRef(null);
  const tickRef = useRef(null);
  const wordRef = useRef(null);
  const ruleRef = useRef(null);
  const cfg = useRef({ doneOpacity, strikeLag, indeterminate });

  useLayoutEffect(() => {
    cfg.current = { doneOpacity, strikeLag, indeterminate };
  });

  const write = (value) => {
    const r = readings(value, cfg.current.doneOpacity, cfg.current.strikeLag, cfg.current.indeterminate);
    if (fillRef.current) fillRef.current.style.transform = r.fill;
    if (boxRef.current) boxRef.current.style.transform = r.box;
    if (tickRef.current) tickRef.current.style.strokeDashoffset = r.tick;
    if (wordRef.current) wordRef.current.style.opacity = r.word;
    if (ruleRef.current) ruleRef.current.style.transform = r.rule;
  };
  useMotionValueEvent(t, 'change', write);
  useLayoutEffect(() => {
    write(t.get());
  });

  useEffect(() => {
    const target = visualOn ? 1 : 0;
    if (reduce || instant.current) {
      instant.current = false;
      t.jump(target);
      return undefined;
    }
    if (t.get() === target && t.getVelocity() === 0) return undefined;
    const controls = animate(t, target, {
      type: 'spring',
      visualDuration: VISUAL_DURATION,
      bounce: 1 - zetaOf(bounce),
    });
    return () => controls.stop();
  }, [visualOn, reduce, bounce, t]);

  const handlePointerDown = (e) => {
    if (e.button !== 0 || disabled) return;
    viaPointer.current = true;
    if (!reduce && rowRef.current) rowRef.current.dataset.pressed = '';
  };
  const handlePointerUp = () => {
    if (rowRef.current) delete rowRef.current.dataset.pressed;
  };
  const handlePointerCancel = () => {
    viaPointer.current = false;
    handlePointerUp();
  };
  const toggle = () => {
    if (disabled) return;
    instant.current = !viaPointer.current;
    viaPointer.current = false;
    const next = indeterminate ? true : !on;
    if (!controlled) setInner(next);
    onChange?.(next);
  };

  const hasLabel = label !== undefined && label !== null && label !== false;
  const r = readings(t.get(), doneOpacity, strikeLag, indeterminate);
  const ring = boxSize >= 24 ? 1.5 : 1.25;
  const gap = hasLabel ? Math.min(14, Math.max(7, Math.round(boxSize * 0.48))) : 0;
  const ruleHeight = Math.max(1.25, Math.round(fontSize / 6) / 2);
  const resolvedRow = rowHeight ?? (hasLabel ? Math.max(20, boxSize + 4) : boxSize);

  return (
    <button
      ref={rowRef}
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : on}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`spring-check${align === 'top' ? ' is-top' : ''}${className ? ` ${className}` : ''}`}
      style={{
        '--sc-ink': color,
        '--sc-fill': fillColor,
        '--sc-check': checkColor,
        '--sc-box': `${boxSize}px`,
        '--sc-radius': `${boxRadius}px`,
        '--sc-font': `${fontSize}px`,
        '--sc-ring': `${ring}px`,
        '--sc-gap': `${gap}px`,
        '--sc-row': `${resolvedRow}px`,
        '--sc-rule': `${ruleHeight}px`,
        '--sc-origin': ORIGIN[strike] || ORIGIN.left,
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={handlePointerCancel}
      onClick={toggle}
    >
      <span className="spring-check__press">
        <span ref={boxRef} className="spring-check__box" style={{ transform: r.box }}>
          <span className="spring-check__ring" aria-hidden="true" />
          <span ref={fillRef} className="spring-check__fill" style={{ transform: r.fill }} />
          <svg className="spring-check__tick" viewBox="0 0 24 24" aria-hidden="true">
            <path
              ref={tickRef}
              d={indeterminate && !on ? DASH_PATH : TICK_PATH}
              pathLength={1}
              strokeDasharray={1}
              style={{ strokeDashoffset: r.tick }}
            />
          </svg>
        </span>
      </span>
      {hasLabel && (
        <span className="spring-check__label">
          <span ref={wordRef} className="spring-check__word" style={{ opacity: r.word }}>
            {label}
          </span>
          {strike !== 'none' ? (
            <span ref={ruleRef} className="spring-check__rule" aria-hidden="true" style={{ transform: r.rule }} />
          ) : null}
        </span>
      )}
    </button>
  );
}
