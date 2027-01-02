const advice = {
  image: ['Image loaded', 'Set width and height on images or reserve their aspect-ratio before loading.'],
  font: ['Font loaded', 'Match the fallback font metrics with size-adjust and set a stable line-height.'],
  content: ['Content inserted', 'Reserve space with a placeholder or a min-height on the loading region.'],
  style: ['Style or text changed', 'Check late CSS and text wrapping. Reserve the final height before showing content.'],
  other: ['Cause uncertain', 'Inspect preceding elements for a size change. Use transforms for motion.'],
};

// Resource events can be delivered just after the frame. Prefer specific evidence over generic mutations.
export function shiftHint(at, signals) {
  const nearby = signals.filter((s) => s.at >= at - 350 && s.at <= at + 50);
  const nearest = (items) => items.sort((a, b) => Math.abs(at - a.at) - Math.abs(at - b.at))[0];
  const event = nearest(nearby.filter((s) => s.kind === 'image' || s.kind === 'font')) || nearest(nearby);
  const [cause, fix] = advice[event?.kind] || advice.other;
  return { cause, fix, at: event?.at ?? null };
}

const validRect = (r) => r && [r.x, r.y, r.width, r.height].every(Number.isFinite);

// Only take known fields from the running frame, especially for SVG attributes.
export function readShifts(entries) {
  const pick = ({ x, y, width, height }) => ({ x, y, width, height });
  return entries.slice(-60).flatMap((e) => {
    if (!Number.isFinite(e?.at) || !Number.isFinite(e.score) || !Number.isFinite(e.width) || !Number.isFinite(e.height)
      || !Array.isArray(e.parts) || typeof e.hint?.cause !== 'string' || typeof e.hint.fix !== 'string'
      || (e.hint.at !== null && !Number.isFinite(e.hint.at))) return [];
    const parts = e.parts.slice(0, 8).filter((p) => typeof p?.tag === 'string' && validRect(p.before) && validRect(p.after))
      .map((p) => ({ tag: p.tag, before: pick(p.before), after: pick(p.after) }));
    return [{ ...e, parts }];
  });
}

export function shiftTimeline(entries, hideInput) {
  const ordered = entries.filter((e) => !hideInput || !e.isExpected).sort((a, b) => a.at - b.at);
  const end = Math.max(1, ...ordered.map((s) => s.at));
  return ordered.map((entry) => {
    const parts = entry.parts.map((p) => {
      const dx = Math.round(p.after.x - p.before.x), dy = Math.round(p.after.y - p.before.y);
      return { ...p, dx, dy, distance: Math.round(Math.hypot(dx, dy)) };
    }).sort((a, b) => b.distance - a.distance);
    return { ...entry, parts, position: entry.at / end * 100 };
  });
}
