import { ChevronRight, MonitorCheck, TriangleAlert } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { renderingNotes } from '../../core/page/rendering.js';

const RenderingDialog = lazy(() => import('./RenderingDialog.jsx'));

export default function RenderingStatus({ page, screens, note }) {
  const [open, setOpen] = useState(false);
  const waiting = screens.some((screen) => !screen.data);
  const partial = screens.some((screen) => renderingNotes(screen.data, page, screen.width, screen.height).length);
  const Icon = partial && !waiting ? TriangleAlert : MonitorCheck;
  return <>
    <button type="button" className="rk-render-status" aria-label="Rendering verification" aria-haspopup="dialog"
      data-partial={partial && !waiting || undefined} onClick={() => setOpen(true)}>
      <Icon aria-hidden="true" size={15} /> Rendering
      <span>{waiting ? 'Checking…' : partial ? 'Partial' : 'Preview checked'}</span><ChevronRight aria-hidden="true" size={14} />
    </button>
    {open && <Suspense fallback={<span role="status">Opening rendering verification…</span>}>
      <RenderingDialog key={page.key} page={page} screens={screens} note={note} close={() => setOpen(false)} />
    </Suspense>}
  </>;
}
