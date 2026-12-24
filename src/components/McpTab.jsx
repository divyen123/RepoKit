import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  Folder,
  Import,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useWorkspace } from '../context/useWorkspace.js';
import { copyToClipboard, downloadTextFile } from '../core/download.js';
import { parseExistingMcpConfig } from '../core/mcpParser.js';
import { autofixMcpServer, getServerPermissions } from '../core/secretLinter.js';
import { MCP_TEMPLATES } from '../data/presets.js';
import CodePreview from './CodePreview.jsx';
import SafetyBanner from './SafetyBanner.jsx';
import SaveToFolderButton from './SaveToFolderButton.jsx';
import SplitWorkspace from './SplitWorkspace.jsx';
import { AdvancedDisclosure, ModuleHeader } from './WorkspaceUI.jsx';

let localServerIdSeq = 1;
function createServerId() {
  return `srv-${Date.now()}-${localServerIdSeq++}`;
}

export default function McpTab() {
  const { state, dispatch, mcpJson, mcpToml, mcpFindings, activeTokenCounter, isExactMode } = useWorkspace();
  const [copied, setCopied] = useState(false);
  const [exportFormat, setExportFormat] = useState('json');
  const [importNotice, setImportNotice] = useState(null);
  const [manualJson, setManualJson] = useState('');
  const [manualError, setManualError] = useState('');

  const { mcp, detectedMeta } = state;
  const highFindings = mcpFindings.filter((f) => f.severity === 'high');
  const mediumFindings = mcpFindings.filter((f) => f.severity !== 'high');
  const isToml = exportFormat === 'toml';
  const activeOutput = isToml ? mcpToml : mcpJson;
  const outputFilename = isToml ? 'mcp-config.toml' : 'mcp.json';

  function findingsFor(serverId, fieldPrefix) {
    return mcpFindings.filter((f) => f.serverId === serverId && (f.field === fieldPrefix || f.field.startsWith(fieldPrefix + '.')));
  }

  function handleAddTemplate(template) {
    dispatch({
      type: 'ADD_MCP_SERVER',
      server: {
        id: createServerId(),
        name: template.server.name,
        command: template.server.command,
        argsText: template.server.argsText,
        env: template.server.env.map((pair) => ({ ...pair })),
      },
    });
  }

  function handleImportRaw(raw, label) {
    const parsed = parseExistingMcpConfig(raw);
    if (parsed.error) {
      setImportNotice({ severity: 'high', title: parsed.error, items: [] });
      setManualError(parsed.error);
      return false;
    }
    dispatch({ type: 'SET_MCP_SCHEMA_FORMAT', schemaFormat: parsed.schemaFormat });
    dispatch({ type: 'SET_MCP_SERVERS', servers: parsed.servers });
    setManualError('');
    setImportNotice({
      severity: parsed.warnings.length > 0 ? 'medium' : 'info',
      title: `Imported ${parsed.servers.length} server(s) from ${label} (${parsed.schemaFormat}).`,
      items: parsed.warnings,
    });
    return true;
  }

  function handleAppendFolderArg(server, folderPath) {
    const lines = String(server.argsText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.includes(folderPath)) return;
    dispatch({ type: 'UPDATE_MCP_SERVER', id: server.id, patch: { argsText: [...lines, folderPath].join('\n') } });
  }

  function handleAutofixServer(server) {
    const res = autofixMcpServer(server);
    if (res.fixedCount === 0) return;
    dispatch({ type: 'UPDATE_MCP_SERVER', id: server.id, patch: { argsText: res.server.argsText, env: res.server.env } });
    setImportNotice({
      severity: 'info',
      title: `Applied ${res.fixedCount} least-privilege fix(es) to "${server.name || 'server'}".`,
      items: res.changes,
    });
  }

  async function handleCopy() {
    const res = await copyToClipboard(activeOutput);
    if (res.ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  function handleDownload() {
    downloadTextFile(
      outputFilename,
      `${activeOutput}\n`,
      isToml ? 'application/toml;charset=utf-8' : 'application/json;charset=utf-8',
    );
  }

  return (
    <div className="rk-module-shell">
      <ModuleHeader
        title="MCP Studio"
        description="Choose a template, fill required fields, lint hazards, and export mcp.json."
        actions={
          <div className="rk-preview-switch" role="group" aria-label="MCP export format">
            {[
              { id: 'mcpServers', label: 'mcpServers' },
              { id: 'servers', label: 'servers' },
              { id: 'toml', label: 'TOML' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={opt.id === 'toml' ? isToml : (!isToml && mcp.schemaFormat === opt.id)}
                onClick={() => {
                  if (opt.id === 'toml') {
                    setExportFormat('toml');
                  } else {
                    setExportFormat('json');
                    dispatch({ type: 'SET_MCP_SCHEMA_FORMAT', schemaFormat: opt.id });
                  }
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
      />

      <div className="min-h-0 flex-1">
        <SplitWorkspace>
          <div className="rk-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
            {detectedMeta.existingMcpPath && (
              <SafetyBanner
                severity={detectedMeta.existingMcpParseError ? 'medium' : 'info'}
                compact
                title={detectedMeta.existingMcpParseError
                  ? `Found ${detectedMeta.existingMcpPath} with JSON error: ${detectedMeta.existingMcpParseError}`
                  : `Found existing ${detectedMeta.existingMcpPath} in repository`}
                actions={!detectedMeta.existingMcpParseError && (
                  <button
                    type="button"
                    onClick={() => handleImportRaw(detectedMeta.existingMcpRaw, detectedMeta.existingMcpPath)}
                    className="rk-dna-button inline-flex items-center gap-1"
                  >
                    <Import className="h-3 w-3" aria-hidden="true" />
                    <span>Import Existing</span>
                  </button>
                )}
              />
            )}

            {importNotice && (
              <SafetyBanner severity={importNotice.severity} compact title={importNotice.title} items={importNotice.items} />
            )}

            <section className="rk-ws-panel space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold">Add Server Template</h2>
                <span className="text-[11px] text-[var(--text-muted)]">Safe defaults · no credentials invented</span>
              </div>
              <div className="rk-mcp-template-bar">
                {MCP_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleAddTemplate(tpl)}
                    className="rk-transition flex flex-col items-start rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-2 text-left hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)]"
                  >
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-primary)]">
                      <Plus className="h-3 w-3 text-[var(--accent-text)]" aria-hidden="true" />
                      {tpl.label}
                    </span>
                    <span className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">{tpl.description}</span>
                  </button>
                ))}
              </div>
            </section>

            {mcp.servers.length === 0 ? (
              <div className="rk-empty-state">
                <p className="text-xs font-semibold text-[var(--text-primary)]">No MCP servers added</p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Select a template above{detectedMeta.existingMcpPath && !detectedMeta.existingMcpParseError ? ` or import ${detectedMeta.existingMcpPath}` : ''} to start.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {mcp.servers.map((server) => {
                  const nameErr = findingsFor(server.id, 'name');
                  const cmdErr = findingsFor(server.id, 'command');
                  const argErr = findingsFor(server.id, 'args');
                  const envErr = findingsFor(server.id, 'env');
                  const perms = getServerPermissions(server);
                  const usesFolders = perms.some((p) => p.id === 'fs');
                  const fixPreview = autofixMcpServer(server);
                  return (
                    <article key={server.id} className="rk-ws-panel space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono-code text-xs font-semibold text-[var(--text-primary)]">
                            {server.name || '(unnamed)'}
                          </span>
                          {perms.map((p) => (
                            <span
                              key={p.id}
                              className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                              style={{
                                borderColor: p.severity === 'high' ? 'var(--err-border)' : p.severity === 'warn' ? 'var(--warn-border)' : p.severity === 'ok' ? 'var(--ok-border)' : 'var(--border-subtle)',
                                backgroundColor: p.severity === 'high' ? 'var(--err-bg)' : p.severity === 'warn' ? 'var(--warn-bg)' : p.severity === 'ok' ? 'var(--ok-bg)' : 'var(--bg-panel)',
                                color: p.severity === 'high' ? 'var(--err-text)' : p.severity === 'warn' ? 'var(--warn-text)' : p.severity === 'ok' ? 'var(--ok-text)' : 'var(--text-muted)',
                              }}
                            >
                              {p.label}
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center gap-1">
                          {fixPreview.fixedCount > 0 && (
                            <button
                              type="button"
                              onClick={() => handleAutofixServer(server)}
                              className="rk-dna-button text-[11px]"
                            >
                              Autofix ({fixPreview.fixedCount})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => dispatch({ type: 'REMOVE_MCP_SERVER', id: server.id })}
                            aria-label={`Remove server ${server.name || 'unnamed'}`}
                            className="rk-ws-ghost-btn inline-flex items-center gap-1 text-[var(--err-text)] hover:bg-[var(--err-bg)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>

                      <div className="rk-handoff-adv-grid">
                        <label className="rk-handoff-adv-field">
                          <span>Server name <span className="text-[var(--err-text)]">*</span></span>
                          <input
                            className="font-mono-code"
                            value={server.name}
                            onChange={(e) => dispatch({ type: 'UPDATE_MCP_SERVER', id: server.id, patch: { name: e.target.value } })}
                            placeholder="local-files"
                          />
                          {nameErr.map((f, i) => <span key={i} className="rk-inline-error">{f.message}</span>)}
                        </label>
                        <label className="rk-handoff-adv-field">
                          <span>Command <span className="text-[var(--err-text)]">*</span></span>
                          <input
                            className="font-mono-code"
                            value={server.command}
                            onChange={(e) => dispatch({ type: 'UPDATE_MCP_SERVER', id: server.id, patch: { command: e.target.value } })}
                            placeholder="npx"
                          />
                          {cmdErr.map((f, i) => <span key={i} className="rk-inline-error">{f.message}</span>)}
                        </label>
                      </div>

                      <label className="rk-handoff-adv-field">
                        <span>Arguments (one per line)</span>
                        <textarea
                          rows={3}
                          aria-label={`Arguments for ${server.name || 'server'} (one per line)`}
                          className="font-mono-code"
                          value={server.argsText}
                          onChange={(e) => dispatch({ type: 'UPDATE_MCP_SERVER', id: server.id, patch: { argsText: e.target.value } })}
                          placeholder={'-y\n@modelcontextprotocol/server-filesystem\n./docs'}
                        />
                        {argErr.map((f, i) => (
                          <span key={i} className={f.severity === 'high' ? 'rk-inline-error' : 'rk-inline-warn'}>{f.message}</span>
                        ))}
                      </label>

                      {usesFolders && detectedMeta.topFolders.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[11px] text-[var(--text-muted)]">Add folder:</span>
                          {detectedMeta.topFolders.map((folder) => (
                            <button
                              key={folder}
                              type="button"
                              onClick={() => handleAppendFolderArg(server, folder)}
                              className="rk-transition inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-0.5 font-mono-code text-[11px] text-[var(--accent-text)] hover:border-[var(--accent-border)]"
                            >
                              <Folder className="h-3 w-3" aria-hidden="true" />
                              <span>{folder}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      <details className="rk-handoff-subdisclosure" open={server.env.length > 0 || envErr.length > 0 || undefined}>
                        <summary>
                          <ChevronRight className="rk-handoff-chevron h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>Environment variables ({server.env.length})</span>
                          {envErr.length > 0 && <span className="ml-auto text-[11px] text-[var(--err-text)]">{envErr.length} issue(s)</span>}
                        </summary>
                        <div className="rk-handoff-subbody space-y-2">
                          {server.env.map((pair, idx) => (
                            <div key={`${server.id}-env-${idx}`} className="flex items-center gap-1.5">
                              {/* Equal columns; the value drops below the name when the panel is too narrow for both. */}
                              <div className="grid min-w-0 flex-1 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-1.5">
                                <input
                                  type="text"
                                  value={pair.key}
                                  onChange={(e) => dispatch({
                                    type: 'UPDATE_MCP_SERVER',
                                    id: server.id,
                                    patch: { env: server.env.map((row, i) => i === idx ? { key: e.target.value, value: pair.value } : row) },
                                  })}
                                  placeholder="API_TOKEN"
                                  aria-label="Environment variable name"
                                  className="rk-ws-input font-mono-code"
                                />
                                <input
                                  type="text"
                                  value={pair.value}
                                  onChange={(e) => dispatch({
                                    type: 'UPDATE_MCP_SERVER',
                                    id: server.id,
                                    patch: { env: server.env.map((row, i) => i === idx ? { key: pair.key, value: e.target.value } : row) },
                                  })}
                                  placeholder="${API_TOKEN}"
                                  aria-label="Environment variable value"
                                  className="rk-ws-input font-mono-code"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => dispatch({
                                  type: 'UPDATE_MCP_SERVER',
                                  id: server.id,
                                  patch: { env: server.env.filter((_, i) => i !== idx) },
                                })}
                                aria-label="Remove environment variable"
                                className="rk-ws-ghost-btn text-[var(--err-text)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          ))}
                          {envErr.map((f, i) => <p key={i} className="rk-inline-error">{f.message}</p>)}
                          <button
                            type="button"
                            className="rk-dna-button inline-flex items-center gap-1"
                            onClick={() => dispatch({ type: 'UPDATE_MCP_SERVER', id: server.id, patch: { env: [...server.env, { key: '', value: '' }] } })}
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            <span>Add variable</span>
                          </button>
                        </div>
                      </details>
                    </article>
                  );
                })}
              </div>
            )}

            <AdvancedDisclosure title="Advanced Options" hint="Import or edit raw mcp.json manually">
              <div className="space-y-2">
                <label className="rk-handoff-adv-field">
                  <span>Paste raw mcp.json to import or edit</span>
                  <textarea
                    rows={6}
                    value={manualJson}
                    onChange={(e) => { setManualJson(e.target.value); setManualError(''); }}
                    placeholder={mcpJson}
                    className="font-mono-code"
                  />
                </label>
                {manualError && <p role="alert" className="rk-inline-error">{manualError}</p>}
                <div className="rk-dna-actions">
                  <button type="button" className="rk-dna-button" onClick={() => setManualJson(mcpJson)}>Load current JSON</button>
                  <button
                    type="button"
                    className="rk-cta rk-ws-btn"
                    disabled={!manualJson.trim()}
                    onClick={() => handleImportRaw(manualJson, 'manual JSON')}
                  >
                    Validate &amp; Apply JSON
                  </button>
                </div>
              </div>
            </AdvancedDisclosure>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2.5">
            <div className="rk-handoff-toolbar" role="toolbar" aria-label="MCP export actions">
              <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                {mcpFindings.length === 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ok-text)]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isToml ? 'Valid TOML' : 'Valid JSON'}</span>
                  </span>
                ) : highFindings.length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--err-text)]">
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{highFindings.length} high-risk issue(s)</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--warn-text)]">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{mediumFindings.length} warning(s)</span>
                  </span>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button type="button" onClick={handleCopy} className="rk-dna-button inline-flex items-center gap-1">
                    {copied ? <Check className="h-3.5 w-3.5 text-[var(--ok-text)]" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    <span>{copied ? 'Copied' : isToml ? 'Copy TOML' : 'Copy JSON'}</span>
                  </button>
                  <SaveToFolderButton filename={outputFilename} content={`${activeOutput}\n`} />
                  <button type="button" onClick={handleDownload} className="rk-cta rk-ws-btn inline-flex items-center gap-1">
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download {outputFilename}</span>
                  </button>
                </div>
              </div>
            </div>

            <CodePreview
              title={isToml ? 'Codex TOML Preview' : 'mcp.json Preview'}
              content={activeOutput}
              tokenCounter={activeTokenCounter}
              isExactTokens={isExactMode}
              showCopy={false}
            />
          </div>
        </SplitWorkspace>
      </div>
    </div>
  );
}
