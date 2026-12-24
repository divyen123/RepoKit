import { GripVertical } from 'lucide-react';

export default function ResizeHandle({ label, value, min, max, step, onChange, valueFromPointer, className = '' }) {
  function clamp(next) {
    onChange(Math.min(max, Math.max(min, Math.round(next))));
  }

  function handleKeyDown(event) {
    const next = {
      ArrowLeft: value - step,
      ArrowRight: value + step,
      Home: min,
      End: max,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    clamp(next);
  }

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.focus();
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) clamp(valueFromPointer(event.clientX));
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      }}
      className={`rk-resize-handle ${className}`}
    >
      <GripVertical className="h-4 w-4" aria-hidden="true" />
    </div>
  );
}
