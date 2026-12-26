import { hideSecrets, shortAddress } from './requests.js';

// Turns a bug that somebody pointed at into a short text that a coding agent can act on without searching:
// { name, tag, component, file, line, parents: [{ name, file, line }], selector, html, page: { url, width, height, isDark }, box, area,
//   classes, isTailwind, errors: [{ kind, text, times, lines }], requests: [sent], picture }

export const PARTS = [['box', 'Sizes'], ['classes', 'Classes'], ['errors', 'Console'], ['requests', 'Requests'], ['html', 'HTML']];
const cut = (text, most) => (text.length > most ? `${text.slice(0, most)}… (${text.length - most} more characters)` : text), place = ({ file, line }) => (file ? `${file}${line ? `:${line}` : ''}` : ''), oneLine = (text) => text.replace(/\s+/g, ' ').trim();

/** The four sides, as short as CSS would write them. */
export function sides([top, right, bottom, left]) {
  if (top === bottom && right === left) return top === right ? `${top}` : `${top} ${right}`;
  return right === left ? `${top} ${right} ${bottom}` : `${top} ${right} ${bottom} ${left}`;
}

function boxLines({ x, y, width, height, padding, border, margin, styles }) {
  return [`Box: ${width} × ${height}px at x ${x}, y ${y}. Padding ${sides(padding)}, border ${sides(border)}, margin ${sides(margin)}.`, styles.length ? `Styles: ${styles.map(([name, value]) => `${name}: ${value}`).join('; ')}` : ''];
}
function requestLines(sent) {
  const result = sent.error ? sent.error : sent.status;
  return [`- ${sent.method} ${hideSecrets(shortAddress(sent.url))}${sent.operation ? ` (${sent.operation})` : ''}: ${result}${sent.by ? `, sent in ${place(sent.by)}` : ''}`, sent.body ? `  sent: ${cut(oneLine(hideSecrets(sent.body)), 300)}` : '', sent.answer ? `  got: ${cut(oneLine(hideSecrets(sent.answer)), 300)}` : ''];
}

/** `without` are ids of PARTS to leave out. */
export function promptOf(report, note = '', without = []) {
  const { page, area, errors = [], requests = [], parents = [] } = report, has = (part) => !without.includes(part), where = place(report);
  const lines = [
    `Fix this bug in the user interface: ${note.trim() || 'see the marked part.'}`, '',
    where ? `Code: ${where}${report.component ? `, component ${report.component}` : ''}` : `Code: the file is not known${report.component ? `, component ${report.component}` : ''}. Find it by the selector and the HTML.`,
    `Part: ${report.name}`,
    parents.length ? `Used in: ${parents.map((parent) => `${parent.name || 'a component'}${place(parent) ? ` (${place(parent)})` : ''}`).join(', ')}` : '',
    `Selector: ${report.selector}`,
    `Page: ${hideSecrets(page.url)} at ${page.width} × ${page.height}px${page.isDark ? ', dark' : ''}`,
    area ? `Marked area: ${area.width} × ${area.height}px at x ${area.x}, y ${area.y}${area.names.length ? `. It also covers ${area.names.join(', ')}` : ''}` : '',
    ...(has('box') ? boxLines(report.box) : []),
    has('classes') && report.classes ? `${report.isTailwind ? 'Tailwind classes' : 'Classes'}: ${report.classes}` : '',
    has('classes') && report.parentClasses ? `Classes of the box around it: ${report.parentClasses}` : '',
    ...(has('html') ? [`HTML: ${cut(oneLine(hideSecrets(report.html)), 400)}`] : []),
    ...(has('errors') && errors.length ? ['', 'Console:', ...errors.flatMap(({ text, times, lines: at }) => [`- ${cut(oneLine(hideSecrets(text)), 260)}${times > 1 ? ` (${times} times)` : ''}`, ...at.slice(0, 3).map((line) => `  at ${line.name ? `${line.name} ` : ''}${place(line)}`)])] : []),
    ...(has('requests') && requests.length ? ['', 'Failed requests:', ...requests.flatMap(requestLines)] : []),
  ];
  return `${lines.filter((line, i) => line || (lines[i + 1] && i > 0 && lines[i - 1] !== '' && (i === 1 || /:$/.test(lines[i + 1])))).join('\n').trim()}\n`;
}

/** The requests that belong into a report: those that failed, the newest last. */
export const failedOf = (requests, most = 3) => requests.filter(({ endAt, isAborted, error, status, thrown }) => endAt !== undefined && !isAborted && (error || status >= 400 || thrown?.length)).slice(-most);
