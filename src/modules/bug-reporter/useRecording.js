import { useEffect, useState } from 'react';
import { appendAction, MAX_ACTIONS, startPath } from '../../core/helper/playwright.js';
import { useLiveApp } from '../../hooks/useLiveApp.js';

/** A recording belongs to the current app and attaches only to the next successful capture. */
export function useRecording({ active, address, onMessage }) {
  const [supported, setSupported] = useState(false);
  const [draft, setDraft] = useState(null);
  const enabled = !!draft?.enabled;
  if (!active && enabled) setDraft({ ...draft, enabled: false });
  const stop = () => setDraft((old) => old && { ...old, enabled: false });
  const clear = () => setDraft(null);

  function receive(message, index, post) {
    if (message.type === 'here') {
      setSupported(!!message.canRecord);
      if (!message.canRecord) stop();
      else if (enabled && active) post({ type: 'record', enabled: true }, index);
    }
    if (message.type === 'recording') {
      setDraft((old) => old?.enabled && !old.path ? { ...old, path: startPath(message.path) } : old);
    }
    if (message.type === 'action' && active) {
      setDraft((old) => {
        if (!old?.enabled) return old;
        const actions = appendAction(old.actions, message.action);
        return { ...old, actions, enabled: actions.length < MAX_ACTIONS };
      });
    }
    if (message.type === 'picking') stop();
    if (message.type === 'report' && message.report?.page && message.report.box) clear();
    onMessage(message, draft);
  }
  const app = useLiveApp({ address, onMessage: receive });
  const { post } = app;
  useEffect(() => {
    if (!enabled || !active) return;
    post({ type: 'record', enabled: true });
    return () => post({ type: 'record', enabled: false });
  }, [enabled, active, post]);
  return {
    app, supported, draft, enabled, clear,
    toggle: enabled ? stop : () => setDraft({ enabled: true, actions: [], path: null }),
  };
}
