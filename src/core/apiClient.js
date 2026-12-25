import { requestLog } from './requestLog.js';
import { isHosted, mayBeWaking } from './serverCheck.js';

// A hosted server that fell asleep answers after about a minute.
const defaultTimeout = () => (isHosted(globalThis.location?.hostname) ? 75_000 : 15_000);

export function getApiBaseUrl() {
  const configured = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_API_URL : '';
  return String(configured || '').replace(/\/$/, '');
}

/** The host requests go to: the RepoKit server, or this page's own address when it passes them on. */
export function getApiHost() {
  const here = globalThis.location?.href;
  return here ? new URL(getApiBaseUrl() || '/', here).host : '';
}

export async function apiRequest(path, { method = 'GET', body, headers = {}, timeoutMs = defaultTimeout() } = {}) {
  const base = getApiBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  const finish = requestLog.start({ method, path, body, size: payload?.length || 0, host: getApiHost() });
  let status = 'failed', data = null;
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      credentials: 'include',
      signal: controller.signal,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: payload,
    });
    const text = await res.text();
    let fromServer = true; // false for a page that its host shows while the server wakes up
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      fromServer = false;
    }
    if (res.ok && fromServer) {
      status = 'ok';
      return data;
    }
    const waking = res.ok || (!data?.error && mayBeWaking(res));
    status = waking ? 'failed' : 'refused';
    const message = waking ? 'The server is still waking up. Try again in a minute.' : `Request failed (${res.status})`;
    throw Object.assign(new Error(data?.error || message), { status: res.ok ? 503 : res.status });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('The server took too long to answer. Try again in a minute.');
    if (error.name === 'TypeError') throw new Error('No connection to the server. Check your internet and try again.');
    throw error;
  } finally {
    clearTimeout(timer);
    finish(status, data);
  }
}
