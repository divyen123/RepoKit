import { hideSecrets, shortAddress } from './requests.js';

// Turns a bug that somebody pointed at into a short text that a coding agent can act on without searching:
// { name, tag, component, file, line, parents: [{ name, file, line }], selector, html, page: { url, width, height, isDark }, box, area,
//   classes, isTailwind, errors: [{ kind, text, times, lines }], requests: [sent], picture }

export const PARTS = [['box', 'Sizes'], ['classes', 'Classes'], ['errors', 'Console'], ['requests', 'Requests'], ['html', 'HTML']];
export const REPORT_FIELDS = [
  { id: 'steps', label: 'Steps to reproduce', rows: 3, placeholder: 'Open the booking page\nClick Pay now' },
  { id: 'expected', label: 'Expected behavior', rows: 2, placeholder: 'I see a booking confirmation.' },
  { id: 'actual', label: 'Actual behavior', rows: 2, placeholder: 'The page stays on the payment screen.' },
];
export const REPORT_HINT = 'All fields are optional. Write one step per line and leave out sensitive details.';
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

// Notes can also contain pasted credentials in the middle of a sentence.
export function cleanNote(value) {
  const masked = value.trim().replace(/\r\n?/g, '\n')
    .replace(/(\bAuthorization:[ \t]*(?:Bearer[ \t]+|Basic[ \t]+)?)\S+/gi, '$1[hidden]')
    .replace(/(\b(?:password|passwd|secret|token|access_token|api[_-]?key)[ \t]*=[ \t]*)(?:"[^"\n]*"|'[^'\n]*'|[^\s&#]+)/gi, '$1[hidden]');
  return hideSecrets(masked);
}

function introduction(details) {
  const title = 'Fix this bug in the user interface';
  const fallback = `${title}: see the marked part.`;
  if (typeof details === 'string') {
    const note = cleanNote(details);
    return note ? `${title}: ${note}` : fallback;
  }
  const sections = [];
  for (const { id, label } of REPORT_FIELDS) {
    let value = cleanNote(details[id] || '');
    if (id === 'steps') {
      value = value.split('\n').map((line) => line.trim().replace(/^(?:[-*•]|\d+[.)])(?:\s+|$)/, ''))
        .filter(Boolean).map((step, i) => `${i + 1}. ${step}`).join('\n');
    }
    if (value) sections.push(`${label}\n${value}`);
  }
  return sections.length ? [`${title}.`, ...sections].join('\n\n') : fallback;
}

/** Only local file matches and short search terms go to Smart Context. Omit captured HTML and network data. */
export function bugSearch(report, files) {
  const known = Object.keys(files);
  const locations = [report, ...(report.parents || []).slice(0, 8)];
  const paths = locations.flatMap(({ file }) => {
    if (typeof file !== 'string') return [];
    const path = file.split(/[?#]/)[0].replaceAll('\\', '/').replace(/^\.\//, '');
    if (Object.hasOwn(files, path)) return [path];
    const possible = known.filter((key) => path.endsWith('/' + key) || key.endsWith('/' + path));
    return possible.length === 1 ? possible : [];
  });
  const terms = [report.component, report.name, report.selector].filter((s) => typeof s === 'string' && s)
    .map((s) => cut(oneLine(cleanNote(s)), 120)).join(' · ');
  return { task: `Find the code responsible for this UI bug and related tests. ${terms}`.trim(), paths: [...new Set(paths)] };
}

/** Accepts the original short note or a set of optional report fields. `without` lists evidence to omit. */
export function promptOf(report, details = '', without = []) {
  const { page, area, errors = [], requests = [], parents = [] } = report, has = (part) => !without.includes(part), where = place(report);
  const lines = [
    introduction(details), '',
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
