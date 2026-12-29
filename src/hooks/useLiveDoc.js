import { useState } from 'react';

/**
 * The document of the page that a module shows: [doc, setDoc]. It is null while there is none. When a frame is taken away,
 * for example because people go to another module, a document stays behind that has no window. Asking it for a style fails,
 * and that would take the whole module down.
 */
export function useLiveDoc(isOn) {
  const [doc, setDoc] = useState(null);
  return [isOn && doc?.defaultView ? doc : null, setDoc];
}
