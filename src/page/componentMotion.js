// Bind to the preview only. Declarative styles handle entrance, hover, and exit.
export function watchComponentMotion(node, trigger) {
  if (trigger === 'scroll') {
    const observer = new IntersectionObserver(([entry]) => node.toggleAttribute('data-in-view', entry.isIntersecting));
    observer.observe(node);
    return () => observer.disconnect();
  }
  if (trigger === 'click') {
    function replay() {
      if (node.getAttribute('aria-disabled') === 'true') return;
      node.removeAttribute('data-play');
      void node.offsetWidth;
      node.setAttribute('data-play', '');
    }
    node.addEventListener('click', replay);
    return () => node.removeEventListener('click', replay);
  }
  if (trigger === 'pointer') {
    function move(event) {
      if (node.getAttribute('aria-disabled') === 'true') return;
      const rect = node.getBoundingClientRect();
      const ratio = (n) => String(Math.max(-1, Math.min(1, n * 2 - 1)));
      node.style.setProperty('--pull-x', ratio((event.clientX - rect.left) / (rect.width || 1)));
      node.style.setProperty('--pull-y', ratio((event.clientY - rect.top) / (rect.height || 1)));
      node.setAttribute('data-pull', '');
    }
    const release = () => node.removeAttribute('data-pull');
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerleave', release);
    node.addEventListener('pointercancel', release);
    return () => {
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerleave', release);
      node.removeEventListener('pointercancel', release);
    };
  }
}
