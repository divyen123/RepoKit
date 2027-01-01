// A rate is an assumption about how often one route runs, never an observed metric.
export const MAX_RATE = 1000000;
export const validRate = (value) => (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= MAX_RATE;

export function simulateTraffic(costs, rates) {
  let requests = 0, before = 0, after = 0;
  const endpoints = costs.map(({ id, name, base, current }) => {
    const rate = rates.get(id) ?? 1;
    if (!validRate(rate)) throw new Error('Invalid request rate');
    const rpm = Number(rate), original = base * rpm, revised = current * rpm;
    requests += rpm; before += original; after += revised;
    return { id, name, rpm, before: Math.round(original), after: Math.round(revised), saved: Math.round(original - revised) };
  });
  return {
    requests, before: Math.round(before), after: Math.round(after), saved: Math.round(before - after),
    percent: before > 0 ? Math.round((before - after) / before * 1000) / 10 : null, endpoints,
  };
}
