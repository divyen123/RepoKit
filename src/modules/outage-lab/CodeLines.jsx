const AROUND = 1, MOST_LINES = 14;

/** A few lines of a file with the important ones marked. */
export default function CodeLines({ content, line, to = line }) {
  if (!content) return null;
  const all = content.split(/\r?\n/), first = Math.max(1, line - AROUND);
  const last = Math.min(all.length, Math.max(to, line) + AROUND, first + MOST_LINES - 1);
  const lines = all.slice(first - 1, last), indent = Math.min(...lines.filter((text) => text.trim()).map((text) => text.match(/^\s*/)[0].length));
  return (
    <pre className="rk-code-lines" tabIndex={0} aria-label={`Lines ${first} to ${last}`}>
      {lines.map((text, i) => {
        const number = first + i;
        return <span key={number} data-marked={number >= line && number <= Math.max(to, line)}><i aria-hidden="true">{number}</i>{text.slice(Number.isFinite(indent) ? indent : 0) || ' '}{'\n'}</span>;
      })}
    </pre>
  );
}
