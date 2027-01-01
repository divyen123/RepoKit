// The two application versions are hypotheses. Only test explicit requirements at the migration boundaries.
const short = (id) => id.replace(/^public\./, '');
const ident = /^[a-zA-Z_][\w$]*$/;
const full = (table) => table.includes('.') ? table : 'public.' + table;

export function deploymentInputs(film, index, usage) {
  const scene = film.scenes[index], before = film.frames[scene.first - 1], after = film.frames[scene.last];
  const old = new Set(), next = new Set(), files = new Set();
  function suggest(frame, other, names) {
    for (const table of frame.tables) {
      const peer = other.tables.find((t) => t.uid === table.uid);
      if (peer === table) continue;
      const refs = usage?.tables[table.id], label = short(table.id);
      const changed = !peer || peer.id !== table.id;
      if (changed) names.add(label + '.*');
      for (const column of table.columns) {
        const counterpart = peer?.columns.find((c) => c.uid === column.uid);
        if (!counterpart || counterpart.name !== column.name || counterpart.type !== column.type ||
            counterpart.nullable !== column.nullable || counterpart.defaultValue !== column.defaultValue) names.add(label + '.' + column.name);
        for (const use of refs?.columns[column.name] || []) {
          files.add(use.path);
          names.add(label + '.' + column.name);
        }
      }
      for (const use of refs?.found || []) { files.add(use.path); names.add(label + '.*'); }
    }
  }
  suggest(before, after, old);
  suggest(after, before, next);
  // A column addition alone should still test whether the previous table name is present.
  for (const table of before.tables) {
    const peer = after.tables.find((t) => t.uid === table.uid);
    if (peer && peer !== table) { old.add(short(table.id) + '.*'); next.add(short(peer.id) + '.*'); }
  }
  return { old: [...old].join('\n'), next: [...next].join('\n'), files: [...files].sort() };
}

function requirements(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const insert = /^INSERT\s+([^\s()]+)\s*\(([^()]*)\)$/i.exec(line);
    const parts = (insert ? insert[1] : line).split('.');
    const columns = insert ? insert[2].split(',').map((c) => c.trim()) : [parts.pop()];
    if (parts.length < 1 || parts.length > 2 || !parts.every((p) => ident.test(p)) ||
        !columns.every((c) => ident.test(c) || (!insert && c === '*'))) return { invalid: line };
    return { id: full(parts.join('.')), columns, insert: !!insert };
  });
}

function check(needs, expected, actual) {
  const missing = new Set(), review = new Set(), tables = new Map(actual.tables.map((t) => [t.id, t]));
  const reference = new Map(expected.tables.map((t) => [t.id, t]));
  for (const rule of needs) {
    if (rule.invalid) { review.add('Check the format of “' + rule.invalid + '”'); continue; }
    const { id, columns, insert } = rule, table = tables.get(id), label = short(id);
    if (!table) {
      if (actual.views.has(id)) review.add('Check the view definition and write support for ' + label);
      else missing.add('Missing table ' + label);
      continue;
    }
    const origin = reference.get(id);
    if (origin && origin.uid !== table.uid) review.add(label + ' was recreated. Check the data.');
    for (const name of columns) {
      if (name === '*') continue;
      const column = table.columns.find((c) => c.name === name), wanted = origin?.columns.find((c) => c.name === name);
      const key = label + '.' + name;
      if (!column) missing.add('Missing column ' + key);
      else if (wanted && wanted.uid !== column.uid) review.add(key + ' was recreated.');
      else if (wanted && wanted.type !== column.type) review.add(`${key} expects ${wanted.type} but finds ${column.type}.`);
      else if (wanted && wanted.nullable !== column.nullable) review.add('Check null handling for ' + key);
    }
    if (insert) for (const c of table.columns) {
      if (!c.nullable && c.defaultValue == null && !c.generated && !/serial$/i.test(c.type) && !columns.includes(c.name)) {
        missing.add(`Insert omits required ${label}.${c.name}`);
      }
    }
  }
  const status = !needs.length ? 'No requirements' : missing.size ? 'Blocked' : review.size ? 'Review' : 'Fits';
  return { status, issues: [...missing, ...review] };
}

export function deploymentReport(film, index, inputs) {
  const scene = film.scenes[index], a = film.frames[scene.first - 1], b = film.frames[scene.last];
  const old = requirements(inputs.old), next = requirements(inputs.next);
  const checks = [check(old, a, a), check(old, a, b), check(next, b, a), check(next, b, b)];
  const notes = film.frames.slice(scene.first, scene.last + 1).flatMap((frame) => frame.notes.map((n) => n.text));
  const [start, databaseFirst, appFirst, finish] = checks.map((c) => c.status);
  let advice = 'Review the requirements and migration warnings before deciding the order.';
  if (!notes.length && start === 'Fits' && finish === 'Fits') {
    if (databaseFirst === 'Fits' && appFirst === 'Fits') advice = 'Both orders fit the listed requirements.';
    else if (databaseFirst === 'Fits') advice = 'Migrate first. The old version can use the migrated schema while the new version rolls out.';
    else if (appFirst === 'Fits') advice = 'Deploy the new app first. Retire old instances before migrating.';
    else if (databaseFirst === 'Blocked' && appFirst === 'Blocked') advice = 'Neither order fits. Add the new names alongside the old ones, backfill, switch the app, then remove the old names.';
  }
  return { migration: scene.title, advice, notes, checks: checks.map((c, i) => ({ app: i < 2 ? 'Old' : 'New', schema: i % 2 ? 'After' : 'Before', ...c })) };
}
