import { ArrowDown, ArrowUp, Copy, CornerLeftUp, GripVertical, Trash2, TriangleAlert } from 'lucide-react';

const BAR = 288, GAP = 7;

/**
 * The bar on the picked part: what it is, a grip to drag it by, and what can be done with it. When the part lies in the wrong place, that is
 * said here too, with the way to put it right. It stands above the part, below it when there is no room, and else at the top of the window.
 * A part as wide as the page has it on the right, because most of what it could cover stands on the left.
 */
export default function PartTools({ name, box, sheet, isInRow, problem, onGrab, onStep, onAround, onCopy, onRemove, onFix, onIgnore }) {
  const needed = problem ? 118 : 42, isAbove = box.top > needed, isBelow = !isAbove && sheet.height - box.top - box.height > needed;
  const place = isAbove ? { bottom: sheet.height - box.top + GAP } : { top: isBelow ? box.top + box.height + GAP : Math.max(GAP, box.top + GAP) }, turn = isInRow ? { rotate: '-90deg' } : undefined, isWide = box.width > sheet.width * 0.7 && sheet.width > BAR * 1.4;
  const side = isWide ? { right: Math.max(4, sheet.width - box.left - box.width + 4), alignItems: 'flex-end' } : { left: Math.max(4, Math.min(box.left - 2, sheet.width - BAR - 4)) };
  return (
    <div className="rk-tools" role="toolbar" aria-label={`What can be done with ${name}`} style={{ ...place, ...side, maxWidth: Math.min(BAR, sheet.width - 8) }}>
      {problem && (
        <div className="rk-tools-warn" role="alert">
          <p><TriangleAlert aria-hidden="true" /> <b>{problem.title}</b></p>
          <span>{problem.fixes.slice(0, 1).map((fix) => <button key={fix.text} type="button" className="rk-tools-fix" onClick={() => onFix(problem, fix)}>{fix.text}</button>)}<button type="button" onClick={() => onIgnore(problem)}>It’s meant to be</button></span>
        </div>
      )}
      <div className="rk-tools-bar">
        <button type="button" className="rk-tools-grip" title="Drag it to another place" onPointerDown={onGrab}><GripVertical aria-hidden="true" /><span>{name}</span></button>
        <button type="button" aria-label={isInRow ? 'Move left' : 'Move up'} title={isInRow ? 'Move left' : 'Move up'} onClick={() => onStep(-1)}><ArrowUp aria-hidden="true" style={turn} /></button>
        <button type="button" aria-label={isInRow ? 'Move right' : 'Move down'} title={isInRow ? 'Move right' : 'Move down'} onClick={() => onStep(1)}><ArrowDown aria-hidden="true" style={turn} /></button>
        {onAround && <button type="button" aria-label="Pick what is around it" title="Pick what is around it" onClick={onAround}><CornerLeftUp aria-hidden="true" /></button>}
        <button type="button" aria-label="Make a copy" title="Make a copy" onClick={onCopy}><Copy aria-hidden="true" /></button>
        <button type="button" aria-label="Remove" title="Remove" onClick={onRemove}><Trash2 aria-hidden="true" /></button>
      </div>
    </div>
  );
}
