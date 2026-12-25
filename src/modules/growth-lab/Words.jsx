import { Fragment } from 'react';
import { kindOf } from '../../core/growth/words.js';

/** A sentence from words.js, with the names between backticks in code type. */
export default function Words({ text }) {
  return text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
}

/** A line in a file, which opens in Repository DNA if the file belongs to the open project. */
export function Place({ path, line, onOpenFile }) {
  const text = <>{path}{line ? <b>:{line}</b> : null}</>;
  return onOpenFile
    ? <button type="button" className="rk-growth-place" title="Show this file in Repository DNA" onClick={() => onOpenFile(path)}>{text}</button>
    : <span className="rk-growth-place">{text}</span>;
}

/** `GET /api/orders`, or `Function sendInvoices()` for code that no route calls. A long path breaks after a slash. */
export function RouteName({ route }) {
  return <><em>{kindOf(route)}</em> {route.path.match(/^\/?[^/]*\/*|[^/]+\/*/g).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</>;
}
