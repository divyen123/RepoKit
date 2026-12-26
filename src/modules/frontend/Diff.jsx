import { hunks } from '../../core/page/hunks.js';

/** The lines of a file that change, with a little of what is around them. */
export default function Diff({ path, before, after, around }) {
  return <pre tabIndex={0} aria-label={`Changes in ${path}`} className="rk-scroll rk-fe-diff">{hunks(before, after, around).map((group) => <span key={group.line} data-line={group.line}>{group.rows.map(({ type, text }, i) => <code key={i} data-type={type}>{text || ' '}</code>)}</span>)}</pre>;
}
