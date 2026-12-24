import { KeyRound, Lock, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import GlideSelect from '../../components/GlideSelect.jsx';
import { useSaas } from '../../context/useSaas.js';
import { apiRequest } from '../../core/apiClient.js';

const PROVIDER_OPTIONS = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'google', label: 'Google Gemini' },
];

const PROVIDER_LABELS = Object.fromEntries(PROVIDER_OPTIONS.map((p) => [p.value, p.label]));

export default function PromptKeysPopover() {
  const { isConnected, activeProject, serverStatus, serverText } = useSaas();
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState('openai');
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [storedKeys, setStoredKeys] = useState([]);
  const [keysProjectId, setKeysProjectId] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const cancelDeleteRef = useRef(null);
  const deleteBtnRefs = useRef(new Map());

  const projectId = activeProject?.id;

  const fetchKeys = useCallback(async (signal) => {
    if (!isConnected || !projectId) return;
    setLoading(true);
    try {
      const res = await apiRequest(`/api/projects/${projectId}/llm/keys`);
      if (signal?.cancelled) return;
      setStoredKeys(Array.isArray(res?.keys) ? res.keys : []);
      setKeysProjectId(projectId);
    } catch (error) {
      if (signal?.cancelled) return;
      setErr(error.message || 'Could not load stored keys.');
    } finally {
      if (!signal?.cancelled) setLoading(false);
    }
  }, [isConnected, projectId]);

  useEffect(() => {
    if (!isConnected || !projectId) return undefined;
    const signal = { cancelled: false };
    const timer = setTimeout(() => {
      setConfirmDeleteId('');
      setMsg('');
      setErr('');
      void fetchKeys(signal);
    }, 0);
    return () => {
      signal.cancelled = true;
      clearTimeout(timer);
    };
  }, [isConnected, projectId, fetchKeys]);

  const visibleKeys = isConnected && projectId && keysProjectId === projectId ? storedKeys : [];

  useEffect(() => {
    if (confirmDeleteId) {
      cancelDeleteRef.current?.focus();
    }
  }, [confirmDeleteId]);

  useEffect(() => {
    if (!open) return undefined;
    function handlePointerDown(event) {
      if (!rootRef.current?.contains(event.target)) {
        setConfirmDeleteId('');
        setOpen(false);
      }
    }
    function handleKeyDown(event) {
      if (event.key !== 'Escape') return;
      if (confirmDeleteId) {
        const prevId = confirmDeleteId;
        setConfirmDeleteId('');
        deleteBtnRefs.current.get(prevId)?.focus();
      } else {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, confirmDeleteId]);

  async function handleSaveKey(e) {
    e.preventDefault();
    if (!projectId || apiKey.trim().length < 8) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const effectiveLabel = label.trim() || `${PROVIDER_LABELS[provider] || provider} key`;
      await apiRequest(`/api/projects/${projectId}/llm/keys`, {
        method: 'PUT',
        body: { provider, label: effectiveLabel, apiKey: apiKey.trim() },
      });
      setApiKey('');
      setLabel('');
      setMsg(`Saved encrypted ${PROVIDER_LABELS[provider] || provider} key.`);
      await fetchKeys();
    } catch (error) {
      setErr(error.message || 'Could not save API key.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteKey(key) {
    if (!projectId) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await apiRequest(`/api/projects/${projectId}/llm/keys/${key.id}`, {
        method: 'DELETE',
      });
      setConfirmDeleteId('');
      setStoredKeys((prev) => prev.filter((item) => item.id !== key.id));
      setMsg(`Deleted ${PROVIDER_LABELS[key.provider] || key.provider} key.`);
    } catch (error) {
      setErr(error.message || 'Could not delete API key.');
    } finally {
      setBusy(false);
    }
  }

  const dotColor = isConnected
    ? 'var(--ok-text)'
    : serverStatus === 'online'
      ? 'var(--warn-text)'
      : 'var(--text-muted)';

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setMsg('');
          setErr('');
          setConfirmDeleteId('');
          setOpen((prev) => {
            const next = !prev;
            if (next && isConnected && projectId) void fetchKeys();
            return next;
          });
        }}
        aria-expanded={open}
        aria-controls="prompt-api-keys-popover"
        className={`rk-transition inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap ${
          open
            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
            : 'border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
        <span>API Keys</span>
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} aria-hidden="true" />
        {isConnected && visibleKeys.length > 0 && (
          <span className="rk-nums rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[10px] leading-none text-[var(--text-secondary)]">
            {visibleKeys.length}
          </span>
        )}
      </button>

      {open && (
        <div
          id="prompt-api-keys-popover"
          role="dialog"
          aria-label="Encrypted LLM provider API keys"
          className="rk-header-popover rk-header-popover-panel left-0 w-[348px] max-w-[calc(100vw-24px)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--ok-text)]" aria-hidden="true" />
                <p className="text-xs font-semibold text-[var(--text-primary)]">Provider API Keys</p>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                {isConnected
                  ? `PostgreSQL · ${activeProject.name}`
                  : serverStatus === 'online'
                    ? 'Server ready · Sign in to manage keys'
                    : 'Offline · Local mode'}
              </p>
            </div>
            {isConnected && (
              <button
                type="button"
                onClick={() => void fetchKeys()}
                disabled={loading || busy}
                title="Refresh stored keys"
                aria-label="Refresh stored keys"
                className="rk-ws-icon-btn h-7 w-7 shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
            )}
          </div>

          {!isConnected ? (
            <p className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
              {serverStatus === 'online'
                ? 'Sign in and select a project in the top-right header pill to save or delete encrypted provider API keys.'
                : `${serverText.hint} sign in from the top-right header pill to store encrypted API keys.`}
            </p>
          ) : (
            <div className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3">
              <form onSubmit={handleSaveKey} autoComplete="off" className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <GlideSelect
                    options={PROVIDER_OPTIONS}
                    value={provider}
                    onChange={setProvider}
                    ariaLabel="LLM provider"
                    size="sm"
                    radius={8}
                    menuWidth={146}
                    surfaceColor="var(--bg-elevated)"
                    highlightColor="var(--bg-hover)"
                    className="rk-compact-glide shrink-0"
                  />
                  <input
                    type="text"
                    name="llm_key_label"
                    autoComplete="off"
                    data-lpignore="true"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Label (optional)"
                    aria-label="API key label"
                    maxLength={80}
                    className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="password"
                    name="llm_provider_api_key"
                    autoComplete="new-password"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Paste API key (min 8 chars)"
                    aria-label="Provider API key"
                    className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 font-mono-code text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    disabled={busy || apiKey.trim().length < 8}
                    className="rk-cta rk-ws-btn h-8 shrink-0 px-3 text-xs disabled:opacity-45"
                  >
                    Save
                  </button>
                </div>
              </form>

              <div className="border-t border-[var(--border-subtle)] pt-2.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Encrypted Keys ({visibleKeys.length})
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">AES-256-GCM</span>
                </div>

                {visibleKeys.length === 0 ? (
                  <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2.5 text-[11px] text-[var(--text-muted)]">
                    {loading ? 'Loading stored keys…' : 'No encrypted keys stored yet.'}
                  </p>
                ) : (
                  <ul
                    aria-label="Stored encrypted API keys"
                    className="max-h-[168px] space-y-1.5 overflow-y-auto pr-1"
                  >
                    {visibleKeys.map((key) => {
                      const providerName = PROVIDER_LABELS[key.provider] || key.provider;
                      const confirming = confirmDeleteId === key.id;
                      const customLabel = key.label && key.label.toLowerCase() !== `${key.provider} key` && key.label.toLowerCase() !== `${providerName.toLowerCase()} key`
                        ? key.label
                        : '';
                      return (
                        <li
                          key={key.id}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2"
                        >
                          {confirming ? (
                            <div
                              role="alertdialog"
                              aria-label={`Confirm delete ${providerName} API key`}
                              className="space-y-2"
                            >
                              <div className="min-w-0">
                                <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                                  Delete {providerName} key?
                                </p>
                                <p className="truncate font-mono-code text-[10px] text-[var(--text-muted)]">
                                  {key.maskedPreview}
                                </p>
                              </div>
                              <div className="flex justify-end gap-1.5">
                                <button
                                  ref={cancelDeleteRef}
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setConfirmDeleteId('');
                                    deleteBtnRefs.current.get(key.id)?.focus();
                                  }}
                                  className="rk-dna-button px-2 py-1 text-[11px]"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleDeleteKey(key)}
                                  className="rk-handoff-danger-btn px-2 py-1 text-[11px] disabled:opacity-50"
                                >
                                  {busy ? 'Deleting…' : 'Delete'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                                    {providerName}
                                  </span>
                                  {customLabel && (
                                    <span className="truncate text-[10px] text-[var(--text-muted)]">
                                      · {customLabel}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5">
                                  <span className="font-mono-code text-[11px] text-[var(--text-secondary)]">
                                    {key.maskedPreview}
                                  </span>
                                  <span className="inline-flex items-center gap-0.5 rounded bg-[var(--bg-card)] px-1 py-0.5 text-[9px] font-medium text-[var(--ok-text)]">
                                    <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                                    Encrypted
                                  </span>
                                </div>
                              </div>
                              <button
                                ref={(el) => {
                                  if (el) deleteBtnRefs.current.set(key.id, el);
                                  else deleteBtnRefs.current.delete(key.id);
                                }}
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setMsg('');
                                  setErr('');
                                  setConfirmDeleteId(key.id);
                                }}
                                title={`Delete ${providerName} key`}
                                aria-label={`Delete ${providerName} API key`}
                                className="rk-ws-icon-btn rk-close-repo-btn h-7 w-7 shrink-0 disabled:opacity-45"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {msg && <p role="status" className="text-[11px] text-[var(--ok-text)]">{msg}</p>}
              {err && <p role="alert" className="text-[11px] text-[var(--err-text)]">{err}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
