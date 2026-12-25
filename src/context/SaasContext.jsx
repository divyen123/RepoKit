import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../core/apiClient.js';
import { describeServer, findServer, isHosted } from '../core/serverCheck.js';
import { SaasContext } from './useSaas.js';

const HOSTED = isHosted(window.location.hostname);

export function SaasProvider({ children }) {
  const [serverStatus, setServerStatus] = useState('checking'); // checking | waking | online | failing | offline
  const [user, setUser] = useState(null);
  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState('');
  const [authError, setAuthError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadProjects = useCallback(async () => {
    const res = await apiRequest('/api/projects');
    const list = Array.isArray(res?.projects) ? res.projects : [];
    setProjects(list);
    setActiveProjectId((prev) => (list.some((p) => p.id === prev) ? prev : list[0]?.id || ''));
    return list;
  }, []);

  const clearAccount = useCallback(() => {
    setUser(null);
    setProjects([]);
    setActiveProjectId('');
  }, []);

  const checkConnection = useCallback(async () => {
    setServerStatus('checking');
    setAuthError('');
    const found = await findServer((timeoutMs) => apiRequest('/api/health', { timeoutMs }), {
      hosted: HOSTED && navigator.onLine, // without internet there is nothing to wait for
      onWaking: () => setServerStatus('waking'),
    });
    if (found === 'offline') {
      clearAccount();
      setServerStatus('offline');
      return { online: false };
    }
    let status = 'online';
    try {
      const me = await apiRequest('/api/auth/me');
      setUser(me.user);
      await loadProjects();
    } catch (err) {
      if (err.status === 401) clearAccount();
      else {
        setAuthError(err.message);
        status = 'failing'; // the server answers, but nobody knows who is signed in
      }
    }
    setServerStatus(status); // last, so people who are signed in never see the sign-in form first
    return { online: true };
  }, [clearAccount, loadProjects]);

  useEffect(() => {
    const timer = setTimeout(() => { void checkConnection(); }, 0);
    return () => clearTimeout(timer);
  }, [checkConnection]);

  // The installed app can start without internet, so look again as soon as it is back.
  useEffect(() => {
    if (serverStatus !== 'offline') return undefined;
    window.addEventListener('online', checkConnection);
    return () => window.removeEventListener('online', checkConnection);
  }, [serverStatus, checkConnection]);

  const login = useCallback(async ({ email, password }) => {
    setBusy(true);
    setAuthError('');
    try {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setUser(res.user);
      setServerStatus('online');
      await loadProjects();
      return { ok: true };
    } catch (err) {
      setAuthError(err.message || 'Sign in failed.');
      return { ok: false, error: err.message };
    } finally {
      setBusy(false);
    }
  }, [loadProjects]);

  const signup = useCallback(async ({ name, email, password }) => {
    setBusy(true);
    setAuthError('');
    try {
      const res = await apiRequest('/api/auth/signup', {
        method: 'POST',
        body: { name, email, password },
      });
      setUser(res.user);
      setServerStatus('online');
      await loadProjects();
      return { ok: true };
    } catch (err) {
      setAuthError(err.message || 'Sign up failed.');
      return { ok: false, error: err.message };
    } finally {
      setBusy(false);
    }
  }, [loadProjects]);

  const logout = useCallback(async () => {
    setBusy(true);
    setAuthError('');
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
      clearAccount();
    } catch (err) {
      setAuthError(`You are still signed in. ${err.message}`);
    } finally {
      setBusy(false);
    }
  }, [clearAccount]);

  const createProject = useCallback(async (name) => {
    setBusy(true);
    setAuthError('');
    try {
      const res = await apiRequest('/api/projects', {
        method: 'POST',
        body: { name },
      });
      const created = res.project;
      setProjects((prev) => [...prev, created]);
      setActiveProjectId(created.id);
      return { ok: true, project: created };
    } catch (err) {
      setAuthError(err.message || 'Could not create project.');
      return { ok: false, error: err.message };
    } finally {
      setBusy(false);
    }
  }, []);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId],
  );

  const value = useMemo(() => ({
    serverStatus,
    serverText: describeServer(serverStatus, HOSTED),
    user,
    projects,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    authError,
    setAuthError,
    busy,
    isConnected: serverStatus === 'online' && Boolean(user) && Boolean(activeProject),
    checkConnection,
    loadProjects,
    login,
    signup,
    logout,
    createProject,
  }), [
    serverStatus,
    user,
    projects,
    activeProject,
    activeProjectId,
    authError,
    busy,
    checkConnection,
    loadProjects,
    login,
    signup,
    logout,
    createProject,
  ]);

  return <SaasContext.Provider value={value}>{children}</SaasContext.Provider>;
}
