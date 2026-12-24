export function sameImpactSource(source, analysis, files) {
  return Boolean(source && source.analysis === analysis && source.files === files);
}
