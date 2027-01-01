import { createElement, useCallback, useEffect, useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { bindings, tabEntries } from '../../../core/assets/components/design.js';
import { componentCss } from '../../../core/assets/components/effects.js';
import { structure } from '../../../core/assets/components/structure.js';
import { motionTriggers } from '../../../core/assets/motion/bindings.js';
import { watchComponentMotion } from '../../../page/componentMotion.js';

function render(element, values, events, scope, key) {
  if (typeof element === 'string') return element;
  if (element.key) return values[element.key];
  const { tag, part, attrs, children } = element;
  const props = { key, className: part || scope, ...(scope && { ref: events.root, 'data-exiting': events.exiting }) };
  for (const [name, value] of Object.entries(attrs)) {
    props[name] = name.startsWith('on') ? events[value] : value?.key ? values[value.key] : value;
  }
  return createElement(tag, props, ...children.map((child, i) => render(child, values, events, undefined, i)));
}

function navigate(event) {
  const tabs = [...event.currentTarget.parentElement.children], at = tabs.indexOf(event.currentTarget);
  const next = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: tabs.length - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  const tab = tabs[(next + tabs.length) % tabs.length];
  tab.focus();
  tab.click();
}

const trigger = (event) => event.currentTarget.parentElement;

export default function Preview({ design, state = 'default', mini = false, onAction, running = true, scopePrefix = 'kit-preview-', exiting }) {
  const id = useId(), [index, setIndex] = useState(0), [gone, setGone] = useState(false);
  const root = useCallback((node) => {
    if (mini || !running || !node) return;
    const listeners = [...motionTriggers(design)].map((trigger) => watchComponentMotion(node, trigger));
    return () => listeners.forEach((stop) => stop?.());
  }, [design, mini, running]);
  const { type, base } = design;
  const scope = (mini ? 'kit-mini-' : scopePrefix) + design.id;
  const count = type === 'tabs' ? tabEntries(base.items).length : 1;
  const values = bindings(design, state, id, Math.min(index, count - 1));
  const events = {
    root, exiting,
    action: onAction, dismiss: () => setGone(true), navigate,
    escape: (event) => { if (event.key === 'Escape') trigger(event).setAttribute('data-silent', ''); },
    show: (event) => trigger(event).removeAttribute('data-silent'),
  };
  for (let i = 0; i < count; i++) events[`select${i}`] = () => setIndex(i);

  useEffect(() => {
    if (mini || gone || !running || !base.seconds || values.blocked) return undefined;
    const timer = setTimeout(() => setGone(true), base.seconds * 1000);
    return () => clearTimeout(timer);
  }, [base.seconds, gone, mini, running, values.blocked]);

  if (gone) return <button className="rk-dna-button" type="button" onClick={() => setGone(false)}><RotateCcw /> Replay notification</button>;
  return (
    <>
      <style>{componentCss(design, scope, false, !mini && running)}</style>
      {render(structure(design), values, events, scope)}
    </>
  );
}
