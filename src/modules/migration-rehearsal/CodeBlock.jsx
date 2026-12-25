import { useMemo } from 'react';

const SQL_PARTS = /(--.*$|\/\*.*?(?:\*\/|$))|('(?:[^']|'')*')|\b(create|alter|drop|add|rename|table|column|constraint|primary|foreign|key|references|unique|check|default|not|null|to|type|using|set|update|insert|into|values|delete|from|select|where|and|or|index|on|if|exists|cascade|view|as|begin|commit|do|with|returning)\b/gi;
const PART_KINDS = ['comment', 'text', 'word'];

/** Colors the comments, texts and keywords of one line of SQL. */
function paint(line) {
  const parts = [];
  let end = 0;
  for (const match of line.matchAll(SQL_PARTS)) {
    const kind = PART_KINDS[match.slice(1).findIndex(Boolean)];
    parts.push(line.slice(end, match.index), <b key={match.index} data-kind={kind}>{match[0]}</b>);
    end = match.index + match[0].length;
  }
  return [...parts, line.slice(end)];
}

/**
 * Lines of code with their numbers. `marks` are the lines that matter now, as `{ line, endLine }`, and `stops`
 * the ones a click on leads to `onPick`.
 */
export default function CodeBlock({ text, first = 1, marks, stops = [], tone, label, isSql = false, onPick, ref }) {
  const lines = useMemo(() => text.split('\n').map((line) => (isSql ? paint(line) : line)), [text, isSql]);
  const covers = (ranges, number) => ranges.some((r) => r.line <= number && number <= r.endLine);
  return (
    <pre ref={ref} className="rk-code" data-tone={tone} tabIndex={0} aria-label={label}
      onClick={onPick && ((event) => { const line = Number(event.target.closest('[data-stop]')?.dataset.line); if (line) onPick(line); })}>
      {lines.map((line, i) => (
        <span key={first + i} data-line={first + i} data-marked={covers(marks, first + i) || undefined} data-stop={covers(stops, first + i) || undefined}>
          <i aria-hidden="true">{first + i}</i>{line}{'\n'}
        </span>
      ))}
    </pre>
  );
}

const AROUND = 1;

/** One line of a file, with the lines around it. */
export function Excerpt({ content, line, tone }) {
  if (!content) return null;
  const all = content.split(/\r?\n/), first = Math.max(1, line - AROUND), lines = all.slice(first - 1, line + AROUND);
  const indent = Math.min(...lines.filter((text) => text.trim()).map((text) => text.match(/^\s*/)[0].length));
  return <CodeBlock text={lines.map((text) => text.slice(Number.isFinite(indent) ? indent : 0)).join('\n')} first={first} marks={[{ line, endLine: line }]} tone={tone} label={`Line ${line}`} />;
}
