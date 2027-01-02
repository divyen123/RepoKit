import { useCallback, useEffect, useMemo, useState } from 'react';
import { findFields } from '../core/page/fields.js';
import { undoGroup } from '../core/page/editor.js';
import { textOf } from '../core/page/files.js';
import { readHtmlPage } from '../core/page/html.js';
import { buildPatch } from '../core/page/patch.js';
import { PAGE_EXAMPLE } from '../data/pageExample.js';

let nextId = 1;

function openExample() {
  const { html, missing, title } = readHtmlPage(PAGE_EXAMPLE.files, PAGE_EXAMPLE.page);
  return { source: 'example', title, url: PAGE_EXAMPLE.page, html, missing, width: PAGE_EXAMPLE.width, height: PAGE_EXAMPLE.height, failed: [], shadow: 0, key: 0 };
}

/** Changes of the same value on the same part replace each other, so dragging a slider is one step. */
const isSameEdit = (a, b) => a && a.target === b.target && a.kind === b.kind && a.prop === b.prop && a.selector === b.selector && a.gesture && a.gesture === b.gesture;

const withWritten = (files, written) => (files && Object.keys(written).length ? { ...files, ...Object.fromEntries(Object.entries(written).map(([path, content]) => [path, { path, content }])) } : files);
const NOTHING_SAVED = { files: {}, count: 0 };

/**
 * Holds one page in memory for all Frontend modules. Files are kept as they were when the page was opened: the lines
 * that the page points to are lines of those files, also after saving. `written` is what RepoKit has saved since.
 * `hasDesign` says that Page Builder holds a new page made of this one's parts.
 */
export function usePageState({ projectFiles, projectName, onSave, initialPage }) {
  const [page, setPage] = useState(initialPage || openExample), [changes, setChanges] = useState([]), [undone, setUndone] = useState([]), [saved, setSaved] = useState(NOTHING_SAVED), [links, setLinks] = useState(initialPage ? {} : PAGE_EXAMPLE.links), [hasDesign, setHasDesign] = useState(false);
  const [project, setProject] = useState({ files: projectFiles, written: {} }), [opened, setOpened] = useState(projectFiles), isExample = page.source === 'example';
  if (project.files !== projectFiles) {
    setProject({ files: projectFiles, written: {} });
    if (page.ranApp) setPage({ ...page, ranApp: false, stand: null });
    if (!changes.length && !undone.length) setOpened(projectFiles);
  }
  const files = isExample ? PAGE_EXAMPLE.files : opened, { files: read, written } = project;
  const current = useMemo(() => withWritten(read, written), [read, written]);

  const openPage = useCallback((next) => {
    setPage({ ...next, key: nextId++ });
    setOpened(current);
    setChanges([]); setUndone([]); setSaved(NOTHING_SAVED); setLinks(next.source === 'example' ? PAGE_EXAMPLE.links : {});
  }, [current]);
  // Some pages stay open out of sight, to show how they look on other screens.
  useEffect(() => () => page.stand?.close(), [page.stand]);
  useEffect(() => page.release, [page.release]);
  const addChange = useCallback((change) => {
    setUndone([]);
    setChanges((old) => (isSameEdit(old.at(-1), change) ? [...old.slice(0, -1), { ...change, id: old.at(-1).id, was: old.at(-1).was }] : [...old, { ...change, id: nextId++ }]));
  }, []);
  const addEdits = useCallback((edits) => {
    if (!edits.length) return;
    const batch = nextId++, group = edits.map((change) => ({ ...change, batch, id: nextId++ }));
    setUndone([]);
    setChanges((old) => [...old, ...group]);
  }, []);
  const undo = useCallback(() => {
    if (!changes.length) return;
    const [kept, group] = undoGroup(changes);
    setUndone([...undone, group]); setChanges(kept);
  }, [changes, undone]);
  const redo = useCallback(() => { if (!undone.length) return; setChanges([...changes, ...undone.at(-1)]); setUndone(undone.slice(0, -1)); }, [changes, undone]);
  const removeChange = useCallback((id) => { setUndone([]); setChanges((old) => old.filter((change) => change.id !== id)); }, []);
  const clearChanges = useCallback(() => { setUndone([]); setChanges([]); }, []);

  // Which data stands behind a text: found in the code, or said by a person.
  const fields = useMemo(() => findFields(files), [files]);
  const linkData = useCallback((link, field) => setLinks((old) => Object.fromEntries([...Object.entries(old).filter(([key]) => key !== link), ...(field === undefined ? [] : [[link, field]])])), []);

  const patch = useMemo(() => buildPatch(files, changes), [files, changes]);
  // What has to be written now. A file that was saved and whose changes were then undone gets its old text back.
  const unsaved = useMemo(() => {
    const wanted = new Map(patch.files.map((file) => [file.path, file.after]));
    for (const path of Object.keys(saved.files)) if (!wanted.has(path)) wanted.set(path, textOf(files, path));
    return [...wanted].map(([path, text]) => ({ path, text, expected: saved.files[path] ?? textOf(files, path) })).filter(({ text, expected }) => text !== expected);
  }, [patch, saved, files]);

  const save = useCallback(async () => {
    const done = await onSave(unsaved);
    if (done.ok) {
      const texts = Object.fromEntries(unsaved.map(({ path, text }) => [path, text]));
      setSaved((old) => ({ files: { ...old.files, ...texts }, count: old.count + 1 }));
      setProject((old) => ({ ...old, written: { ...old.written, ...texts } }));
    }
    return done;
  }, [onSave, unsaved]);

  return useMemo(() => ({
    page, isExample, files, projectFiles: current, name: isExample ? PAGE_EXAMPLE.name : projectName,
    fields, links, linkData, changes, canRedo: undone.length > 0, patch, unsaved, isSaved: saved.count > 0 && !unsaved.length, hasDesign, setHasDesign,
    openPage, openExample: () => openPage(openExample()), addChange, addEdits, undo, redo, removeChange, clearChanges, save,
  }), [page, isExample, files, current, projectName, fields, links, linkData, changes, undone, patch, unsaved, saved, hasDesign, openPage, addChange, addEdits, undo, redo, removeChange, clearChanges, save]);
}
