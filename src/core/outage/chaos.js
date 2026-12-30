/** Network Chaos matches a substring. Keep just the fixed path, never a query, parameter or origin. */
export function outagePreset(route, how) {
  if (!route?.address || !how || how === 'works') return null;
  const path = route.address.replace(/^(?:https?:)?\/\/[^/]+/i, '').split(/[?#]/)[0];
  const only = path.split(/[:*[{]/)[0];
  if (!only.startsWith('/') || only.length < 2) return null;
  if (how === 'hang') return { only, label: 'Time out', change: { wait: 'timeout' } };
  if (how === 'crash' || how === 'down') return { only, label: 'No connection', change: { answer: 'offline' } };
  return { only, label: '500 once', change: { answer: 'once' } };
}
