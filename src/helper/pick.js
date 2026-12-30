import { getElementAtPoint, isElementGrabbable } from 'react-grab/primitives';
import { promptOf, REPORT_FIELDS, REPORT_HINT } from '../core/helper/report.js';
import { nameOf } from '../page/frame.js';
import { copyText, make, makeBox } from './dock.js';
import css from './pick.css?inline';

const RED = '#d11a42', BLUE = '#2f7cf6', SMALLEST = 6;
let stop = null;

/**
 * Lets somebody click a part of the page and drag a red box over what is wrong. Gives { el, area }, or null when they
 * change their mind. Dragging at once does both.
 */
export function pickPart() {
  stop?.();
  return new Promise((resolve) => {
    const { host, root } = makeBox(css), canvas = make('canvas', { tabindex: '0', 'aria-label': 'Click a part of the page. Enter takes it, the arrow keys go to the box around it and back, Escape stops.' }), ink = canvas.getContext('2d'), words = make('span', {}, 'Click the part that looks wrong');
    const done = make('button', { type: 'button', class: 'main', onclick: () => finish(chosen ? { el: chosen, area: null } : null) }, 'Take this part'), bar = make('div', { class: 'bar', role: 'status' }, words, done, make('button', { type: 'button', onclick: () => finish(null) }, 'Cancel'));
    let chosen = null, over = null, from = null, area = null;
    const inside = [];
    root.append(canvas, bar); done.hidden = true; done.style.display = 'none';

    const at = (x, y) => getElementAtPoint(x, y, { filter: (el) => isElementGrabbable(el) && !el.closest('[data-rk-own]') });
    /** The part that fills the red box best: the one in its middle, or a box around that one. */
    function bestIn(box) {
      let best = null, most = 0;
      for (let el = at(box.x + box.width / 2, box.y + box.height / 2); el && el !== document.body; el = el.parentElement) {
        const { left, top, right, bottom, width, height } = el.getBoundingClientRect(), shared = Math.max(0, Math.min(right, box.x + box.width) - Math.max(left, box.x)) * Math.max(0, Math.min(bottom, box.y + box.height) - Math.max(top, box.y)), fit = shared / (width * height + box.width * box.height - shared);
        if (fit > most) { best = el; most = fit; }
      }
      return best;
    }
    function draw() {
      const scale = window.devicePixelRatio || 1, wide = window.innerWidth, tall = window.innerHeight;
      if (canvas.width !== Math.round(wide * scale) || canvas.height !== Math.round(tall * scale)) { canvas.width = Math.round(wide * scale); canvas.height = Math.round(tall * scale); }
      ink.setTransform(scale, 0, 0, scale, 0, 0); ink.clearRect(0, 0, wide, tall);
      const el = chosen || over;
      if (el) {
        const box = el.getBoundingClientRect(), label = nameOf(el);
        ink.strokeStyle = BLUE; ink.lineWidth = 2; ink.setLineDash(chosen ? [] : [5, 4]); ink.strokeRect(box.left, box.top, box.width, box.height); ink.setLineDash([]);
        ink.font = '600 12px system-ui, sans-serif'; const y = box.top > 22 ? box.top - 20 : box.bottom + 2; ink.fillStyle = BLUE; ink.fillRect(box.left - 1, y, ink.measureText(label).width + 12, 18); ink.fillStyle = '#fff'; ink.fillText(label, box.left + 5, y + 13);
      }
      if (area) { ink.strokeStyle = RED; ink.lineWidth = 3; ink.strokeRect(area.x, area.y, area.width, area.height); }
    }
    function finish(result) { stop = null; window.removeEventListener('resize', draw); window.removeEventListener('scroll', draw, true); host.remove(); resolve(result); }
    stop = () => finish(null);
    function choose(el) { chosen = el; words.textContent = 'Now drag a red box over what is wrong'; done.style.display = ''; done.hidden = false; draw(); }

    canvas.addEventListener('pointerdown', (event) => { from = { x: event.clientX, y: event.clientY }; canvas.setPointerCapture(event.pointerId); });
    canvas.addEventListener('pointermove', (event) => {
      if (from) { area = { x: Math.round(Math.min(from.x, event.clientX)), y: Math.round(Math.min(from.y, event.clientY)), width: Math.round(Math.abs(event.clientX - from.x)), height: Math.round(Math.abs(event.clientY - from.y)) }; if (area.width < SMALLEST && area.height < SMALLEST) area = null; } else if (!chosen) over = at(event.clientX, event.clientY);
      bar.toggleAttribute('data-low', event.clientY < 90); draw();
    });
    canvas.addEventListener('pointerup', (event) => {
      if (!from) return;
      const start = from;
      from = null;
      if (area) { const el = chosen || bestIn(area) || at(start.x, start.y); if (el) finish({ el, area }); else { area = null; draw(); } return; }
      const el = at(event.clientX, event.clientY);
      if (el) { inside.length = 0; choose(el); }
    });
    canvas.addEventListener('wheel', (event) => { event.preventDefault(); window.scrollBy(event.deltaX, event.deltaY); }, { passive: false });
    root.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') finish(null);
      else if (event.key === 'Enter' && event.target === canvas && (chosen || over)) finish({ el: chosen || over, area: null });
      else if (event.key === 'ArrowUp' && (chosen || over)?.parentElement && (chosen || over) !== document.body) { event.preventDefault(); inside.push(chosen || over); choose((chosen || over).parentElement); } else if (event.key === 'ArrowDown' && inside.length) { event.preventDefault(); choose(inside.pop()); }
    });
    window.addEventListener('resize', draw); window.addEventListener('scroll', draw, true);
    canvas.focus(); draw();
  });
}

/** Shows a finished report in the app itself, for when RepoKit is not around. */
export function showReport(report) {
  const { host, root } = makeBox(css), details = {}, text = make('pre', { tabindex: '0', 'aria-label': 'The prompt' }, promptOf(report, details));
  const fields = REPORT_FIELDS.map(({ id, label, rows, placeholder }) => make('label', {}, label, make('textarea', {
    rows, placeholder, autocomplete: 'off',
    oninput: (event) => { details[id] = event.target.value; text.textContent = promptOf(report, details); },
  })));
  const picture = report.picture && make('button', { type: 'button', onclick: () => { const link = make('a', { href: report.picture, download: 'bug.png' }); link.click(); } }, 'Save picture');
  const close = make('button', { type: 'button', onclick: () => host.remove() }, 'Close');
  const copy = make('button', { type: 'button', class: 'main', onclick: () => copyText(text.textContent, copy) }, 'Copy prompt');
  root.append(make('section', { class: 'card', 'aria-label': 'Bug report' },
    make('strong', {}, report.name), make('code', {}, report.file ? `${report.file}${report.line ? `:${report.line}` : ''}` : report.selector),
    make('p', {}, REPORT_HINT), fields, text, make('div', {}, close, picture, copy)));
  root.addEventListener('keydown', (event) => event.stopPropagation());
  fields[0].querySelector('textarea').focus();
}
