import { StreamLanguage } from '@codemirror/language';
import CodeEditor from '../../components/CodeEditor.jsx';

/** JSON in colour, with brackets that close and indent themselves. */
const json = StreamLanguage.define({
  name: 'json',
  startState: () => ({ depth: 0 }),
  token(stream, state) {
    if (stream.eatSpace()) return null;
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return stream.match(/^\s*:/, false) ? 'propertyName' : 'string';
    if (stream.match(/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/)) return 'number';
    if (stream.match(/^(?:true|false)\b/)) return 'bool';
    if (stream.match(/^null\b/)) return 'null';
    const char = stream.next();
    if (char === '{' || char === '[') state.depth += 1;
    if (char === '}' || char === ']') state.depth = Math.max(0, state.depth - 1);
    return /[{}[\],:]/.test(char) ? 'punctuation' : 'invalid';
  },
  indent: (state, textAfter, context) => Math.max(0, state.depth - (/^\s*[}\]]/.test(textAfter) ? 1 : 0)) * context.unit,
  languageData: { closeBrackets: { brackets: ['{', '[', '"'] }, indentOnInput: /^\s*[}\]]$/ },
});
const EXTENSIONS = [json];

export default function JsonEditor(props) {
  return <CodeEditor {...props} extensions={EXTENSIONS} className="" />;
}
