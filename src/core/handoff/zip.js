export async function createHandoffZip(files) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const folder = zip.folder('repokit-handoff');
  for (const [name, content] of Object.entries(files)) folder.file(name, content);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
