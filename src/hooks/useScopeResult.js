import { useMemo } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { compareScope } from '../core/handoff/scope.js';

const NO_UNREAD = [];
// Agent Handoff and Repository DNA show the same comparison, so it runs once for both. A WeakMap
// releases it with the project's files.
const cache = new WeakMap();

function compareOnce(start, now) {
  const known = cache.get(now.files);
  if (known && known.start === start && Object.keys(now).every((key) => known.now[key] === now[key])) return known.result;
  const result = compareScope(start, now);
  cache.set(now.files, { start, now, result });
  return result;
}

/** What changed since the starting point. `result` is null until the project has been read again. */
export function useScopeResult(analysis, isBusy = false) {
  const { state } = useWorkspace();
  const { repoName, files, ignorePatterns: ignore, loadedAt } = state, { start } = state.scope;
  const unread = state.loadStats.unread || NO_UNREAD;
  const isReadAgain = Boolean(start && repoName && Date.parse(start.readAt) !== loadedAt);
  const result = useMemo(
    () => (isReadAgain && !isBusy ? compareOnce(start, { files, unread, ignore, analysis }) : null),
    [isReadAgain, isBusy, start, files, unread, ignore, analysis],
  );
  return { start, unread, isReadAgain, result };
}
