import { useState } from 'react';
import { usePage } from '../context/PageContext.js';
import { byId, idOf, reveal } from '../page/frame.js';
import { editable, styleEdits } from '../page/editor.js';

export function usePageEditor({ doc, picked, onPick, activate, readOnly = false }) {
  const { page, changes, addEdits, undo, redo } = usePage();
  const [mode, setMode] = useState('select'), [panel, setPanel] = useState(null);
  const [snap, setSnap] = useState(true), [group, setGroup] = useState([]);
  const [previous, setPrevious] = useState(page.key);
  if (page.key !== previous) {
    setPrevious(page.key); setMode('select'); setGroup([]); setPanel(null);
  }
  const ids = !picked ? [] : group[0] === picked ? group : [picked];
  function choose(source, id, toggle = false, scroll = false) {
    activate?.(source);
    const next = !id ? [] : !toggle ? [id] : ids.includes(id) ? ids.filter((x) => x !== id) : [id, ...ids];
    setGroup(next);
    onPick(next[0] ?? null, source);
    if (scroll && id) reveal(byId(source, id));
  }
  const commit = (list) => { if (!readOnly) addEdits(list); };
  return {
    doc, ids, mode: readOnly && mode !== 'measure' ? 'select' : mode, setMode, panel, setPanel, snap, setSnap,
    readOnly, choose, activate, commit, undo, redo, changes, canEdit: (el) => editable(el) && !readOnly,
    edit: (values) => commit(styleEdits(doc, ids, values)),
    select: (source, el, toggle) => choose(source, idOf(el), toggle),
  };
}
