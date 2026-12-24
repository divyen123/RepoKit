import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFollow } from '../context/FollowContext.js';
import { getVisibleTreeRows } from '../core/visibleTreeRows.js';
import FileTreeItem from './FileTreeItem.jsx';

const ROW_HEIGHT = 32;
const OVERSCAN = 8;

export default function VirtualFileTree({ scrollRef, tree, expandedSet, checkedSet, files, tokenCounts, dispatch, search }) {
  const { pin, files: followed } = useFollow();
  const listRef = useRef(null);
  const pendingFocus = useRef(null);
  const [viewport, setViewport] = useState({ top: 0, height: 600 });
  const [focusedPath, setFocusedPath] = useState(null);
  const rows = useMemo(() => getVisibleTreeRows(tree, expandedSet), [tree, expandedSet]);
  const indices = useMemo(() => new Map(rows.map((row, index) => [row.node.path, index])), [rows]);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = element.scrollTop;
      const height = element.clientHeight;
      setViewport((previous) => previous.top === top && previous.height === height ? previous : { top, height });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    element.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    return () => {
      element.removeEventListener('scroll', schedule);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [scrollRef]);

  useLayoutEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      setViewport((previous) => ({ ...previous, top: 0 }));
    }
  }, [search, scrollRef]);

  useLayoutEffect(() => {
    if (pendingFocus.current == null) return;
    const { index, last } = pendingFocus.current;
    const row = listRef.current?.querySelector(`[data-row-index="${index}"]`);
    const controls = row?.querySelectorAll('button, input');
    const element = last ? controls?.[controls.length - 1] : controls?.[0];
    if (element) {
      pendingFocus.current = null;
      element.focus({ preventScroll: true });
    }
  });

  function focusRow(index, last = false) {
    if (index < 0 || index >= rows.length) return;
    const element = scrollRef.current;
    if (!element) return;
    const top = index * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (bottom > element.scrollTop + element.clientHeight) element.scrollTop = bottom - element.clientHeight;
    pendingFocus.current = { index, last };
    setViewport({ top: element.scrollTop, height: element.clientHeight });
  }

  function handleKeyDown(event) {
    const rowElement = event.target.closest('[data-row-index]');
    if (!rowElement) return;
    const index = Number(rowElement.dataset.rowIndex);
    const row = rows[index];
    if (!row) return;
    if (event.key === 'Tab') {
      const controls = rowElement.querySelectorAll('button, input');
      const atEdge = event.shiftKey ? event.target === controls[0] : event.target === controls[controls.length - 1];
      const nextIndex = index + (event.shiftKey ? -1 : 1);
      if (atEdge && nextIndex >= 0 && nextIndex < rows.length && !listRef.current?.querySelector(`[data-row-index="${nextIndex}"]`)) {
        event.preventDefault();
        focusRow(nextIndex, event.shiftKey);
      }
      return;
    }
    let next;
    if (event.key === 'ArrowDown') next = index + 1;
    else if (event.key === 'ArrowUp') next = index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = rows.length - 1;
    else if (event.key === 'ArrowRight' && row.node.type === 'folder') {
      if (!expandedSet.has(row.node.path)) dispatch({ type: 'TOGGLE_FOLDER_EXPAND', path: row.node.path });
      else if (rows[index + 1]?.parentPath === row.node.path) next = index + 1;
    } else if (event.key === 'ArrowLeft') {
      if (row.node.type === 'folder' && expandedSet.has(row.node.path)) {
        dispatch({ type: 'TOGGLE_FOLDER_EXPAND', path: row.node.path });
      } else if (row.parentPath != null) next = indices.get(row.parentPath);
    } else return;
    event.preventDefault();
    if (next != null) focusRow(next);
  }

  const start = Math.max(0, Math.floor(viewport.top / ROW_HEIGHT) - OVERSCAN);
  const end = Math.min(rows.length, Math.ceil((viewport.top + viewport.height) / ROW_HEIGHT) + OVERSCAN);
  const focusedIndex = indices.get(focusedPath);
  const renderedIndices = [];
  for (let i = start; i < end; i++) renderedIndices.push(i);
  if (focusedIndex != null && (focusedIndex < start || focusedIndex >= end)) {
    renderedIndices.push(focusedIndex);
    renderedIndices.sort((a, b) => a - b);
  }

  return (
    <ul
      ref={listRef}
      role="tree"
      aria-label="Repository files"
      className="relative"
      style={{ height: rows.length * ROW_HEIGHT }}
      onKeyDown={handleKeyDown}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedPath(null); }}
    >
      {renderedIndices.map((index) => {
        const { node, depth } = rows[index];
        return (
          <FileTreeItem
            key={node.path}
            node={node}
            depth={depth}
            rowIndex={index}
            onRowFocus={() => setFocusedPath(node.path)}
            files={files}
            followed={followed}
            followedName={pin?.name}
            tokenCounts={tokenCounts}
            checkedSet={checkedSet}
            expandedSet={expandedSet}
            onToggleExpand={(path) => dispatch({ type: 'TOGGLE_FOLDER_EXPAND', path })}
            onToggleFile={(path) => dispatch({ type: 'TOGGLE_FILE_CHECK', path })}
            onSetPathsChecked={(paths, checked) => dispatch({ type: 'SET_PATHS_CHECKED', paths, checked })}
          />
        );
      })}
    </ul>
  );
}
