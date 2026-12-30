import { isRollbackFile, rollbackSection } from '../sqlText.js';

const TABLE_WORK = /\b(?:create|alter|drop|rename)\s+(?:unlogged\s+)?table\b/i;
const MIGRATION_FOLDER = /(?:^|[/_-])(?:migrations?|migrate|drizzle|flyway|changelogs?|versions)(?:$|[/_-])/i;
const OTHER_FOLDER = /(?:^|\/)(?:seeds?|fixtures?|tests?|__tests__|queries|examples?|samples?|docs?|backups?)(?:\/|$)/i;
const VERSION = /^v?(\d+(?:[._-]\d+)*)(?![a-z\d])/i;
const STARTS_FIRST = /^(?:init|initial|schema|base|baseline|setup|structure|create)(?![a-z])/i;

/** `0003_add_plan.sql`, `prisma/migrations/2024_init/migration.sql` and `2024-01-02_x/up.sql` each name one migration. */
function describe(path) {
  const parts = path.split('/'), file = parts.pop();
  const name = /^(?:migration|up)\.sql$/i.test(file) && parts.length ? parts.pop() : file.replace(/(?:[._-]up)?\.sql$/i, '');
  // Some projects keep one folder per year or per release.
  while (/^v?\d[\d._-]*$/i.test(parts.at(-1) || '')) parts.pop();
  const version = name.match(VERSION)?.[1] || '';
  const words = name.replace(VERSION, '').replace(/^R__/, '').replace(/[\s._-]+/g, ' ').trim() || name;
  return { path, folder: parts.join('/'), name, version, title: words[0].toUpperCase() + words.slice(1) };
}

function compareVersions(a, b) {
  const left = a.version.split(/[._-]/).map(Number), right = b.version.split(/[._-]/).map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if ((left[i] || 0) !== (right[i] || 0)) return (left[i] || 0) - (right[i] || 0);
  }
  return 0;
}

/** Runs 2 before 10. A file without a number runs last, unless its name says it sets things up. */
function compareMigrations(a, b) {
  const rank = (m) => (m.version ? 1 : STARTS_FIRST.test(m.name) ? 0 : 2);
  return rank(a) - rank(b) || compareVersions(a, b) || a.path.localeCompare(b.path, 'en', { numeric: true });
}

function pairRollback(path, files) {
  const inline = rollbackSection(files[path].content);
  if (inline) return { sql: inline, path };
  const stem = path.replace(/(?:[._-]up)?\.sql$/i, '');
  const candidates = [stem + '.down.sql', stem + '.rollback.sql', stem + '.undo.sql', stem + '.revert.sql'];
  if (/[._-]up\.sql$/i.test(path)) candidates.unshift(path.replace(/up\.sql$/i, 'down.sql'));
  if (/(?:^|\/)(?:up|migration)\.sql$/i.test(path)) candidates.unshift(path.replace(/(?:up|migration)\.sql$/i, 'down.sql'));
  if (/(?:^|\/)V\d[\d._]*__/i.test(path)) candidates.unshift(path.replace(/(^|\/)V(?=\d[\d._]*__)/i, '$1U'));
  const paired = candidates.find((name) => typeof files[name]?.content === 'string');
  return paired ? { sql: rollbackSection(files[paired].content) || files[paired].content, path: paired } : null;
}

/** Folders that hold SQL migrations, the most likely one first. `files` is a loaded project. */
export function findMigrationSets(files) {
  const folders = new Map();
  for (const [path, file] of Object.entries(files || {})) {
    if (!/\.sql$/i.test(path) || isRollbackFile(path) || typeof file?.content !== 'string') continue;
    const migration = { ...describe(path), sql: file.content, rollback: pairRollback(path, files) };
    if (!folders.has(migration.folder)) folders.set(migration.folder, []);
    folders.get(migration.folder).push(migration);
  }
  const sets = [];
  for (const [folder, migrations] of folders) {
    const working = migrations.filter((m) => TABLE_WORK.test(m.sql)).length;
    if (!working) continue;
    const numbered = migrations.filter((m) => m.version).length / migrations.length;
    const score = (MIGRATION_FOLDER.test(folder) ? 100 : 0) - (OTHER_FOLDER.test(folder) ? 60 : 0) + 40 * numbered + Math.min(20, working);
    sets.push({ id: folder || '.', folder, migrations: migrations.sort(compareMigrations), score });
  }
  return sets.sort((a, b) => b.score - a.score || a.folder.localeCompare(b.folder));
}

/** The files that can ask the database for something: all but the migrations and the scripts that undo them. */
export function findCode(files, sets) {
  const migrations = new Set(sets.flatMap((set) => set.migrations.map((m) => m.path)));
  return Object.values(files).filter(({ path, content }) => typeof content === 'string' && !migrations.has(path) && !(/\.sql$/i.test(path) && isRollbackFile(path)));
}
