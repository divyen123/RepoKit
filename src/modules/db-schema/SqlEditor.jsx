import { PostgreSQL, sql } from '@codemirror/lang-sql';
import { useMemo } from 'react';
import CodeEditor from '../../components/CodeEditor.jsx';

export default function SqlEditor({ value, onChange, schemaSpec, onRun, ariaLabel = 'PostgreSQL SQL editor' }) {
  // Built again when the names to complete change.
  const extensions = useMemo(() => sql({ dialect: PostgreSQL, schema: schemaSpec || undefined, upperCaseKeywords: true }), [schemaSpec]);
  return <CodeEditor value={value} onChange={onChange} onRun={onRun} extensions={extensions} ariaLabel={ariaLabel} />;
}
