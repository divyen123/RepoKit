import { ArrowDown01Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import './GlideSelect.css';

const SIZES = {
  sm: { chip: 32, row: 28, font: 12 },
  md: { chip: 38, row: 34, font: 13 },
  lg: { chip: 44, row: 40, font: 14 },
};
const GAP = 1;
const MENU_GAP = 6;
const DEFAULT_OPTIONS = ['One', 'Two', 'Three'];

const norm = (o) => (typeof o === 'string' ? { value: o, label: o } : o);
const textOf = (it) => (typeof it.label === 'string' ? it.label : it.searchText ?? it.value);
const typeaheadIndex = (items, from, ch) => {
  const c = ch.toLowerCase();
  const n = items.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (textOf(items[i]).toLowerCase().startsWith(c)) return i;
  }
  return from;
};

export default function GlideSelect({
  options = DEFAULT_OPTIONS,
  value,
  defaultValue,
  onChange,
  placeholder = 'Select…',
  triggerContent,
  showTags = true,
  showChecks = true,
  showChevron = true,
  actions = false, // a menu of things to do, instead of a value to choose
  accentColor = 'var(--accent)',
  surfaceColor = 'var(--bg-card)',
  highlightColor = 'var(--bg-hover)',
  textColor = 'var(--text-primary)',
  size = 'sm',
  radius = 8,
  menuWidth = 176,
  placement = 'bottom',
  align = 'left',
  popDuration = 180,
  glideDuration = 220,
  rememberPosition = true,
  disabled = false,
  onOpenChange,
  id: controlId,
  ariaLabel = 'Select',
  title,
  className = '',
}) {
  const items = options.map(norm);
  const [inner, setInner] = useState(defaultValue ?? '');
  const current = value ?? inner;
  const selected = items.findIndex((it) => it.value === current);
  const [phase, setPhase] = useState('closed');
  const [active, setActive] = useState(null);
  const [side, setSide] = useState(placement);
  const effectivePhase = disabled ? 'closed' : phase;
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const listRef = useRef(null);
  const pillRef = useRef(null);
  const instant = useRef(false);
  const closeTimer = useRef(undefined);
  const scrub = useRef(null);
  const reactId = useId();
  const listId = `${reactId}-list`;
  const activeId = active !== null && effectivePhase === 'open' ? `${reactId}-${active}` : undefined;
  const S = SIZES[size] ?? SIZES.sm;
  const step = S.row + GAP;
  const popOut = Math.round((popDuration * 2) / 3);

  useLayoutEffect(() => {
    if (effectivePhase !== 'open') return;
    const el = menuRef.current;
    const root = rootRef.current;
    if (!el || !root) return;
    const r = root.getBoundingClientRect();
    // Measured while still closed. If the browser saw it open first, there would be nothing left to animate.
    el.style.transition = 'none';
    el.dataset.state = 'closed';
    const need = el.offsetHeight + MENU_GAP;
    setSide(
      placement === 'bottom' && r.bottom + need > window.innerHeight
        ? 'top'
        : placement === 'top' && r.top - need < 0
          ? 'bottom'
          : placement,
    );
    el.style.transition = '';
    el.style.transitionDuration = instant.current ? '0ms' : '';
    el.dataset.state = 'open';
    const p = pillRef.current;
    if (p) {
      p.style.transition = 'none';
      p.style.transform = `translateY(${Math.max(0, selected) * step}px)`;
      p.style.opacity = '0';
      void p.offsetHeight;
      p.style.transition = '';
    }
    if (actions) listRef.current?.focus({ preventScroll: true });
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [effectivePhase]);

  useLayoutEffect(() => {
    const p = pillRef.current;
    if (!p || effectivePhase !== 'open') return;
    if (active === null) {
      p.style.opacity = '0';
      return;
    }
    const jump = instant.current || p.style.opacity !== '1';
    p.style.transitionDuration = jump ? '0ms, 150ms' : '';
    p.style.transform = `translateY(${active * step}px)`;
    p.style.opacity = '1';
    instant.current = false;
  }, [active, effectivePhase, step]);

  const open = (viaKey) => {
    if (disabled || !items.length) return;
    clearTimeout(closeTimer.current);
    instant.current = viaKey;
    setActive(selected >= 0 ? selected : viaKey ? 0 : null);
    setPhase('open');
    onOpenChange?.(true);
  };

  const close = useCallback((mode) => {
    setActive(null);
    clearTimeout(closeTimer.current);
    const el = menuRef.current;
    onOpenChange?.(false);
    if (mode === 'instant' || !el) {
      setPhase('closed');
      return;
    }
    el.style.transitionDuration = '';
    el.dataset.state = 'closed';
    setPhase('closing');
    closeTimer.current = setTimeout(() => setPhase('closed'), popOut + 20);
  }, [popOut, onOpenChange]);

  const pick = (i, viaKey) => {
    const it = items[i];
    if (!it) {
      close('instant');
      return;
    }
    if (it.keepOpen) {
      onChange?.(it.value, it);
      return;
    }
    if (it.value !== current) {
      if (value === undefined) setInner(it.value);
      onChange?.(it.value, it);
      if (!viaKey && rootRef.current) rootRef.current.dataset.swap = '';
    }
    close(viaKey ? 'instant' : 'pop');
    triggerRef.current?.focus({ preventScroll: true });
  };

  const onKeyDown = (e) => {
    const k = e.key;
    const n = items.length;
    const cur = active ?? Math.max(0, selected);
    if (effectivePhase !== 'open') {
      if (k === 'Enter' || k === ' ' || k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault();
        open(true);
      }
      return;
    }
    const go = (i) => {
      e.preventDefault();
      instant.current = true;
      setActive(Math.min(n - 1, Math.max(0, i)));
    };
    if (k === 'ArrowDown' || k === 'ArrowUp') go(active === null ? cur : cur + (k === 'ArrowDown' ? 1 : -1));
    else if (k === 'Home' || k === 'End') go(k === 'Home' ? 0 : n - 1);
    else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      pick(cur, true);
    } else if (k === 'Escape' || k === 'Tab') {
      if (k === 'Escape') e.preventDefault();
      triggerRef.current?.focus({ preventScroll: true });
      close('instant');
    } else if (k.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) go(typeaheadIndex(items, cur, k));
  };

  useEffect(() => {
    if (effectivePhase === 'closed') return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) close('pop');
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [effectivePhase, close]);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const rowAt = (y, scrollTop = 0) => {
    const s = scrub.current;
    if (!s) return null;
    const i = Math.floor((y - s.top + scrollTop) / step);
    return i >= 0 && i < items.length ? i : null;
  };
  const onListDown = (e) => {
    if (scrub.current || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch { /* ignore unsupported capture */ }
    scrub.current = { id: e.pointerId, top: e.currentTarget.getBoundingClientRect().top };
    instant.current = true;
    setActive(rowAt(e.clientY, e.currentTarget.scrollTop));
  };
  const onListMove = (e) => {
    if (!scrub.current || scrub.current.id !== e.pointerId) return;
    const i = rowAt(e.clientY, e.currentTarget.scrollTop);
    if (i !== active) setActive(i);
  };
  const onListUp = (e) => {
    if (!scrub.current || scrub.current.id !== e.pointerId) return;
    const i = e.type === 'pointerup' ? rowAt(e.clientY, e.currentTarget.scrollTop) : null;
    scrub.current = null;
    if (i !== null) pick(i, false);
    else if (!rememberPosition) setActive(null);
  };
  const onListOver = (e) => {
    if (e.pointerType === 'touch' || scrub.current) return;
    const row = e.target.closest('[data-index]');
    if (!row) return;
    const i = Number(row.dataset.index);
    if (i !== active) setActive(i);
  };

  const origin = `${side === 'bottom' ? 'top' : 'bottom'} ${align}`;
  return (
    <div
      ref={rootRef}
      className={`glide-select${className ? ` ${className}` : ''}`}
      data-size={size}
      data-disabled={disabled ? '' : undefined}
      style={{
        '--gs-accent': accentColor,
        '--gs-surface': surfaceColor,
        '--gs-highlight': highlightColor,
        '--gs-text': textColor,
        '--gs-radius': `${radius}px`,
        '--gs-inner-radius': `${Math.max(3, radius - 4)}px`,
        '--gs-chip': `${S.chip}px`,
        '--gs-row': `${S.row}px`,
        '--gs-font': `${S.font}px`,
        '--gs-menu-w': `${menuWidth}px`,
        '--gs-pop': `${popDuration}ms`,
        '--gs-pop-out': `${popOut}ms`,
        '--gs-glide': `${glideDuration}ms`,
        '--gs-origin': origin,
      }}
      onAnimationEnd={(e) => {
        if (e.animationName === 'gs-swap' && rootRef.current) delete rootRef.current.dataset.swap;
      }}
      onKeyDown={onKeyDown}
    >
      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        role={actions ? undefined : 'combobox'}
        aria-haspopup={actions ? 'menu' : 'listbox'}
        aria-expanded={effectivePhase === 'open'}
        aria-controls={listId}
        aria-activedescendant={actions ? undefined : activeId}
        aria-label={controlId ? undefined : ariaLabel}
        title={title}
        disabled={disabled}
        className="glide-select__trigger"
        onPointerDown={(e) => {
          if (e.button !== 0 || disabled) return;
          e.currentTarget.focus({ preventScroll: true });
          if (effectivePhase === 'open') close('pop');
          else open(false);
        }}
        onClick={(e) => {
          if (e.detail !== 0) return;
          if (effectivePhase === 'open') close('instant');
          else open(true);
        }}
      >
        <span className="glide-select__label" key={triggerContent ? 'custom' : current} data-empty={!triggerContent && selected < 0 ? '' : undefined}>
          {triggerContent ?? (selected >= 0 ? items[selected].label : placeholder)}
        </span>
        {showChevron && (
          <span className="glide-select__chevron" aria-hidden="true">
            <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={2} />
          </span>
        )}
      </button>
      {effectivePhase !== 'closed' ? (
        <div ref={menuRef} className="glide-select__menu" data-state={effectivePhase === 'closing' ? 'closed' : 'open'} data-side={side} data-align={align}>
          <div
            ref={listRef}
            id={listId}
            role={actions ? 'menu' : 'listbox'}
            tabIndex={actions ? -1 : undefined}
            aria-label={ariaLabel}
            aria-activedescendant={actions ? activeId : undefined}
            className="glide-select__list"
            data-live={active !== null ? '' : undefined}
            onPointerOver={onListOver}
            onPointerLeave={() => {
              if (!scrub.current && !rememberPosition) setActive(null);
            }}
            onPointerDown={onListDown}
            onPointerMove={onListMove}
            onPointerUp={onListUp}
            onPointerCancel={onListUp}
            onLostPointerCapture={onListUp}
          >
            <span ref={pillRef} className="glide-select__pill" aria-hidden="true" />
            {items.map((it, i) => (
              <div
                key={it.value}
                id={`${reactId}-${i}`}
                role={actions ? 'menuitem' : 'option'}
                aria-selected={actions ? undefined : i === selected}
                onClick={(e) => {
                  if (e.detail === 0) pick(i, true);
                }}
                data-index={i}
                className="glide-select__option"
              >
                <span className="glide-select__name">{it.label}</span>
                {showTags && it.tag ? <span className="glide-select__tag">{it.tag}</span> : null}
                {showChecks && (
                  <span className="glide-select__check" data-on={i === selected ? '' : undefined} aria-hidden="true">
                    <HugeiconsIcon icon={Tick02Icon} size={14} strokeWidth={2.4} />
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
