export function sameAuditSource(source, analysis, files, name, patternKey) {
  return Boolean(source && source.analysis === analysis && source.files === files &&
    source.name === name && source.patternKey === patternKey);
}
