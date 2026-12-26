import { drawPage } from './picture.js';

const TALLEST = 4200, GAP = 40, EDGE = 44, HEAD = 64, INK = '#17202b', BAD = '#d11a42', FONT = 'system-ui, "Segoe UI", sans-serif';

/** One picture with all screens side by side, everything that was found marked with its number, and the list below. */
export async function drawGrid(screens, items, title, scale = 0.6) {
  const pages = [];
  for (const { doc, label, width } of screens) pages.push({ label, width, canvas: await drawPage(doc, { height: TALLEST, scale }) });
  const lines = items.flatMap((item, i) => [`${i + 1}. ${item.name}${item.places.length > 1 ? ` and ${item.places.length - 1} more` : ''}: ${item.screens[0].text}${item.screens.length > 1 ? ` On ${item.screens.map(({ label }) => label.toLowerCase()).join(', ')}.` : ''}`, `    ${item.selector}`]);
  const canvas = document.createElement('canvas'), ink = canvas.getContext('2d'), tall = Math.max(...pages.map((page) => page.canvas.height));
  canvas.width = pages.reduce((sum, page) => sum + page.canvas.width, EDGE * 2 + GAP * (pages.length - 1)); canvas.height = EDGE + HEAD + tall + 50 + lines.length * 24 + EDGE;
  ink.fillStyle = '#e9edf1'; ink.fillRect(0, 0, canvas.width, canvas.height);
  ink.fillStyle = INK; ink.font = `600 22px ${FONT}`; ink.fillText(title, EDGE, EDGE + 4);
  let left = EDGE;
  pages.forEach((page, at) => {
    const top = EDGE + HEAD;
    ink.fillStyle = INK; ink.font = `600 17px ${FONT}`; ink.fillText(`${page.label}, ${page.width}px`, left, top - 12);
    ink.drawImage(page.canvas, left, top);
    items.forEach((item, i) => {
      const seen = item.screens.find(({ id }) => id === screens[at].id);
      for (const { box } of seen?.boxes || []) {
        if (box.y > TALLEST) continue;
        const x = left + Math.max(0, box.x) * scale, y = top + box.y * scale, width = Math.min(box.width, screens[at].width - Math.max(0, box.x)) * scale, text = String(i + 1);
        ink.strokeStyle = BAD; ink.lineWidth = 2.5; ink.strokeRect(x, y, Math.max(6, width), Math.max(6, box.height * scale));
        ink.font = `700 14px ${FONT}`; ink.fillStyle = BAD; ink.fillRect(x - 1, y - 19, ink.measureText(text).width + 12, 19); ink.fillStyle = '#fff'; ink.fillText(text, x + 5, y - 5);
      }
    });
    left += page.canvas.width + GAP;
  });
  lines.forEach((line, i) => { ink.fillStyle = i % 2 ? '#51606f' : INK; ink.font = i % 2 ? `14px ui-monospace, Consolas, monospace` : `600 16px ${FONT}`; ink.fillText(line, EDGE, EDGE + HEAD + tall + 50 + i * 24); });
  return new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
}
