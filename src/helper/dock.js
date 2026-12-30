import { LEVERS } from '../core/helper/chaos.js';
import { asFetch, retryStatus, shortAddress, verdictsOf } from '../core/helper/requests.js';
import css from './dock.css?inline';

/** Builds elements without writing HTML, because pages may forbid that. */
export function make(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) if (name.startsWith('on')) el.addEventListener(name.slice(2), value); else if (value !== false && value !== null && value !== undefined) el.setAttribute(name, value === true ? '' : value);
  el.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return el;
}
/** A closed box on top of the page. Styles of the page don't get in, and styles of the box don't get out. */
export function makeBox(styles) {
  const host = make('div', { 'data-rk-own': true }), root = host.attachShadow({ mode: 'closed' }), sheet = new CSSStyleSheet();
  sheet.replaceSync(styles); root.adoptedStyleSheets = [sheet];
  document.documentElement.append(host);
  return { host, root };
}
export const copyText = async (text, button) => { const was = button.textContent; try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = 'Not allowed here'; } setTimeout(() => { button.textContent = was; }, 1500); };

const stateOf = (sent) => (sent.endAt === undefined ? 'waiting' : sent.isAborted ? 'stopped' : sent.error ? 'failed' : `${sent.status}, ${Math.round(sent.endAt - sent.sentAt)} ms`);

/** The small bar in the corner of the app: the levers, every request, and what the page did with the answers. */
export function openDock({ session, tools = [] }) {
  const { host, root } = makeBox(css), dock = make('div', { class: 'dock' });
  let isOpen = false, isHidden = false, next = 0;
  const SIDE = 'repokit:side', keep = (side) => { try { if (side !== undefined) sessionStorage.setItem(SIDE, side); return sessionStorage.getItem(SIDE) || ''; } catch { return side || ''; } };
  dock.dataset.side = keep();
  root.append(dock);

  const lever = ([name, title, options]) => make('div', { class: 'lever', role: 'group', 'aria-label': title }, make('span', {}, title), make('div', {}, options.map(([value, label]) => make('button', { type: 'button', 'aria-pressed': String(session.levers[name] === value), onclick: () => session.setLevers({ [name]: value }) }, label)), name === 'wait' && session.levers.wait === 'pin' && make('button', { type: 'button', onclick: session.release }, 'Let them go')));
  const ask = (sent) => make('div', { class: 'ask' }, make('div', {}, make('code', { title: sent.url }, `${sent.method} ${sent.operation || shortAddress(sent.url, location.origin)}`), make('small', { title: sent.by && `Sent in ${sent.by.file}:${sent.by.line}` }, stateOf(sent)), make('button', { type: 'button', onclick: (event) => copyText(asFetch(sent), event.target) }, 'Copy as fetch')), verdictsOf(sent).map(({ tone, text }) => make('p', { 'data-tone': tone }, text)));
  const only = make('input', { type: 'text', placeholder: 'Only addresses with…', 'aria-label': 'Only addresses with', oninput: () => session.setLevers({ only: only.value }) });

  function draw() {
    const wrong = session.requests.flatMap(verdictsOf).filter(({ tone }) => tone === 'wrong').length, isOn = LEVERS.some(([name]) => session.levers[name] !== 'normal');
    host.style.display = isHidden ? 'none' : '';
    if (!isOpen) { dock.replaceChildren(make('button', { type: 'button', class: 'tab', 'aria-label': 'Open RepoKit', onclick: () => { isOpen = true; draw(); } }, isOn && make('i'), 'RepoKit', wrong > 0 && make('b', {}, String(wrong)))); return; }
    const at = dock.querySelector('.list')?.scrollTop || 0, isTyping = root.activeElement === only;
    if (!isTyping) only.value = session.levers.only;
    const retry = retryStatus(session.requests, session.levers.answer === 'once');
    dock.replaceChildren(make('section', { class: 'panel', 'aria-label': 'RepoKit' },
      make('header', {}, make('strong', {}, 'RepoKit'), make('button', { type: 'button', 'aria-label': 'Move to the other side', title: 'Move to the other side', onclick: () => { dock.dataset.side = keep(dock.dataset.side === 'right' ? '' : 'right'); } }, '⇄'), tools.map(([label, run]) => make('button', { type: 'button', onclick: run }, label)), make('button', { type: 'button', onclick: session.clear }, 'Clear'), make('button', { type: 'button', 'aria-label': 'Close', onclick: () => { isOpen = false; draw(); } }, '×')),
      make('div', { class: 'levers' }, LEVERS.map(lever), only),
      make('div', { class: 'list' },
        retry && make('p', { role: 'status' }, make('strong', {}, retry.title), ' · ', retry.text),
        session.requests.length ? session.requests.toReversed().map(ask) : !retry && make('p', {}, 'Use your app. Every request it sends shows up here.'))));
    dock.querySelector('.list').scrollTop = at;
    if (isTyping) only.focus();
  }
  draw();
  return { draw: () => { cancelAnimationFrame(next); next = requestAnimationFrame(draw); }, hide: (hidden) => { isHidden = hidden; draw(); } };
}
