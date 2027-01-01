import { useEffect, useRef, useState } from 'react';
import { newName } from '../../../core/assets/kinds.js';

export function useMediaTest(open) {
  const model = useRef(null), pictures = useRef(new Map());
  const [pending, setPending] = useState(false), [error, setError] = useState(null);
  // A builder copy (or its undo history) may outlive the file in the optimiser.
  useEffect(() => {
    const previews = pictures.current;
    return () => {
      for (const item of previews.values()) URL.revokeObjectURL(item.url);
      previews.clear();
    };
  }, []);
  async function testAsset(asset) {
    const name = newName(asset), alt = name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ');
    setError(null);
    setPending(true);
    try {
      const poster = asset.kind === 'model' ? await model.current?.poster() : null;
      if (asset.kind === 'model' && !poster) throw new Error();
      const preview = poster || asset.result.blob;
      const picture = pictures.current.get(preview) || { url: URL.createObjectURL(preview) };
      pictures.current.set(preview, picture);
      open({
        name, media: { alt, src: picture.url, poster, blob: asset.result.blob, name },
        retain: () => { picture.inPage = true; },
        release: () => {
          if (picture.inPage) return;
          URL.revokeObjectURL(picture.url);
          pictures.current.delete(preview);
        },
      });
    } catch {
      setError({ id: asset.id, text: 'The preview is not ready. Wait for the file to finish drawing and try again.' });
    } finally { setPending(false); }
  }
  return { model, testAsset, pending, error };
}
