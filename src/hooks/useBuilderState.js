import { useCallback, useMemo, useState } from 'react';
import { emptyPage, isBlank } from '../core/page/tree.js';
import { allStates, starterFor } from '../core/page/states.js';

const initial = (tree) => ({ tree, past: [], future: [], gesture: '' });
const start = (ground) => ({ success: initial(emptyPage(ground)) });

/** The page being built, with undo. Edits of one gesture, such as typing a number, are one step. `reset(ground)` begins a new page. */
export function useBuilderState() {
  const [pages, setPages] = useState(() => start()), [mode, setMode] = useState('success');
  const state = pages[mode];
  const states = useMemo(() => allStates(pages), [pages]);
  const choose = (name) => {
    setPages((old) => old[name] ? old : { ...old, [name]: initial(states[name]) });
    setMode(name);
  };
  const setState = useCallback((edit) => setPages((old) => ({ ...old, [mode]: edit(old[mode]) })), [mode]);
  const change = useCallback((edit, gesture = '') => setState((old) => {
    const tree = typeof edit === 'function' ? edit(old.tree) : edit;
    if (tree === old.tree) return old;
    return { tree, past: gesture && gesture === old.gesture ? old.past : [...old.past, old.tree], future: [], gesture };
  }), [setState]);
  const undo = useCallback(() => setState((old) => (old.past.length ? { tree: old.past.at(-1), past: old.past.slice(0, -1), future: [old.tree, ...old.future], gesture: '' } : old)), [setState]);
  const redo = useCallback(() => setState((old) => (old.future.length ? { tree: old.future[0], past: [...old.past, old.tree], future: old.future.slice(1), gesture: '' } : old)), [setState]);
  const reset = useCallback((ground) => { setMode('success'); setPages(start(ground)); }, []);
  const hasDesign = Object.values(pages).some(({ tree }) => !isBlank(tree));
  const cloneSuccess = () => change(starterFor(states.success, 'success'));
  return { mode, choose, states, hasDesign, cloneSuccess, tree: state.tree, change, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}
