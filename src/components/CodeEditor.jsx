import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword], color: 'var(--accent-text)', fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--ok-text)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--warn-text)' },
  { tag: [tags.comment], color: 'var(--text-muted)', fontStyle: 'italic' },
  { tag: [tags.typeName, tags.className, tags.propertyName], color: 'var(--info-text)' },
  { tag: [tags.punctuation], color: 'var(--text-secondary)' },
]);

const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '12px',
    backgroundColor: 'var(--bg-elevated)',
    color: 'var(--text-primary)',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  },
  '.cm-scroller': { overflow: 'auto', fontFamily: 'inherit' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-card)',
    color: 'var(--text-muted)',
    borderRight: '1px solid var(--border-subtle)',
  },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent-soft) 55%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-primary)' },
  '.cm-cursor': { borderLeftColor: 'var(--text-primary)' },
  '.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--bg-card)',
    border: '1px solid var(--border-strong)',
    color: 'var(--text-primary)',
  },
});

/** The code editor that every suite shares. It starts again when `extensions` changes, so keep those stable. */
export default function CodeEditor({ value, onChange, onRun, extensions, ariaLabel, className = 'min-h-[180px]' }) {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const onRunRef = useRef(onRun);
  useEffect(() => {
    onChangeRef.current = onChange;
    onRunRef.current = onRun;
  });

  useEffect(() => {
    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: value || '',
        extensions: [
          // Ahead of the basic setup, where Ctrl+Enter adds a blank line.
          Prec.high(keymap.of([{ key: 'Mod-Enter', run: () => { onRunRef.current?.(); return Boolean(onRunRef.current); } }])),
          basicSetup,
          editorTheme,
          syntaxHighlighting(highlight),
          extensions,
          EditorView.contentAttributes.of({ 'aria-label': ariaLabel }),
          EditorView.updateListener.of((update) => { if (update.docChanged) onChangeRef.current?.(update.state.doc.toString()); }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extensions, ariaLabel]);

  // A change from outside goes through the editor's history, so Ctrl+Z takes it back.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) view.dispatch({ changes: { from: 0, to: current.length, insert: value || '' } });
  }, [value]);

  return <div ref={hostRef} className={`h-full w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] ${className}`} />;
}
