export function createAnalysisCache() {
  const entries = new WeakMap();
  return {
    get(files, name, patternKey) {
      const entry = entries.get(files);
      return entry && entry.name === name && entry.patternKey === patternKey ? entry.result : null;
    },
    set(files, name, patternKey, result) {
      entries.set(files, { name, patternKey, result });
    },
  };
}
