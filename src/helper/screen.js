import { nameOf } from '../page/frame.js';
import { shiftSources } from '../page/shiftSources.js';

// What a visitor sees, and what changed on it. Everything of the helper itself lies in a closed box and does not count.

const KEPT = 60, moves = [], jumps = [];
export const now = () => performance.now();
export const readLines = () => (document.body?.innerText || '').split('\n').map((line) => line.trim()).filter(Boolean);

const isReal = ({ type, attributeName, target }) => !(type === 'attributes' && /^(?:value|checked|data-rk.*)$/.test(attributeName)) && !(target.nodeType === 1 ? target : target.parentElement)?.closest('[data-rk-own]');

export function watchScreen() {
  const observer = window.PerformanceObserver?.supportedEntryTypes?.includes('layout-shift') && shiftSources();
  new MutationObserver((list) => {
    const at = now();
    for (const move of list) if (isReal(move)) {
      if (observer) observer.change(move, at);
      moves.push({ at, target: move.target.nodeType === 1 ? move.target : move.target.parentElement });
    }
    moves.splice(0, moves.length - KEPT);
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  if (!observer) return null;
  const history = [];
  let send;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) history.push(observer.read(entry));
    history.splice(0, history.length - KEPT);
    send?.(history);
    for (const { startTime, value, hadRecentInput, sources = [] } of list.getEntries()) jumps.push({ at: startTime, score: value, isExpected: hadRecentInput, parts: sources.filter(({ node }) => node?.nodeType === 1 && !node.closest('[data-rk-own]')).map(({ node, previousRect: a, currentRect: b }) => ({ name: nameOf(node), by: Math.round(Math.max(Math.abs(a.top - b.top), Math.abs(a.left - b.left))) })) });
    jumps.splice(0, jumps.length - KEPT);
  }).observe({ type: 'layout-shift', buffered: true });
  return (listener) => { send = listener; send(history); };
}

/** What changed since that moment: { isSeen, text }, where text is what a changed part says now. */
export function changeSince(since) {
  const list = moves.filter(({ at }) => at >= since), said = list.map(({ target }) => (target?.isConnected && !target.matches('html, head, head *, body') ? (target.innerText || '').trim().split('\n')[0] : '')).find((text) => text && text.length < 90);
  return { isSeen: list.length > 0, text: said || '' };
}

export function jumpSince(since) {
  const list = jumps.filter(({ at }) => at >= since - 20), parts = new Map();
  for (const { parts: moved } of list) for (const { name, by } of moved) if (by > 4 && !(parts.get(name) > by)) parts.set(name, by);
  return { score: list.reduce((sum, { score }) => sum + score, 0), isExpected: list.every(({ isExpected }) => isExpected), parts: [...parts].slice(0, 3).map(([name, by]) => ({ name, by })) };
}
