import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  useNodesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Check,
  Copy,
  Download,
  EllipsisVertical,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ErrorBoundary from '../../components/ErrorBoundary.jsx';
import GlideSelect from '../../components/GlideSelect.jsx';
import ImpactLink from '../../components/ImpactLink.jsx';
import { useSaas } from '../../context/useSaas.js';
import ResultComparison from './ResultComparison.jsx';
import SchemaComparison from './SchemaComparison.jsx';
import QueryPlan from './QueryPlan.jsx';
import { pgSnapshot } from '../../core/schemaComparison.js';
import useSqlQuery from './useSqlQuery.js';
import { copyToClipboard, downloadTextFile } from '../../core/download.js';
import { isBinaryExtension, MAX_FILE_BYTES, shouldIgnorePath } from '../../core/ignoreRules.js';
import {
  autoLayoutTables,
  buildSchemaSummaryMarkdown,
  findSqlPaths,
  parsePostgresSchema,
  SAMPLE_PG_SCHEMA,
  sqlFromRepo,
} from '../../core/pgSchemaParser.js';
import LiveDbPanel from './LiveDbPanel.jsx';
import SqlEditor from './SqlEditor.jsx';
import FollowNotice from '../../components/FollowNotice.jsx';
import PinButton from '../../components/PinButton.jsx';
import RetryNotice from '../../components/RetryNotice.jsx';
import { useFollow } from '../../context/FollowContext.js';
import { columnTarget } from '../../core/pin.js';
import { useColumnNotes } from '../../hooks/useColumnNotes.js';
import TableNode from './TableNode.jsx';
import RenameLink from './RenameLink.jsx';
import GrowthSnapshot from './GrowthSnapshot.jsx';
import { useOpenSuite } from '../../context/SuiteLink.js';
import { renamePreview } from '../../core/rehearsal/rename.js';

const nodeTypes = { table: TableNode };
const MongoWorkspace = lazy(() => import('./mongo/MongoWorkspace.jsx'));

function buildNodeList({ visibleTables, autoPositions, manualPositions, prevNodes = [], selectedTableId, connectedSet, onShowColumn, onRehearse }) {
  const visibleIds = new Set(visibleTables.map((t) => t.id));
  const prevById = new Map(prevNodes.map((n) => [n.id, n]));
  return visibleTables.map((table) => {
    const prev = prevById.get(table.id);
    const pos = manualPositions[table.id] || prev?.position || autoPositions[table.id] || { x: 40, y: 40 };
    return {
      ...(prev || {}),
      id: table.id,
      type: 'table',
      position: pos,
      draggable: true,
      data: {
        table,
        selected: selectedTableId === table.id,
        highlighted: Boolean(selectedTableId) && selectedTableId !== table.id && connectedSet.has(table.id),
        dimmed: Boolean(selectedTableId) && visibleIds.has(selectedTableId) && !connectedSet.has(table.id),
        onShowColumn,
        onRehearse,
      },
    };
  });
}

