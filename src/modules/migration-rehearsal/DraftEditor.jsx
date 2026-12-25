import { PostgreSQL, sql } from '@codemirror/lang-sql';
import { EditorView, placeholder } from '@codemirror/view';
import { useEffect, useMemo, useRef, useState } from 'react';
import CodeEditor from '../../components/CodeEditor.jsx';

/** The editor for a change that is not a migration yet. It completes the names of `schema`, as `{ table: [columns] }`. */
export default function DraftEditor({ value, schema, onChange }) {
  const box = useRef(null), [isBlank] = useState(!value);
  const extensions = useMemo(() => [sql({ dialect: PostgreSQL, schema, upperCaseKeywords: true }), EditorView.lineWrapping, placeholder('ALTER TABLE …')], [schema]);
  // A change that was picked in the diagram is already written, so the keys stay with the film.
  useEffect(() => { if (isBlank) box.current.querySelector('.cm-content')?.focus({ preventScroll: true }); }, [isBlank]);
  return <div ref={box} className="h-full"><CodeEditor value={value} onChange={onChange} extensions={extensions} ariaLabel="Your change in SQL" className="min-h-0" /></div>;
}
