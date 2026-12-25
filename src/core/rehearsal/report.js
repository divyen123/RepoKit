import { oldNames } from './verdict.js';
import { screenName } from './words.js';

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const count = (files) => { const screens = files.filter((f) => f.screen).length, others = files.length - screens; return [screens && plural(screens, 'screen'), others && plural(others, 'other file')].filter(Boolean).join(' and '); };

function heading(name) {
  if (!name.now) return `${name.label} was dropped`;
  return name.kind === 'table' ? `${name.label} is now ${name.now.table}` : `${name.label} is now ${name.now.table}.${name.now.column}`;
}

/** What to change in the code before the last migration can go live, grouped by old name. For a ticket or a coding agent. */
export function buildFixList({ project, film, judged, draft = '' }) {
  const names = oldNames(judged), migrations = film.scenes.filter((s) => s.path).length, sure = judged.filter((f) => f.old.some((o) => o.sure)), unsure = judged.filter((f) => f.old.length && !f.old.some((o) => o.sure));
  const lines = [`# Code that still uses old database names${project ? ` in ${project}` : ''}`, '',
    `After ${plural(migrations, 'migration')}${migrations < film.scenes.length ? ' and the draft below' : ''}, ${sure.length ? `${count(sure)} ${sure.length === 1 ? 'asks' : 'ask'} for names that are gone${unsure.length ? `, and ${count(unsure)} may` : ''}` : `${count(unsure)} may ask for names that are gone`}.`];
  for (const name of names) {
    const users = judged.filter((f) => f.old.some((o) => o.id === name.id)), places = new Map();
    for (const file of users) for (const old of file.old) if (old.id === name.id) for (const s of old.steps) if (s.own) places.set(`${s.path}:${s.line}`, s);
    const scene = film.scenes[film.frames[name.since].scene], affected = users.filter((f) => f.screen);
    lines.push('', `## ${heading(name)}`, '', `Changed by ${scene.path ? `\`${scene.path}\`` : 'the draft migration'}${name.sure ? '.' : '. The code may mean something else by this name, so check first.'}`, '');
    for (const { path, line, text } of [...places.values()].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)) lines.push(`- [ ] \`${path}:${line}\` ${text}`);
    if (affected.length) lines.push('', `Screens to check afterwards: ${affected.map((f) => `${screenName(f.path)} (\`${f.path}\`)`).join(', ')}`);
  }
  if (draft.trim()) lines.push('', '## Draft migration', '', '```sql', draft.trim(), '```');
  return `${lines.join('\n')}\n`;
}
