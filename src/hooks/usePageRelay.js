import { useCallback, useEffect, useRef, useState } from 'react';

const CHANNEL = 'repokit:page', ANSWER_MS = 400, GIVE_UP_MS = 60_000;
const isTarget = () => Boolean(window.opener) && window.location.hash.startsWith('#/ui-check');

/**
 * Receives a page from the bookmark. The bookmark opens a new tab, but the project is often open in another one:
 * that tab then takes the page, and this one says so. Nothing here reads the page, see core/page/delivery.js for that.
 */
export function usePageRelay({ canTake, onSent }) {
  const [status, setStatus] = useState(() => ({ step: isTarget() ? 'waiting' : 'idle' })), latest = useRef({ canTake, onSent });
  useEffect(() => { latest.current = { canTake, onSent }; });

  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL), me = crypto.randomUUID(), answers = [], { opener } = window;
    const accept = (sent) => { latest.current.onSent(sent); setStatus({ step: 'idle' }); };
    channel.onmessage = ({ data }) => {
      if (data?.ask && data.ask !== me && latest.current.canTake) channel.postMessage({ here: me, to: data.ask });
      else if (data?.to !== me) return;
      else if (data.here) answers.push(data.here);
      else if (data.page) accept(data.page);
    };
    let timer = 0;
    const listen = (event) => {
      if (event.source !== opener || event.data?.repokit !== 'page') return;
      clearInterval(timer);
      channel.postMessage({ ask: me });
      setTimeout(() => {
        if (!answers.length || latest.current.canTake) { accept(event.data.page); return; }
        channel.postMessage({ page: event.data.page, to: answers[0] });
        setStatus({ step: 'passed', take: () => accept(event.data.page) });
      }, ANSWER_MS);
    };
    if (isTarget()) {
      window.addEventListener('message', listen);
      // Who opened this tab is not known yet, so this says nothing but "ready".
      const call = () => { try { opener.postMessage({ repokit: 'ready' }, '*'); } catch { /* it was closed */ } };
      call();
      timer = setInterval(call, 250);
      setTimeout(() => { clearInterval(timer); setStatus((old) => (old.step === 'waiting' ? { step: 'idle' } : old)); }, GIVE_UP_MS);
    }
    return () => { clearInterval(timer); window.removeEventListener('message', listen); channel.close(); };
  }, []);

  return { ...status, dismiss: useCallback(() => setStatus({ step: 'idle' }), []) };
}
