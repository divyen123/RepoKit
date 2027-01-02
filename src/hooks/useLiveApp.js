import { useCallback, useEffect, useRef, useState } from 'react';

const CALL_MS = 250, PATIENCE_MS = 5000;

/** Reads an address the way people type it. Only addresses that a frame can show: { address } or { error }. */
export function readAddress(text) {
  const typed = text.trim();
  if (!typed) return { error: 'Type the address of your app, such as localhost:3000.' };
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed : `${/^(?:localhost|127\.|\[|[\w.-]+\.(?:localhost|test))/i.test(typed) ? 'http' : 'https'}://${typed}`);
    if (!/^https?:$/.test(url.protocol)) throw new Error('protocol');
    if (url.origin === window.location.origin) return { error: 'That is RepoKit itself. Type the address of your app.' };
    return { address: url.href };
  } catch { return { error: 'That is not an address. Try localhost:3000.' }; }
}

const isHere = (address) => /^(?:localhost|127\.[\d.]+|\[::1\]|.+\.localhost)$/.test(new URL(address).hostname);
/** Browsers ask before a website may open something on this computer. True when the answer was no, or is still missing. */
async function isKeptOut(address, states) {
  if (!isHere(address) || isHere(window.location.href)) return false;
  // The name of this permission changed, and other browsers have none.
  for (const name of ['loopback-network', 'local-network-access']) try { return states.includes((await navigator.permissions.query({ name })).state); } catch { /* not known here */ }
  return false;
}

/**
 * Talks to the helper in the frames of an app. `onMessage(message, index, post)` gets everything the helper says, and can answer.
 * `address` is null for an example, which runs in a frame without an address of its own.
 */
export function useLiveApp({ address, onMessage, onFrameLoad }) {
  const frames = useRef([]), latest = useRef(onMessage), timers = useRef([]), [status, setStatus] = useState({ key: null, step: 'waiting' });
  useEffect(() => { latest.current = onMessage; });

  const post = useCallback((message, index = null) => {
    // A frame without an address of its own has no name that a message could be sent to.
    const to = address ? new URL(address).origin : '*';
    frames.current.forEach((frame, i) => { if (frame && (index === null || index === i)) try { frame.contentWindow.postMessage({ repokit: 'order', ...message }, to); } catch { /* the frame shows something else */ } });
  }, [address]);

  useEffect(() => {
    const hear = (event) => {
      const index = frames.current.findIndex((frame) => frame && frame.contentWindow === event.source);
      if (index < 0 || event.data?.repokit !== 'helper' || event.origin !== (address ? new URL(address).origin : 'null')) return;
      if (event.data.type === 'here') { clearInterval(timers.current[index]); setStatus({ key: address, step: 'here' }); }
      latest.current(event.data, index, post);
    };
    window.addEventListener('message', hear);
    const running = timers.current;
    return () => { window.removeEventListener('message', hear); running.forEach(clearInterval); };
  }, [address, post]);

  /** Calls until the helper answers. Goes on the frame's onLoad. */
  const greet = useCallback((index) => {
    // A measurement belongs to one document, even when navigation keeps the same frame and address.
    if (onFrameLoad) {
      setStatus({ key: address, step: 'waiting' });
      onFrameLoad(index);
    }
    const began = Date.now(), settle = (step) => setStatus((old) => (old.key === address && old.step === 'here' ? old : { key: address, step }));
    const giveUp = async (states, otherwise) => { if (address && await isKeptOut(address, states)) { clearInterval(timers.current[index]); settle('blocked'); } else if (otherwise) settle(otherwise); };
    clearInterval(timers.current[index]);
    const call = () => { if (Date.now() - began > PATIENCE_MS) { clearInterval(timers.current[index]); giveUp(['denied', 'prompt'], 'silent'); } else post({ type: 'hello' }, index); };
    giveUp(['denied']);
    timers.current[index] = setInterval(call, CALL_MS);
    call();
  }, [address, post, onFrameLoad]);
  const frameRef = useCallback((index) => (frame) => { frames.current[index] = frame; }, []);

  return { frameRef, greet, post, step: status.key === address ? status.step : 'waiting' };
}
