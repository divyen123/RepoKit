import { useCallback, useMemo, useState } from 'react';
import { emptyPage } from '../core/page/tree.js';

const start = (ground) => ({ tree: emptyPage(ground), past: [], future: [], gesture: '' });

/** The page being built, with undo. Edits of one gesture, such as typing a number, are one step. `reset(ground)` begins a new page. */
export function useBuilderState() {
  const [state, setState] = useState(() => start());
  const change = useCallback((edit, gesture = '') => setState((old) => {
    const tree = typeof edit === 'function' ? edit(old.tree) : edit;
    if (tree === old.tree) return old;
    return { tree, past: gesture && gesture === old.gesture ? old.past : [...old.past, old.tree], future: [], gesture };
  }), []);
  const undo = useCallback(() => setState((old) => (old.past.length ? { tree: old.past.at(-1), past: old.past.slice(0, -1), future: [old.tree, ...old.future], gesture: '' } : old)), []);
  const redo = useCallback(() => setState((old) => (old.future.length ? { tree: old.future[0], past: [...old.past, old.tree], future: old.future.slice(1), gesture: '' } : old)), []);
  const reset = useCallback((ground) => setState(start(ground)), []);
  return useMemo(() => ({ tree: state.tree, change, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 }), [state, change, undo, redo, reset]);
}
