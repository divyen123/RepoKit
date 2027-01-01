// Keep the button and the card's text native. Only their artwork belongs on the canvas.
export function makeFrame(canvas, options, onAction) {
  const button = options.id === 'liquid', card = options.id === 'hologram';
  const root = document.createElement(button ? 'button' : card ? 'article' : 'div');
  root.className = 'rk-scene-art';
  root.dataset.kind = options.id;
  canvas.setAttribute('aria-hidden', 'true');
  root.append(canvas);
  let title;
  if (button) {
    root.type = 'button';
    root.onclick = onAction;
  } else if (!card) {
    root.setAttribute('role', 'img');
  }
  if (button || card) {
    title = document.createElement('span');
    root.append(title);
    if (card) {
      const line = document.createElement('small');
      line.textContent = 'MEMBER    /    001';
      root.append(line);
    }
  }
  function style(settings) {
    root.style.setProperty('--art-base', settings.base);
    root.style.setProperty('--art-tint', settings.tint);
    root.style.setProperty('--art-glint', settings.highlight);
    if (title) {
      title.textContent = settings.text.trim() || (button ? 'Get started' : 'Spectrum');
      root.style.borderRadius = settings.radius + 'px';
    }
    if (!button) {
      root.tabIndex = settings.pointer ? 0 : -1;
      root.setAttribute('aria-label', (title?.textContent || settings.label) +
        (settings.pointer ? '. Use arrow keys to move the view and Home to centre.' : ''));
    }
  }
  return { root, style };
}
