import { Check, Eye, EyeOff, KeyRound, Link2, RefreshCw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import ImpactLink from '../../components/ImpactLink.jsx';
import PinButton from '../../components/PinButton.jsx';
import { useFollow } from '../../context/FollowContext.js';
import { envTarget } from '../../core/pin.js';
import { useSaas } from '../../context/useSaas.js';
import { apiRequest } from '../../core/apiClient.js';
import TokenList from './TokenList.jsx';

const VIEWS = [['secrets', 'Secrets'], ['tokens', 'CLI Tokens']];

export default function VaultPanel({ onShowImpact }) {
  const { relation } = useFollow();
  const { isConnected, activeProject, serverStatus, serverText } = useSaas();
  const [view, setView] = useState('secrets');
  const [vaultKeys, setVaultKeys] = useState([]);
  const [tokens, setTokens] = useState(null);
  const [revealedValues, setRevealedValues] = useState({});
  const [auditInfo, setAuditInfo] = useState(null);
  const [envName, setEnvName] = useState('development');
  const [keyName, setKeyName] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [patLabel, setPatLabel] = useState('');
  const [oneTimeNotice, setOneTimeNotice] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const projectId = activeProject?.id;

  const refreshVault = useCallback(async () => {
    if (!projectId) return;
    setBusy(true);
    setErrorMsg('');
    try {
      if (view === 'tokens') {
        const data = await apiRequest(`/api/projects/${projectId}/tokens`);
        setTokens(Array.isArray(data?.tokens) ? data.tokens : []);
      } else {
        const data = await apiRequest(`/api/projects/${projectId}/env`);
        setVaultKeys(Array.isArray(data?.keys) ? data.keys : []);
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }, [projectId, view]);

  useEffect(() => {
    if (!isConnected || !projectId) return;
    const timer = setTimeout(() => { void refreshVault(); }, 0);
    return () => clearTimeout(timer);
  }, [isConnected, projectId, refreshVault]);

  if (!isConnected) {
    return (
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">PostgreSQL Encrypted Vault</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {serverStatus === 'online'
                ? 'Sign in and select a project in the top-right header pill to sync encrypted secrets, audit logs, share links, and CLI tokens.'
                : `${serverText.hint} sign in from the top-right header pill to enable live AES-256-GCM vault sync.`}
            </p>
          </div>
          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
            {serverStatus === 'online' ? 'Sign in to sync' : 'Offline · Local matrix'}
          </span>
        </div>
      </section>
    );
  }

  async function handleSaveSecret(e) {
    e.preventDefault();
    if (!keyName.trim() || !secretValue) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await apiRequest(
        `/api/projects/${projectId}/env/${encodeURIComponent(envName.trim().toLowerCase())}/${encodeURIComponent(keyName.trim().toUpperCase())}`,
        { method: 'PUT', body: { value: secretValue } },
      );
      setStatusMsg(`Encrypted and saved ${keyName.trim().toUpperCase()} (${envName}).`);
      setKeyName('');
      setSecretValue('');
      await refreshVault();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleReveal(row) {
    const cellId = `${row.environment}:${row.keyName}`;
    if (revealedValues[cellId]) {
      setRevealedValues((prev) => {
        const next = { ...prev };
        delete next[cellId];
        return next;
      });
      return;
    }
    setErrorMsg('');
    try {
      const res = await apiRequest(
        `/api/projects/${projectId}/env/${encodeURIComponent(row.environment)}/${encodeURIComponent(row.keyName)}/reveal`,
        { method: 'POST' },
      );
      setRevealedValues((prev) => ({ ...prev, [cellId]: res.value }));
      setStatusMsg(`Revealed ${row.keyName} in ${row.environment} (logged to audit chain).`);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleShare(row) {
    setErrorMsg('');
    try {
      const res = await apiRequest(
        `/api/projects/${projectId}/env/${encodeURIComponent(row.environment)}/${encodeURIComponent(row.keyName)}/share`,
        { method: 'POST', body: { ttlMinutes: 60 } },
      );
      setOneTimeNotice(`One-time share token (60m, shown once): ${res.token}`);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleCreatePat(e) {
    e.preventDefault();
    if (!patLabel.trim()) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiRequest(`/api/projects/${projectId}/tokens`, {
        method: 'POST',
        body: { label: patLabel.trim(), allowedEnvs: ['development', 'staging'], expiresInDays: 30 },
      });
      setOneTimeNotice(`CLI PAT token (shown once): ${res.token}`);
      setPatLabel('');
      await refreshVault();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleCancelToken(token) {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await apiRequest(`/api/projects/${projectId}/tokens/${token.id}`, { method: 'DELETE' });
      setTokens((prev) => prev.filter(({ id }) => id !== token.id));
      setOneTimeNotice((prev) => (prev.includes(token.tokenPrefix) ? '' : prev));
      setStatusMsg(`Cancelled “${token.label}”. It no longer works.`);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadAudit() {
    if (auditInfo) {
      setAuditInfo(null);
      return;
    }
    setErrorMsg('');
    try {
      const res = await apiRequest(`/api/projects/${projectId}/audit`);
      setAuditInfo(res);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  return (
    <section className="flex h-full min-h-[260px] flex-col gap-3 overflow-hidden rounded-xl border border-[var(--ok-border)] bg-[var(--bg-card)] p-4 lg:min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--ok-text)]" aria-hidden="true" />
          <h2 className="truncate text-xs font-semibold text-[var(--text-primary)]">
            Live Vault · {activeProject.name} ({activeProject.role})
          </h2>
          <span className="rounded-full bg-[var(--ok-bg)] px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--ok-text)]">
            AES-256-GCM
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-pressed={Boolean(auditInfo)}
            onClick={handleLoadAudit}
            className={`rk-dna-button inline-flex items-center gap-1 whitespace-nowrap text-[11px] ${
              auditInfo ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : ''
            }`}
          >
            Audit Log
          </button>
          <button type="button" onClick={() => void refreshVault()} disabled={busy} className="rk-dna-button inline-flex items-center gap-1 whitespace-nowrap text-[11px]">
            <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" /> Sync
          </button>
        </div>
      </div>

      <div className="rk-dna-segment self-start" role="group" aria-label="Show in the vault">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => { setView(id); setStatusMsg(''); }}>{label}</button>
        ))}
      </div>

      {view === 'secrets' && <form onSubmit={handleSaveSecret} autoComplete="off" className="space-y-2">
        <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-2">
          <input
            type="text"
            value={envName}
            onChange={(e) => setEnvName(e.target.value)}
            placeholder="development"
            aria-label="Vault environment"
            className="h-8 w-full min-w-0 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <input
            type="text"
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="SECRET_KEY"
            aria-label="Vault key name"
            className="h-8 w-full min-w-0 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 font-mono-code text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <div className="flex items-center gap-2">
          <input
            type="password"
            name="vault_secret_value"
            autoComplete="new-password"
            data-lpignore="true"
            value={secretValue}
            onChange={(e) => setSecretValue(e.target.value)}
            placeholder="Secret value (encrypted server-side)"
            aria-label="Vault secret value"
            className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 font-mono-code text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <button type="submit" disabled={busy || !keyName.trim() || !secretValue} className="rk-cta rk-ws-btn h-8 shrink-0 whitespace-nowrap px-3 disabled:opacity-45">
            Save Encrypted
          </button>
        </div>
      </form>}

      {view === 'tokens' && <form onSubmit={handleCreatePat} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={patLabel}
          onChange={(e) => setPatLabel(e.target.value)}
          placeholder="CLI token label (dev/staging, 30d)"
          aria-label="Personal access token label"
          className="h-8 min-w-56 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />
        <button type="submit" disabled={!patLabel.trim()} className="rk-dna-button inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap disabled:opacity-45">
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> Create CLI Token
        </button>
      </form>}

      {statusMsg && (
        <p role="status" className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ok-text)]">
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {statusMsg}
        </p>
      )}
      {errorMsg && <p role="alert" className="text-[11px] text-[var(--err-text)]">{errorMsg}</p>}
      {oneTimeNotice && (
        <p role="status" className="break-all rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] p-2.5 font-mono-code text-[11px] text-[var(--warn-text)]">
          {oneTimeNotice}
        </p>
      )}

      {view === 'tokens' && <TokenList tokens={tokens} busy={busy} onCancel={handleCancelToken} />}

      {view === 'secrets' && vaultKeys.length > 0 && (
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-[var(--border-subtle)]">
          <table className="w-full min-w-[360px] border-collapse text-left text-[11px]">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <th className="px-2.5 py-2 font-semibold text-[var(--text-primary)]">Env</th>
                <th className="px-2.5 py-2 font-semibold text-[var(--text-primary)]">Key</th>
                <th className="px-2.5 py-2 font-semibold text-[var(--text-primary)]">Value</th>
                <th className="px-2.5 py-2 font-semibold text-[var(--text-primary)]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {vaultKeys.map((row) => {
                const cellId = `${row.environment}:${row.keyName}`;
                const shown = revealedValues[cellId];
                const target = envTarget(row.keyName), related = relation(target);
                return (
                  <tr key={row.id} className={related ? `rk-follow is-${related}` : ''}>
                    <td className="whitespace-nowrap px-2.5 py-2 capitalize text-[var(--text-secondary)]">{row.environment}</td>
                    <td className="max-w-[120px] truncate px-2.5 py-2 font-mono-code font-medium text-[var(--text-primary)]">{row.keyName}</td>
                    <td className="max-w-[100px] truncate px-2.5 py-2 font-mono-code text-[var(--text-muted)]">
                      {shown || row.maskedPreview}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2">
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => void handleReveal(row)} className="rk-ws-ghost-btn inline-flex items-center gap-1 px-1.5 text-[11px]">
                          {shown ? <EyeOff className="h-3 w-3" aria-hidden="true" /> : <Eye className="h-3 w-3" aria-hidden="true" />}
                          {shown ? 'Hide' : 'Reveal'}
                        </button>
                        <button type="button" onClick={() => void handleShare(row)} className="rk-ws-ghost-btn inline-flex items-center gap-1 px-1.5 text-[11px]">
                          <Link2 className="h-3 w-3" aria-hidden="true" /> Share 1×
                        </button>
                        <PinButton target={target} />
                        <ImpactLink name={row.keyName} onClick={() => onShowImpact(target)} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {auditInfo && (
        <div className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-[11px]">
          <p className="font-semibold text-[var(--text-primary)]">
            Audit Chain: {auditInfo.integrity?.valid ? `Verified (${auditInfo.entries.length} events)` : `Broken at #${auditInfo.integrity?.brokenAtIndex}`}
          </p>
          <ul className="mt-1.5 max-h-24 space-y-1 overflow-auto font-mono-code text-[10px] text-[var(--text-muted)]">
            {auditInfo.entries.slice(-10).reverse().map((e) => (
              <li key={e.id}>{e.createdAt} · {e.action} {e.environment ? `[${e.environment}]` : ''} {e.keyName || ''}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
