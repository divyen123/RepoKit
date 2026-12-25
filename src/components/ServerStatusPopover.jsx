import { Cloud, CloudOff, Loader2, LogOut, Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useSaas } from '../context/useSaas.js';
import GlideSelect from './GlideSelect.jsx';

export default function ServerStatusPopover({ open, onToggle, containerRef, buttonRef }) {
  const {
    serverStatus,
    serverText,
    user,
    projects,
    activeProjectId,
    setActiveProjectId,
    activeProject,
    authError,
    setAuthError,
    busy,
    checkConnection,
    login,
    signup,
    logout,
    createProject,
  } = useSaas();

  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newProjectName, setNewProjectName] = useState('');

  const waiting = serverStatus === 'checking' || serverStatus === 'waking';
  const dotColor = serverStatus === 'online' && user
    ? 'var(--ok-text)'
    : serverStatus === 'online'
      ? 'var(--warn-text)'
      : serverStatus === 'failing'
        ? 'var(--err-text)'
        : 'var(--text-muted)';

  const pillLabel = serverStatus === 'checking'
    ? 'Checking…'
    : serverStatus === 'waking'
      ? 'Waking up…'
      : serverStatus === 'offline'
        ? 'Local'
        : serverStatus === 'failing'
          ? 'Server problem'
          : user
            ? (activeProject?.name || 'Signed in')
            : 'Server ready';

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const res = mode === 'login'
      ? await login({ email, password })
      : await signup({ name, email, password });
    if (res.ok) {
      setPassword('');
    }
  }

  async function handleCreateProject(e) {
    e.preventDefault();
    const trimmed = newProjectName.trim();
    if (!trimmed) return;
    const res = await createProject(trimmed);
    if (res.ok) setNewProjectName('');
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={onToggle}
        aria-label={`Server connection status: ${pillLabel}`}
        aria-expanded={open}
        aria-controls="saas-server-popover"
        className="rk-transition inline-flex h-8 max-w-[168px] items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        {waiting ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
        ) : (
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} aria-hidden="true" />
        )}
        <span className="truncate">{pillLabel}</span>
      </button>

      {open && (
        <div
          id="saas-server-popover"
          role="dialog"
          aria-label="RepoKit server and account"
          className="rk-header-popover rk-header-popover-panel right-0 w-80"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {serverStatus === 'online' ? (
                <Cloud className="h-4 w-4 text-[var(--ok-text)]" aria-hidden="true" />
              ) : (
                <CloudOff className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              )}
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {serverText.title}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {serverText.detail}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void checkConnection()}
              disabled={waiting}
              title="Retry server connection"
              aria-label="Retry server connection"
              className="rk-ws-icon-btn h-7 w-7"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${waiting ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>

          {(serverStatus === 'offline' || serverStatus === 'waking') && (
            <p className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
              <strong>Repository Hub</strong>, <strong>Outage Lab</strong>, <strong>Migration Rehearsal</strong> and <strong>Growth Lab</strong> stay 100% browser-only. Prompt Manager, Team .env, and DB Schema work in memory until the server is running.
            </p>
          )}

          {serverStatus === 'failing' && (
            <p role="alert" className="mt-3 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--err-text)]">{authError}</p>
          )}

          {serverStatus === 'online' && !user && (
            <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
              <div className="mb-2.5 flex gap-1 rounded-lg bg-[var(--bg-elevated)] p-1">
                {['login', 'signup'].map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    aria-pressed={mode === tab}
                    onClick={() => { setMode(tab); setAuthError(''); }}
                    className={`flex-1 rounded-md py-1 text-[11px] font-medium ${
                      mode === tab
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab === 'login' ? 'Sign in' : 'Create account'}
                  </button>
                ))}
              </div>
              <form onSubmit={handleAuthSubmit} className="space-y-2">
                {mode === 'signup' && (
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    aria-label="Full name"
                    className="h-8 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                )}
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  aria-label="Email address"
                  className="h-8 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="password"
                  required
                  minLength={mode === 'signup' ? 10 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'Password (10+ characters)' : 'Password'}
                  aria-label="Password"
                  className="h-8 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                {authError && <p role="alert" className="text-[11px] text-[var(--err-text)]">{authError}</p>}
                <button type="submit" disabled={busy} className="rk-cta rk-ws-btn w-full justify-center disabled:opacity-50">
                  {busy ? 'Working…' : mode === 'login' ? 'Sign in' : 'Create account'}
                </button>
                <p className="text-[10px] text-[var(--text-muted)]">
                  Sessions use HTTP-only cookies — never saved to localStorage.
                </p>
              </form>
            </div>
          )}

          {serverStatus === 'online' && user && (
            <div className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[var(--text-primary)]">{user.name}</p>
                  <p className="truncate text-[11px] text-[var(--text-muted)]">{user.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void logout()}
                  disabled={busy}
                  className="rk-ws-ghost-btn inline-flex items-center gap-1 text-[11px]"
                >
                  <LogOut className="h-3 w-3" aria-hidden="true" /> Sign out
                </button>
              </div>

              <div>
                <p className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">Active project</p>
                {projects.length > 0 ? (
                  <GlideSelect
                    options={projects.map((p) => ({ value: p.id, label: p.name, tag: p.role }))}
                    value={activeProjectId}
                    onChange={setActiveProjectId}
                    ariaLabel="Active SaaS project"
                    showTags
                    size="sm"
                    radius={8}
                    menuWidth={260}
                    className="w-full"
                    surfaceColor="var(--bg-elevated)"
                    highlightColor="var(--bg-hover)"
                  />
                ) : !authError && (
                  <p className="text-[11px] text-[var(--text-muted)]">No projects yet — create one below.</p>
                )}
              </div>

              <form onSubmit={handleCreateProject} className="flex gap-1.5">
                <input
                  type="text"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="New project name…"
                  aria-label="New project name"
                  className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <button type="submit" disabled={busy || !newProjectName.trim()} className="rk-dna-button inline-flex h-8 shrink-0 items-center gap-1 disabled:opacity-45">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Create
                </button>
              </form>
              {authError && <p role="alert" className="text-[11px] text-[var(--err-text)]">{authError}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
