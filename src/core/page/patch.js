import { editRule } from './cssSource.js';
import { matchFile, readPlace, textOf } from './files.js';
import { startTags } from './html.js';
import { applyCuts, editClasses, editStyle, editText, findTag, isJsx, isMarkup, stillReads } from './tags.js';

// Turns the changes made on a page into new text for the project's files.
// A change is { id, kind: 'class' | 'rule' | 'inline' | 'text', src, sheet, selector, prop, value, drop, add, important, label, was }.

const REASONS = {
  noFile: 'The file is not in the open project.', noPlace: 'This part’s line in the code is not known.', noTag: 'The code has changed since the page was copied.', byCode: 'This class or style is made by code.',
  fromData: 'This text comes from data, not from the code.', noRule: 'The style rule was not found in the project.', kind: 'RepoKit can write to HTML, JSX and CSS files.', broken: 'The code could not be read after this change.', open: 'Open the project to save this change.',
};

/** The cut for a style rule. In an HTML file only the <style> blocks are searched. */
function ruleCut(text, path, change) {
  if (!isMarkup(path)) return editRule(text, change);
  for (const tag of startTags(text).filter(({ name }) => name === 'style')) {
    const cut = editRule(text.slice(tag.end, text.toLowerCase().indexOf('</style', tag.end)), change);
    if (cut) return [cut[0] + tag.end, cut[1] + tag.end, cut[2]];
  }
  return null;
}

/** Where in the project a change belongs: { path } or { reason }. */
export function fileOfChange(files, change) {
  if (change.manual) return { reason: change.manual };
  const paths = Object.keys(files || {});
  if (!paths.length) return { reason: REASONS.open };
  if (change.kind === 'rule') {
    const known = change.sheet && matchFile(paths, change.sheet), wanted = known && ruleCut(textOf(files, known), known, change);
    if (wanted) return { path: known };
    // A build tool can hide the name of the stylesheet, so look for the rule itself.
    const holders = paths.filter((path) => /\.(?:css|scss|less|pcss)$/i.test(path) && editRule(textOf(files, path), change));
    return holders.length === 1 ? { path: holders[0] } : { reason: REASONS.noRule };
  }
  const place = readPlace(change.src), path = place && matchFile(paths, place.file);
  if (!place) return { reason: REASONS.noPlace };
  if (!path) return { reason: REASONS.noFile };
  if (!isMarkup(path) && !isJsx(path)) return { reason: REASONS.kind };
  return place.line ? { path, line: place.line, column: place.column } : { reason: REASONS.noPlace };
}

/** Changes of one tag are joined, so that two of them never write over each other. */
function tagCuts(tag, changes) {
  const cuts = [], failed = [], classes = changes.filter(({ kind }) => kind === 'class'), inline = changes.filter(({ kind }) => kind === 'inline'), text = changes.findLast(({ kind }) => kind === 'text');
  const take = (made, list, reason) => { if (made) cuts.push(...made); else failed.push(...list.map((change) => ({ change, reason }))); };
  if (classes.length) {
    let drop = [], add = [];
    for (const change of classes) { drop = [...drop, ...change.drop.filter((name) => !add.includes(name))]; add = [...add.filter((name) => !change.drop.includes(name)), ...change.add]; }
    take(editClasses(tag, { drop, add }), classes, REASONS.byCode);
  }
  if (inline.length) take(editStyle(tag, Object.fromEntries(inline.map(({ prop, value, important }) => [prop, important ? `${value} !important` : value]))), inline, REASONS.byCode);
  if (text) take(editText(tag, text.value), [text], REASONS.fromData);
  return { cuts, failed };
}

/**
 * All changes as new file texts: { files: [{ path, before, after, changes }], left: [{ change, reason }] }.
 * `left` holds what has to be done by hand, and why.
 */
export function buildPatch(files, changes) {
  const byFile = new Map(), left = [];
  for (const change of changes) {
    const place = fileOfChange(files, change);
    if (place.reason) { left.push({ change, reason: place.reason }); continue; }
    if (!byFile.has(place.path)) byFile.set(place.path, []);
    byFile.get(place.path).push({ change, ...place });
  }
  const done = [];
  for (const [path, list] of byFile) {
    const before = textOf(files, path), written = [];
    const tags = Map.groupBy(list.filter((item) => item.change.kind !== 'rule'), (item) => `${item.line}:${item.column}`), cuts = [];
    for (const group of tags.values()) {
      const tag = findTag(before, path, group[0].line, group[0].column), own = group.map((item) => item.change);
      if (!tag) { left.push(...own.map((change) => ({ change, reason: REASONS.noTag }))); continue; }
      const made = tagCuts(tag, own);
      cuts.push(...made.cuts); left.push(...made.failed); written.push(...own.filter((change) => !made.failed.some((item) => item.change === change)));
    }
    let after = applyCuts(before, cuts);
    // Rules come last and one after the other, because two changes can touch the same rule.
    for (const { change } of list.filter((item) => item.change.kind === 'rule')) { after = applyCuts(after, [ruleCut(after, path, change)]); written.push(change); }
    if (!stillReads(after, path) && stillReads(before, path)) { left.push(...written.map((change) => ({ change, reason: REASONS.broken }))); continue; }
    if (after !== before) done.push({ path, before, after, changes: written });
  }
  return { files: done, left };
}