// Keep both workspaces in memory once visited. PostgreSQL drafts, connections and notes stay independent.
export default function DbSchemaSuite({ active = true, mongoOpen, onMongoOpen, ...props }) {
  const [visited, setVisited] = useState(false);
  const snapshot = props.focus?.kind === 'growth';
  const switcher = (
    <div role="group" aria-label="Database type" className="rk-dna-segment shrink-0">
      <button type="button" aria-pressed={!mongoOpen} onClick={() => onMongoOpen(false)}>PostgreSQL</button>
      <button type="button" aria-pressed={mongoOpen} onClick={() => { setVisited(true); onMongoOpen(true); }}>MongoDB</button>
    </div>
  );
  return (
    <>
      {snapshot && <GrowthSnapshot focus={props.focus} />}
      <div hidden={mongoOpen || snapshot} className="h-full">
        <PostgresWorkspace {...props} focus={snapshot ? null : props.focus} active={active && !mongoOpen && !snapshot} switcher={switcher} />
      </div>
      {(visited || mongoOpen) && (
        <div hidden={!mongoOpen || snapshot} className="h-full">
          <ErrorBoundary name="MongoDB" resetKey={mongoOpen} more={switcher}>
            <Suspense fallback={<p role="status" className="p-4 text-xs">Loading MongoDB tools…</p>}>
              <MongoWorkspace active={active && mongoOpen && !snapshot} switcher={switcher} />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}
    </>
  );
}

function PostgresWorkspace({ switcher, active, repoFiles = null, focus = null, onLiveStateChange, onSchemaChange, onShowImpact }) {
  const { pin } = useFollow();
  const { isConnected, activeProject, user } = useSaas();
  const projectId = isConnected ? activeProject.id : '';
  const scope = isConnected ? [user.id, projectId, activeProject.role].join('/') : '';
  const [openProject, setOpenProject] = useState(scope);
  const [ddl, setDdl] = useState(SAMPLE_PG_SCHEMA);
  const [liveSchema, setLiveSchema] = useState(null);
  const [activeConnectionId, setActiveConnectionId] = useState('');
  const { result: queryResult, ticket: queryRunning, status: queryStatus, pinned, setPinned, run } = useSqlQuery(projectId, activeConnectionId);
  const [queryText, setQueryText] = useState(
    'SELECT p.name, count(s.id) AS secret_count\nFROM public.projects p\nLEFT JOIN public.env_secrets s ON s.project_id = p.id\nGROUP BY p.id\nORDER BY secret_count DESC\nLIMIT 25;',
  );
  const [rightTab, setRightTab] = useState('query');
  const [selectedTableId, setSelectedTableId] = useState('public.env_secrets');
  const [search, setSearch] = useState('');
  const { notes, setNotes, unsaved, saveNote, saveAgain } = useColumnNotes(projectId, activeConnectionId, {
    'public.env_secrets.ciphertext': 'Never logged or returned unmasked in list APIs.',
  });
  const [manualPositions, setManualPositions] = useState({});
  const [layoutEpoch, setLayoutEpoch] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const fileRef = useRef(null);
  const noteBefore = useRef('');
  const manualPosRef = useRef(manualPositions);
  const lastEpochRef = useRef(0);

  // A connection, its live tables and their notes belong to one project, so none of them stays when another one is opened.
  if (scope !== openProject) {
    setOpenProject(scope);
    setActiveConnectionId('');
    if (liveSchema) {
      setLiveSchema(null);
      setNotes({});
      setManualPositions({});
      setLayoutEpoch((prev) => prev + 1);
      setSelectedTableId('');
    }
  }

  useEffect(() => {
    manualPosRef.current = manualPositions;
  }, [manualPositions]);

  useEffect(() => {
    onLiveStateChange?.(Boolean(liveSchema));
    return () => { onLiveStateChange?.(false); };
  }, [liveSchema, onLiveStateChange]);

  useEffect(() => {
    if (!isFullscreen) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') setIsFullscreen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const repoSqlPaths = useMemo(() => findSqlPaths(repoFiles), [repoFiles]);

  const parsed = useMemo(() => liveSchema || parsePostgresSchema(ddl), [liveSchema, ddl]);
  // Prompt Manager checks prompts against these tables. Told on leaving, not on every keystroke.
  useEffect(() => {
    if (!active) onSchemaChange?.(liveSchema || ddl !== SAMPLE_PG_SCHEMA ? { schema: parsed, live: Boolean(liveSchema) } : null);
  }, [active, liveSchema, ddl, parsed, onSchemaChange]);

  const autoPositions = useMemo(
    () => autoLayoutTables(parsed.tables, parsed.relations),
    [parsed.tables, parsed.relations],
  );

  const queryLower = search.trim().toLowerCase();
  const visibleTables = useMemo(
    () => parsed.tables.filter((t) => {
      if (!queryLower) return true;
      return t.id.toLowerCase().includes(queryLower)
        || t.columns.some((c) => c.name.toLowerCase().includes(queryLower));
    }),
    [parsed.tables, queryLower],
  );

  const connectedSet = useMemo(() => {
    const set = new Set();
    if (!selectedTableId) return set;
    set.add(selectedTableId);
    for (const rel of parsed.relations) {
      if (rel.fromTable === selectedTableId) set.add(rel.toTable);
      if (rel.toTable === selectedTableId) set.add(rel.fromTable);
    }
    return set;
  }, [parsed.relations, selectedTableId]);

  const showColumn = useCallback((table, col) => onShowImpact(columnTarget(table, col)), [onShowImpact]);
  const openSuite = useOpenSuite();
  const rehearse = useCallback((table, column) => {
    openSuite('rehearsal', renamePreview({ tables: parsed.tables, ddl: liveSchema ? null : ddl }, table, column));
  }, [openSuite, parsed.tables, liveSchema, ddl]);

  const [nodes, setNodes, onNodesChange] = useNodesState(() => buildNodeList({
    visibleTables,
    autoPositions,
    manualPositions: {},
    selectedTableId: 'public.env_secrets',
    connectedSet,
    onShowColumn: showColumn,
    onRehearse: rehearse,
  }));

  useEffect(() => {
    const freshLayout = lastEpochRef.current !== layoutEpoch;
    lastEpochRef.current = layoutEpoch;
    setNodes((prev) => buildNodeList({
      visibleTables,
      autoPositions,
      manualPositions: manualPosRef.current,
      prevNodes: freshLayout ? [] : prev,
      selectedTableId,
      connectedSet,
      onShowColumn: showColumn,
      onRehearse: rehearse,
    }));
  }, [visibleTables, autoPositions, layoutEpoch, selectedTableId, connectedSet, showColumn, rehearse, setNodes]);

  const handleNodeClick = useCallback((_, node) => {
    setSelectedTableId((prev) => (prev === node.id ? '' : node.id));
  }, []);

  const handleNodeDragStop = useCallback((_, node) => {
    if (!node?.id || !node?.position) return;
    setManualPositions((prev) => ({
      ...prev,
      [node.id]: { x: node.position.x, y: node.position.y },
    }));
  }, []);

  const handleAutoLayout = useCallback(() => {
    manualPosRef.current = {};
    setManualPositions({});
    setLayoutEpoch((prev) => prev + 1);
  }, []);

  const edges = useMemo(() => {
    const visibleIds = new Set(visibleTables.map((t) => t.id));
    return parsed.relations
      .filter((rel) => visibleIds.has(rel.fromTable) && visibleIds.has(rel.toTable))
      .map((rel) => {
        const isActive = rel.fromTable === selectedTableId || rel.toTable === selectedTableId;
        return {
          id: rel.id,
          source: rel.fromTable,
          target: rel.toTable,
          label: `${rel.fromColumn} → ${rel.toColumn}`,
          animated: isActive,
          style: {
            stroke: isActive ? 'var(--accent)' : 'var(--border-strong)',
            strokeWidth: isActive ? 2 : 1.3,
          },
          labelStyle: { fontSize: 10, fill: 'var(--text-muted)' },
          labelBgStyle: { fill: 'var(--bg-card)', fillOpacity: 0.9 },
        };
      });
  }, [parsed.relations, visibleTables, selectedTableId]);

  const schemaSpec = useMemo(() => {
    const spec = {};
    for (const table of parsed.tables) {
      spec[table.name] = table.columns.map((c) => c.name);
      spec[table.id] = table.columns.map((c) => c.name);
    }
    return spec;
  }, [parsed.tables]);

  const selectedTable = parsed.tables.find((t) => t.id === selectedTableId) || null;

  const handleImportFromRepo = useCallback(() => {
    if (repoSqlPaths.length === 0) return;
    manualPosRef.current = {};
    setLiveSchema(null);
    setDdl(sqlFromRepo(repoFiles));
    setManualPositions({});
    setLayoutEpoch((prev) => prev + 1);
    setSelectedTableId('');
    setRightTab('ddl');
  }, [repoSqlPaths, repoFiles]);

  // Opened for one column: show the project's own tables if only the demo is loaded.
  const isDemo = !liveSchema && ddl === SAMPLE_PG_SCHEMA;
  const lastFocusRef = useRef(null);
  useEffect(() => {
    if (!focus || lastFocusRef.current === focus) return;
    lastFocusRef.current = focus;
    // oxlint-disable-next-line react/set-state-in-effect
    if (isDemo) handleImportFromRepo();
    setSearch('');
  }, [focus, isDemo, handleImportFromRepo]);

  // Moves the diagram to the table that holds the followed column, or the one this page was opened for.
  const holds = (target) => target?.kind === 'column' && parsed.tables.find((t) => t.name === target.table && t.schema === (target.schema || 'public') && t.columns.some((c) => c.name === target.column));
  const followedId = (holds(focus) || holds(pin))?.id || '';
  const flowRef = useRef(null);
  useEffect(() => {
    if (!active || !followedId) return undefined;
    // oxlint-disable-next-line react/set-state-in-effect
    setSelectedTableId(followedId);
    // The diagram has no size until this page is on screen.
    const timer = setTimeout(() => flowRef.current?.fitView({ nodes: [{ id: followedId }], padding: 0.4, maxZoom: 1, duration: 200 }), 120);
    return () => clearTimeout(timer);
  }, [active, followedId, focus, pin]);

  async function handleUploadSql(event) {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;
    const chunks = [];
    for (const file of files) {
      const path = file.webkitRelativePath || file.name;
      if (shouldIgnorePath(path) || isBinaryExtension(path) || file.size > MAX_FILE_BYTES) continue;
      chunks.push(`-- ${file.name}\n${await file.text()}`);
    }
    if (chunks.length > 0) {
      manualPosRef.current = {};
      setLiveSchema(null);
      setDdl(chunks.join('\n\n'));
      setManualPositions({});
      setLayoutEpoch((prev) => prev + 1);
      setSelectedTableId('');
      setRightTab('ddl');
    }
    event.target.value = '';
  }

  async function handleCopyMarkdown() {
    const md = buildSchemaSummaryMarkdown(parsed, notes);
    const res = await copyToClipboard(md);
    if (res.ok) {
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1600);
    }
  }

  function handleExportNotes() {
    downloadTextFile(
      'repokit-schema-notes.json',
      JSON.stringify({ exportedAt: new Date().toISOString(), notes, positions: manualPositions }, null, 2),
      'application/json',
    );
  }

  const moreOptions = [
    { value: 'upload', text: 'Upload .sql', Icon: Upload },
    // Stays open after a copy, so that "Copied MD" can be seen.
    { value: 'copy', keepOpen: true, ...(copiedMd ? { text: 'Copied MD', Icon: Check } : { text: 'Copy Summary', Icon: Copy }) },
    { value: 'export', text: 'Export Notes', Icon: Download },
  ].map(({ text, Icon, ...option }) => ({
    ...option,
    searchText: text,
    label: (
      <span className="inline-flex items-center gap-2">
        <Icon size={14} className={`shrink-0 ${Icon === Check ? 'text-[var(--ok-text)]' : 'text-[var(--text-muted)]'}`} aria-hidden="true" />
        <span>{text}</span>
      </span>
    ),
  }));

  function handleMoreOption(value) {
    if (value === 'upload') fileRef.current?.click();
    else if (value === 'copy') void handleCopyMarkdown();
    else handleExportNotes();
  }

  const handleRunQuery = () => run(queryText);

  function handleIntrospected(schema, noteRows, label) {
    setLiveSchema({ ...schema, warnings: schema.warnings || [], sourceLabel: label });
    manualPosRef.current = {};
    setManualPositions({});
    setLayoutEpoch((prev) => prev + 1);
    setSelectedTableId(schema.tables?.[0]?.id || '');
    if (Array.isArray(noteRows) && noteRows.length > 0) {
      const mapped = {};
      for (const n of noteRows) {
        mapped[`${n.schemaName}.${n.tableName}.${n.columnName}`] = n.note;
      }
      setNotes(mapped);
    }
  }

  function handleNoteBlur(table, col, note) {
    if (note === noteBefore.current) return; // nothing was typed, so there is nothing to save
    saveNote({ schemaName: table.schema, tableName: table.name, columnName: col.name, note });
  }

  function handleResetDemo() {
    manualPosRef.current = {};
    setLiveSchema(null);
    setDdl(SAMPLE_PG_SCHEMA);
    setManualPositions({});
    setLayoutEpoch((prev) => prev + 1);
    setSelectedTableId('public.env_secrets');
  }

  const isSavingAgain = unsaved.every((note) => note.isSaving);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-base)]">
      <input ref={fileRef} type="file" multiple accept=".sql,.ddl,.txt" className="hidden" onChange={handleUploadSql} />

      <div className="space-y-2 border-b border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-2.5">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          {switcher}
          <LiveDbPanel
            key={openProject}
            inline
            activeConnectionId={activeConnectionId}
            onConnectionChange={setActiveConnectionId}
            onIntrospected={handleIntrospected}
            diagramPositions={manualPositions}
          />

          <div className="ml-auto flex flex-wrap items-center justify-end gap-2 xl:shrink-0 xl:flex-nowrap">
            <span className="rk-nums whitespace-nowrap text-[11px] font-medium text-[var(--text-muted)]">
              {parsed.tables.length} tables · {parsed.relations.length} foreign keys
            </span>
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter tables or columns…"
                aria-label="Filter tables or columns"
                className="h-8 w-52 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </label>
            {repoSqlPaths.length > 0 && (
              <button type="button" onClick={handleImportFromRepo} className="rk-dna-button inline-flex items-center gap-1.5">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Import from Hub ({repoSqlPaths.length} .sql)
              </button>
            )}
            <QueryPlan engine="PostgreSQL" />
            <SchemaComparison key={scope} onImpact={onShowImpact && showColumn}
              capture={() => pgSnapshot(parsed, liveSchema ? null : ddl, liveSchema?.sourceLabel || (isDemo ? 'Example' : 'Local DDL'))} />
            <button type="button" onClick={handleAutoLayout} className="rk-dna-button inline-flex items-center gap-1.5">
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" /> Auto-layout
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              aria-label="Enter fullscreen schema canvas"
              className="rk-dna-button inline-flex items-center gap-1.5"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fullscreen</span>
            </button>
            <GlideSelect
              actions
              options={moreOptions}
              value=""
              onChange={handleMoreOption}
              ariaLabel="More schema options"
              title="More options"
              showChecks={false}
              showChevron={false}
              align="right"
              radius={9}
              className="rk-dots-glide"
              triggerContent={<EllipsisVertical className="h-3.5 w-3.5" aria-hidden="true" />}
            />
          </div>
        </div>

        {pin?.kind === 'column' && !holds(pin) && (
          <FollowNotice name={pin.name} where="this diagram" onImport={repoSqlPaths.length && isDemo ? handleImportFromRepo : undefined} />
        )}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 flex flex-col bg-[var(--bg-base)]'
              : 'relative min-h-[360px] min-w-0 bg-[var(--bg-base)]'
          }
          role={isFullscreen ? 'dialog' : undefined}
          aria-modal={isFullscreen || undefined}
          aria-label={isFullscreen ? 'Fullscreen ER diagram' : undefined}
        >
          {isFullscreen && (
            <div className="pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-2">
              <label className="pointer-events-auto relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter tables…"
                  aria-label="Filter tables in fullscreen"
                  className="h-8 w-44 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] shadow-md outline-none focus:border-[var(--accent)]"
                />
              </label>
              <button
                type="button"
                onClick={handleAutoLayout}
                className="pointer-events-auto rk-dna-button inline-flex items-center gap-1.5 shadow-md"
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" /> Auto-layout
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                aria-label="Exit fullscreen"
                className="pointer-events-auto rk-dna-button inline-flex items-center gap-1.5 shadow-md"
              >
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Exit Fullscreen</span>
              </button>
            </div>
          )}

          <div className="h-full w-full flex-1">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onInit={(flow) => { flowRef.current = flow; }}
              onNodesChange={onNodesChange}
              onNodeClick={handleNodeClick}
              onNodeDragStop={handleNodeDragStop}
              onPaneClick={() => setSelectedTableId('')}
              fitView
              fitViewOptions={{ padding: 0.16 }}
              minZoom={0.25}
              maxZoom={1.75}
              proOptions={{ hideAttribution: true }}
            >
              <Background color="var(--border-subtle)" gap={18} />
              <Controls showInteractive={false} />
              <MiniMap
                nodeColor={() => 'var(--accent-soft)'}
                maskColor="color-mix(in srgb, var(--bg-base) 70%, transparent)"
              />
            </ReactFlow>
          </div>
        </div>

        <aside className="flex min-h-0 flex-col border-t border-[var(--border-subtle)] bg-[var(--bg-card)] lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
            <div className="flex items-center gap-1" role="tablist" aria-label="Schema panel views">
              {[
                { id: 'query', label: 'SQL Editor' },
                { id: 'ddl', label: 'Schema DDL' },
                { id: 'notes', label: 'Notes' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={rightTab === tab.id}
                  onClick={() => setRightTab(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    rightTab === tab.id
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleResetDemo}
              title="Reset to demo schema DDL"
              className="rk-ws-ghost-btn inline-flex shrink-0 items-center gap-1 text-xs"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" /> Reset
            </button>
          </div>

          {unsaved.length > 0 && (
            <RetryNotice className="mx-4 mt-3" button={isSavingAgain ? 'Saving…' : 'Save again'} isBusy={isSavingAgain} onRetry={saveAgain}>
              {unsaved.length === 1 ? 'This note is not saved: ' : `${unsaved.length} notes are not saved: `}
              <span className="font-mono-code">{unsaved.map(({ body }) => `${body.tableName}.${body.columnName}`).join(', ')}</span>. {unsaved.at(-1).error}
            </RetryNotice>
          )}

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
            {rightTab === 'query' && (
              <>
                <div className="min-h-[220px] flex-1">
                  <SqlEditor
                    value={queryText}
                    onChange={setQueryText}
                    schemaSpec={schemaSpec}
                    onRun={handleRunQuery}
                    ariaLabel="Read-only PostgreSQL query editor"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">Shortcut: Ctrl/Cmd + Enter</span>
                  <button type="button" disabled={!!queryRunning} onClick={() => void handleRunQuery()} className="rk-cta rk-ws-btn inline-flex items-center gap-1.5 disabled:opacity-50">
                    <Play className="h-3.5 w-3.5" aria-hidden="true" /> {queryRunning ? 'Running…' : 'Run Read-Only Query'}
                  </button>
                </div>
                {queryStatus && (
                  <p role="status" className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-secondary)]">
                    {queryStatus}
                  </p>
                )}
                <ResultComparison current={queryResult} pinned={pinned} onPin={setPinned} />
                {queryResult && queryResult.columns?.length > 0 && (
                  <div className="max-h-56 overflow-auto rounded-lg border border-[var(--border-subtle)]">
                    <table className="w-full border-collapse text-left font-mono-code text-[10px]">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                          {queryResult.columns.map((c) => (
                            <th key={c} className="whitespace-nowrap px-2 py-1.5 font-semibold text-[var(--text-primary)]">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {queryResult.rows.map((row, idx) => (
                          <tr key={idx}>
                            {queryResult.columns.map((c) => (
                              <td key={c} className="max-w-[140px] truncate px-2 py-1 text-[var(--text-secondary)]">
                                {row[c] === null || row[c] === undefined ? 'NULL' : String(row[c])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}

            {rightTab === 'ddl' && (
              <>
                <p className="whitespace-nowrap truncate text-[11px] text-[var(--text-muted)]">
                  Paste PostgreSQL migrations to re-render the ER diagram live.
                </p>
                <div className="min-h-[300px] flex-1">
                  <SqlEditor value={ddl} onChange={(text) => { setLiveSchema(null); setDdl(text); }} schemaSpec={schemaSpec} ariaLabel="PostgreSQL DDL source" />
                </div>
                {parsed.warnings.length > 0 && (
                  <ul className="space-y-1 text-xs text-[var(--warn-text)]">
                    {parsed.warnings.map((w) => <li key={w}>{w}</li>)}
                  </ul>
                )}
              </>
            )}

            {rightTab === 'notes' && (
              selectedTable ? (
                <div className="flex flex-col gap-3">
                  <div>
                    <h2 className="font-mono-code text-xs font-semibold text-[var(--text-primary)]">{selectedTable.id}</h2>
                    {selectedTable.comment && <p className="mt-1 text-xs text-[var(--text-muted)]">{selectedTable.comment}</p>}
                  </div>
                  <div className="space-y-2.5">
                    {selectedTable.columns.map((col) => {
                      const noteKey = `${selectedTable.id}.${col.name}`;
                      return (
                        <div key={noteKey} className="block rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5">
                          <span className="flex items-center justify-between gap-2 font-mono-code text-[11px]">
                            <span className="font-medium text-[var(--text-primary)]">{col.name}</span>
                            <span className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                              {col.type}
                              <PinButton target={columnTarget(selectedTable, col)} />
                              <RenameLink table={selectedTable} column={col} onRehearse={rehearse} />
                              <ImpactLink name={`${selectedTable.name}.${col.name}`} onClick={() => showColumn(selectedTable, col)} />
                            </span>
                          </span>
                          {col.comment && <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">{col.comment}</span>}
                          <input
                            type="text"
                            aria-label={`Team note for ${col.name}`}
                            value={notes[noteKey] || ''}
                            onChange={(e) => setNotes((prev) => ({ ...prev, [noteKey]: e.target.value }))}
                            onFocus={(e) => { noteBefore.current = e.target.value; }}
                            onBlur={(e) => handleNoteBlur(selectedTable, col, e.target.value)}
                            placeholder="Add inline team note…"
                            className="mt-1.5 h-7 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-xs text-[var(--text-muted)]">
                  Select a table node on the ER canvas to inspect columns and attach inline notes.
                </p>
              )
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
