import { Children, useRef, useState } from 'react';
import ResizeHandle from './ResizeHandle.jsx';

export default function SplitWorkspace({ children }) {
  const [editorShare, setEditorShare] = useState(54);
  const [mobileView, setMobileView] = useState('editor');
  const containerRef = useRef(null);
  const [editor, preview] = Children.toArray(children);

  function shareFromPointer(clientX) {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect?.width) return editorShare;
    const padding = parseFloat(getComputedStyle(containerRef.current).paddingLeft) || 0;
    return ((clientX - rect.left - padding) / (rect.width - padding * 2)) * 100;
  }

  return (
    <div ref={containerRef} className="rk-split-workspace" style={{ '--editor-share': `${editorShare}%` }}>
      <div className="rk-view-switch" role="group" aria-label="Workspace view">
        {['editor', 'preview'].map((view) => (
          <button
            key={view}
            type="button"
            aria-pressed={mobileView === view}
            onClick={() => setMobileView(view)}
          >
            {view === 'editor' ? 'Editor' : 'Preview'}
          </button>
        ))}
      </div>
      <div className="rk-split-pane" data-visible={mobileView === 'editor'}>{editor}</div>
      <ResizeHandle
        label="Resize editor and preview"
        value={editorShare}
        min={30}
        max={70}
        step={5}
        onChange={setEditorShare}
        valueFromPointer={shareFromPointer}
        className="rk-split-handle"
      />
      <div className="rk-split-pane" data-visible={mobileView === 'preview'}>{preview}</div>
    </div>
  );
}
