import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import { WorkspaceContext } from './useWorkspace.js';
import { buildAgentsMd, buildMcpJson, buildMcpToml, buildPromptBundle } from '../core/builders.js';
import { detectProjectMeta } from '../core/detectProject.js';
import { countExactTokens, isExactTokenizerLoaded, loadExactTokenizer } from '../core/exactTokenizer.js';
import {
  collectFrom,
  fileExistsInDir,
  filesInZip,
  nothingToOpen,
  openDisk,
  readFiles,
  supportsDirectoryPicker,
  writeCheckedFiles,
  writeTextFileToDir,
  zipIn,
} from '../core/fileSystem.js';
import { buildFileTree, collectAllFolderPaths } from '../core/fileTree.js';
import {
  DEFAULT_IGNORE_PATTERNS,
  IGNORE_VERSION,
  updatedPatterns,
  getExtension,
  isSensitiveFilename,
  shouldIgnorePath,
} from '../core/ignoreRules.js';
import { parseExistingMcpConfig } from '../core/mcpParser.js';
import { sanitizeAgentPreset } from '../core/presetIO.js';
import { diskOfFiles } from '../core/run/disk.js';
import { lintMcpServers, scanTextForSecrets } from '../core/secretLinter.js';
import { DEFAULT_HUB_TAB } from '../core/suites.js';
import { estimateTokens } from '../core/tokenEstimator.js';
import { AGENTS_PRESETS } from '../data/presets.js';
import { SAMPLE_REPO_FILES, SAMPLE_REPO_NAME } from '../data/sampleRepo.js';

// The scope check: a plan sent from Change Impact, the files typed by the user, and the starting point.
const EMPTY_SCOPE = { sent: null, typed: '', start: null };

/** How often a load updates its count on screen. More often would slow the load down. */
const PROGRESS_EVERY_MS = 150;

/** Lets the page draw once. The timer is for hidden tabs, which draw nothing. */
function waitNextFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(resolve);
    setTimeout(resolve, 100);
  });
}

const STORAGE_KEYS = {
  ignorePatterns: 'repokit:ignorePatterns',
  ignoreVersion: 'repokit:ignoreVersion',
  packerPrefs: 'repokit:packerPrefs',
  mcpSchemaFormat: 'repokit:mcpSchemaFormat',
  agentPresets: 'repokit:agentPresets',
};

function readStorageJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

/** The saved ignore list. An older one gets the names that were added since, once. */
function readIgnorePatterns() {
  const saved = readStorageJson(STORAGE_KEYS.ignorePatterns, null);
  if (!Array.isArray(saved) || saved.length === 0) return DEFAULT_IGNORE_PATTERNS;
  return updatedPatterns(saved, readStorageJson(STORAGE_KEYS.ignoreVersion, 1));
}

function createInitialState() {
  const savedPacker = readStorageJson(STORAGE_KEYS.packerPrefs, null);
  const savedSchema = readStorageJson(STORAGE_KEYS.mcpSchemaFormat, 'mcpServers');
  const savedPresetsRaw = readStorageJson(STORAGE_KEYS.agentPresets, []);
  const agentPresets = Array.isArray(savedPresetsRaw)
    ? savedPresetsRaw.map((p) => sanitizeAgentPreset(p)).filter(Boolean)
    : [];

  return {
    repoName: null,
    isSampleRepo: false,
    isWritableFolder: false,
    activeTab: DEFAULT_HUB_TAB,
    dnaFocus: null,
    smartDraft: null,
    impactTarget: null,
    pin: null,
    handoffSources: {},
    scope: EMPTY_SCOPE,
    loadedAt: 0,
    // Every file of the project as it is on disk, see openDisk(). `files` has only what RepoKit reads as text.
    disk: null,
    isLoadingRepo: false,
    loadingMode: 'workspace',
    loadingDetail: '',
    loadingProgress: null,
    loadError: null,
    exactTokenizerStatus: isExactTokenizerLoaded() ? 'ready' : 'idle',
    exactTokenizerError: null,
    loadStats: {
      totalSeen: 0,
      ignoredCount: 0,
      skippedTooLarge: 0,
      skippedBinary: 0,
    },
    files: {},
    tree: [],
    ignorePatterns: readIgnorePatterns(),
    checkedPaths: [],
    expandedFolders: [],
    treeSearch: '',
    detectedMeta: {
      stacks: [],
      scripts: [],
      topFolders: [],
      configFiles: [],
      packageJsonError: null,
      existingAgentsMd: null,
      existingAgentsPath: null,
      existingMcpPath: null,
      existingMcpRaw: null,
      existingMcpParseError: null,
    },
    packer: {
      targetBudget: Number(savedPacker?.targetBudget) || 32000,
      stripComments: Boolean(savedPacker?.stripComments),
      prependAgentsMd: savedPacker?.prependAgentsMd ?? true,
      agentsMdSource: 'generated',
      format: savedPacker?.format === 'markdown' ? 'markdown' : 'xml',
      maskSecretsInOutput: false,
      useExactTokenizer: false,
      skeletonMode: false,
      skeletonPaths: [],
      cacheFriendlyOrder: false,
    },
    agents: {
      selectedStacks: [],
      selectedScriptNames: [],
      selectedRules: ['pure-helpers', 'small-diffs', 'verify-build'],
      selectedGuardrails: ['no-env-edit', 'no-destructive-git'],
      customCommands: '',
      customNotes: '',
    },
    agentPresets,
    mcp: {
      schemaFormat: savedSchema === 'servers' ? 'servers' : 'mcpServers',
      servers: [],
    },
  };
}

function reducer(state, action) {
  switch (action.type) {
    case 'SET_ACTIVE_TAB':
      return { ...state, activeTab: action.tab };

    // Always a new object, so asking for the same file twice still moves the graph to it.
    case 'SET_DNA_FOCUS':
      return { ...state, dnaFocus: { path: action.path || '', lens: action.lens || '' }, activeTab: 'dna' };

    case 'SET_PIN':
      return { ...state, pin: action.pin };

    case 'SET_SMART_DRAFT':
      return { ...state, smartDraft: action.draft, activeTab: 'smart' };

    case 'CLEAR_SMART_DRAFT':
      return { ...state, smartDraft: null };

    // A column, env key or prompt picked in another suite. Without a project it waits for one to open.
    case 'SHOW_IMPACT':
      return { ...state, impactTarget: action.target, activeTab: state.repoName ? 'impact' : state.activeTab };

    case 'CLEAR_IMPACT_TARGET':
      return state.impactTarget ? { ...state, impactTarget: null } : state;

    case 'SEND_HANDOFF_SOURCE':
      return { ...state, activeTab: 'handoff',
        handoffSources: { ...state.handoffSources, [action.source.name]: action.source } };

    case 'SET_SCOPE':
      return { ...state, scope: { ...state.scope, ...action.patch }, activeTab: action.show ? 'handoff' : state.activeTab };

    case 'SET_LOADING':
      return {
        ...state,
        isLoadingRepo: action.loading,
        loadingMode: action.mode ?? (action.loading ? state.loadingMode : 'workspace'),
        // Kept when a load ends, so the loading screen does not change while it fades out.
        loadingDetail: action.detail ?? state.loadingDetail,
        loadingProgress: action.loading ? action.progress ?? null : state.loadingProgress,
        loadError: action.error ?? null,
      };

    case 'SET_LOAD_ERROR':
      return { ...state, loadError: action.error };

    case 'SET_WRITABLE_FOLDER':
      return { ...state, isWritableFolder: action.value };

    case 'SET_EXACT_TOKENIZER_STATUS':
      return {
        ...state,
        exactTokenizerStatus: action.status,
        exactTokenizerError: action.error ?? null,
      };

    case 'LOAD_REPO_SUCCESS': {
      const {
        repoName,
        isSampleRepo,
        isWritableFolder,
        files,
        tree,
        loadStats,
        checkedPaths,
        expandedFolders,
        detectedMeta,
      } = action.payload;
      return {
        ...state,
        repoName,
        // Another project starts at its own list, unless it was opened to check an agent's changes.
        activeTab: state.impactTarget ? 'impact'
          : state.repoName && state.repoName !== repoName && !state.scope.start ? DEFAULT_HUB_TAB : state.activeTab,
        dnaFocus: null,
        smartDraft: null,
        handoffSources: {},
        // The starting point stays, because opening the project again is how changes are found.
        scope: { ...EMPTY_SCOPE, typed: repoName === state.repoName ? state.scope.typed : '', start: state.scope.start },
        loadedAt: action.payload.loadedAt ?? state.loadedAt,
        disk: action.payload.disk ?? state.disk,
        isSampleRepo,
        isWritableFolder: Boolean(isWritableFolder),
        isLoadingRepo: false,
        loadingMode: 'workspace',
        loadError: null,
        files,
        tree,
        loadStats,
        checkedPaths,
        expandedFolders,
        treeSearch: '',
        detectedMeta,
        packer: {
          ...state.packer,
          agentsMdSource: 'generated',
          maskSecretsInOutput: false,
          skeletonPaths: [],
        },
        agents: {
          ...state.agents,
          selectedStacks: detectedMeta.stacks,
          selectedScriptNames: detectedMeta.scripts.map((s) => s.name),
          customCommands: '',
          customNotes: '',
        },
        mcp: {
          ...state.mcp,
          servers: [],
        },
      };
    }

    case 'CLEAR_REPO':
      return {
        ...state,
        handoffSources: {},
        scope: EMPTY_SCOPE,
        activeTab: DEFAULT_HUB_TAB,
        pin: null,
        repoName: null,
        disk: null,
        dnaFocus: null,
        smartDraft: null,
        isSampleRepo: false,
        isWritableFolder: false,
        isLoadingRepo: false,
        loadingMode: 'workspace',
        loadingDetail: '',
        loadError: null,
        loadStats: { totalSeen: 0, ignoredCount: 0, skippedTooLarge: 0, skippedBinary: 0 },
        files: {},
        tree: [],
        checkedPaths: [],
        expandedFolders: [],
        treeSearch: '',
        detectedMeta: {
          stacks: [],
          scripts: [],
          topFolders: [],
          configFiles: [],
          packageJsonError: null,
          existingAgentsMd: null,
          existingAgentsPath: null,
          existingMcpPath: null,
          existingMcpRaw: null,
          existingMcpParseError: null,
        },
        packer: {
          ...state.packer,
          agentsMdSource: 'generated',
          maskSecretsInOutput: false,
          skeletonPaths: [],
        },
        agents: {
          ...state.agents,
          selectedStacks: [],
          selectedScriptNames: [],
          customCommands: '',
          customNotes: '',
        },
        mcp: {
          ...state.mcp,
          servers: [],
        },
      };

    case 'SET_TREE_SEARCH':
      return { ...state, treeSearch: action.query };

    case 'SET_IGNORE_PATTERNS':
      return { ...state, ignorePatterns: action.patterns };

    case 'TOGGLE_FOLDER_EXPAND': {
      const exists = state.expandedFolders.includes(action.path);
      return {
        ...state,
        expandedFolders: exists
          ? state.expandedFolders.filter((p) => p !== action.path)
          : [...state.expandedFolders, action.path],
      };
    }

    case 'SET_CHECKED_PATHS':
      return { ...state, checkedPaths: action.paths };

    case 'TOGGLE_FILE_CHECK': {
      const exists = state.checkedPaths.includes(action.path);
      return {
        ...state,
        checkedPaths: exists
          ? state.checkedPaths.filter((p) => p !== action.path)
          : [...state.checkedPaths, action.path],
      };
    }

    case 'SET_PATHS_CHECKED': {
      const set = new Set(state.checkedPaths);
      for (const p of action.paths) {
        if (action.checked) set.add(p);
        else set.delete(p);
      }
      return { ...state, checkedPaths: Array.from(set) };
    }

    case 'UPDATE_PACKER':
      return { ...state, packer: { ...state.packer, ...action.patch } };

    case 'UPDATE_AGENTS':
      return { ...state, agents: { ...state.agents, ...action.patch } };

    case 'TOGGLE_AGENTS_ITEM': {
      const { field, id } = action;
      const list = state.agents[field] || [];
      const next = list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
      return { ...state, agents: { ...state.agents, [field]: next } };
    }

    case 'SET_AGENT_PRESETS':
      return { ...state, agentPresets: action.presets };

    case 'SET_MCP_SCHEMA_FORMAT':
      return { ...state, mcp: { ...state.mcp, schemaFormat: action.schemaFormat } };

    case 'SET_MCP_SERVERS':
      return { ...state, mcp: { ...state.mcp, servers: action.servers } };

    case 'ADD_MCP_SERVER':
      return { ...state, mcp: { ...state.mcp, servers: [...state.mcp.servers, action.server] } };

    case 'UPDATE_MCP_SERVER':
      return {
        ...state,
        mcp: {
          ...state.mcp,
          servers: state.mcp.servers.map((s) => (s.id === action.id ? { ...s, ...action.patch } : s)),
        },
      };

    case 'REMOVE_MCP_SERVER':
      return {
        ...state,
        mcp: {
          ...state.mcp,
          servers: state.mcp.servers.filter((s) => s.id !== action.id),
        },
      };

    default:
      return state;
  }
}

function finalizeRepoPayload(repoName, isSampleRepo, isWritableFolder, files, loadStats) {
  const paths = Object.keys(files);
  const tree = buildFileTree(paths);
  const meta = detectProjectMeta(files);

  let existingMcpParseError = null;
  if (meta.existingMcpRaw) {
    const parsed = parseExistingMcpConfig(meta.existingMcpRaw);
    existingMcpParseError = parsed.error;
  }

  // Exclude secret-flagged files from default selection
  const checkedPaths = paths.filter((p) => !files[p].isSecretFile && files[p].secrets.length === 0);

  // Auto-expand root and first-level folders so the tree feels immediately navigable
  const allFolders = collectAllFolderPaths(tree);
  const expandedFolders = allFolders.filter((p) => p.split('/').length <= 2);

  return {
    repoName,
    loadedAt: Date.now(),
    isSampleRepo,
    isWritableFolder,
    files,
    tree,
    loadStats,
    checkedPaths,
    expandedFolders,
    detectedMeta: {
      ...meta,
      existingMcpParseError,
    },
  };
}

/** Reads the files that were found, and turns them into a project. */
async function readProject({ repoName, candidates, loadStats }, isWritable, onProgress) {
  const files = await readFiles(candidates, loadStats, onProgress);
  return finalizeRepoPayload(repoName, false, isWritable, files, loadStats);
}

// Provider component exported alone so Fast Refresh stays clean.

export function WorkspaceProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, createInitialState);
  // Where the open project came from, so it can be read again: one of these, or none for the demo.
  const pickedRef = useRef(null);
  const dirHandleRef = useRef(null);
  const dropRef = useRef(null);
  const loadTokenRef = useRef(0);

  const canUseDirectoryPicker = supportsDirectoryPicker();

  // Persist user preferences and sanitized rule presets only (never repo contents or MCP env values)
  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.ignorePatterns, state.ignorePatterns);
    writeStorageJson(STORAGE_KEYS.ignoreVersion, IGNORE_VERSION);
  }, [state.ignorePatterns]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.packerPrefs, {
      targetBudget: state.packer.targetBudget,
      stripComments: state.packer.stripComments,
      prependAgentsMd: state.packer.prependAgentsMd,
      format: state.packer.format,
    });
  }, [
    state.packer.targetBudget,
    state.packer.stripComments,
    state.packer.prependAgentsMd,
    state.packer.format,
  ]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.mcpSchemaFormat, state.mcp.schemaFormat);
  }, [state.mcp.schemaFormat]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.agentPresets, state.agentPresets);
  }, [state.agentPresets]);

  const setUseExactTokenizer = useCallback(async (enabled) => {
    dispatch({ type: 'UPDATE_PACKER', patch: { useExactTokenizer: Boolean(enabled) } });
    if (!enabled) return;
    if (isExactTokenizerLoaded()) {
      dispatch({ type: 'SET_EXACT_TOKENIZER_STATUS', status: 'ready' });
      return;
    }
    dispatch({ type: 'SET_EXACT_TOKENIZER_STATUS', status: 'loading' });
    try {
      await loadExactTokenizer();
      dispatch({ type: 'SET_EXACT_TOKENIZER_STATUS', status: 'ready' });
    } catch (err) {
      dispatch({ type: 'UPDATE_PACKER', patch: { useExactTokenizer: false } });
      dispatch({
        type: 'SET_EXACT_TOKENIZER_STATUS',
        status: 'error',
        error: err?.message || 'Failed to load cl100k_base tokenizer chunk.',
      });
    }
  }, []);

  /**
   * Opens a project from { handle }, { picked }, { drop } or a { zip } file. The loading screen always ends: with the project,
   * with the reason it did not open, or because the user cancelled or opened something else.
   */
  const openProject = useCallback(async (from, patterns) => {
    const token = ++loadTokenRef.current;
    const isCurrent = () => loadTokenRef.current === token;
    let shownAt = performance.now();
    // Runs for every file, so throwing here also stops the reading.
    const onProgress = (count, total) => {
      if (!isCurrent()) throw new Error('Stopped');
      const now = performance.now();
      if (now - shownAt < PROGRESS_EVERY_MS && count !== total) return;
      shownAt = now;
      dispatch({
        type: 'SET_LOADING',
        loading: true,
        detail: total ? `Read ${count.toLocaleString()} of ${total.toLocaleString()} files` : `Found ${count.toLocaleString()} files…`,
        progress: total ? count / total : null,
      });
    };

    dispatch({ type: 'SET_LOADING', loading: true, mode: 'workspace', detail: 'Finding files…' });
    try {
      await waitNextFrame();
      const source = from.zip ? { picked: await filesInZip(await from.zip) } : from;
      const payload = await readProject(await collectFrom(source, patterns, onProgress), Boolean(source.handle), onProgress);
      if (!isCurrent()) return;
      if (Object.keys(payload.files).length === 0) {
        throw new Error(nothingToOpen(from.drop ? from.drop.name : payload.repoName, payload.loadStats));
      }
      pickedRef.current = source.picked || null;
      dirHandleRef.current = source.handle || null;
      dropRef.current = source.drop || null;
      dispatch({ type: 'LOAD_REPO_SUCCESS', payload: { ...payload, disk: openDisk(source) } });
    } catch (err) {
      if (!isCurrent()) return;
      dispatch({ type: 'SET_LOADING', loading: false, error: err?.message || 'Your browser could not read this folder.' });
    }
  }, []);

  /** Stops a load. The project that was open before stays open. */
  const cancelLoading = useCallback(() => {
    loadTokenRef.current += 1;
    dispatch({ type: 'SET_LOADING', loading: false });
  }, []);

  const loadFolderFiles = useCallback(async (fileList, overridePatterns = null) => {
    const picked = Array.from(fileList || []);
    if (picked.length === 0) return;
    await openProject(picked.length === 1 && /\.zip$/i.test(picked[0].name) ? { zip: picked[0] } : { picked }, overridePatterns || state.ignorePatterns);
  }, [openProject, state.ignorePatterns]);

  const openWritableFolder = useCallback(async () => {
    if (!supportsDirectoryPicker()) return;
    let handle;
    try {
      handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      dispatch({
        type: 'SET_LOADING',
        loading: false,
        error: err?.message || 'Could not open writable folder.',
      });
      return;
    }

    await openProject({ handle }, state.ignorePatterns);
  }, [openProject, state.ignorePatterns]);

  /** Opens what readDrop() took out of a drop event. */
  const loadDroppedItems = useCallback(
    (drop) => { const zip = zipIn(drop); return openProject(zip ? { zip } : { drop }, state.ignorePatterns); },
    [openProject, state.ignorePatterns],
  );

  const loadSampleRepo = useCallback(async () => {
    const token = ++loadTokenRef.current;
    pickedRef.current = null;
    dirHandleRef.current = null;
    dropRef.current = null;
    dispatch({ type: 'SET_LOADING', loading: true, mode: 'workspace', detail: 'Preparing demo project…' });

    await waitNextFrame();
    const files = {};
    const entries = Object.entries(SAMPLE_REPO_FILES);

    for (const [relPath, content] of entries) {
      const name = relPath.includes('/') ? relPath.slice(relPath.lastIndexOf('/') + 1) : relPath;
      const secrets = scanTextForSecrets(content, relPath);
      files[relPath] = {
        path: relPath,
        name,
        size: new Blob([content]).size,
        ext: getExtension(relPath),
        content,
        tokenCount: estimateTokens(content),
        secrets,
        isSecretFile: isSensitiveFilename(relPath),
      };
    }

    const payload = finalizeRepoPayload(SAMPLE_REPO_NAME, true, false, files, {
      totalSeen: entries.length,
      ignoredCount: 0,
      skippedTooLarge: 0,
      skippedBinary: 0,
    });
    if (loadTokenRef.current !== token) return;
    dispatch({ type: 'LOAD_REPO_SUCCESS', payload: { ...payload, disk: diskOfFiles(SAMPLE_REPO_FILES) } });
  }, []);

  const clearRepo = useCallback(() => {
    loadTokenRef.current += 1;
    pickedRef.current = null;
    dirHandleRef.current = null;
    dropRef.current = null;
    dispatch({ type: 'CLEAR_REPO' });
  }, []);

  const applyIgnorePatterns = useCallback(
    async (patterns) => {
      const clean = patterns.length > 0 ? patterns : DEFAULT_IGNORE_PATTERNS;
      dispatch({ type: 'SET_IGNORE_PATTERNS', patterns: clean });

      // Read the project again where it came from, so files that are no longer ignored come back.
      const source = { handle: dirHandleRef.current, picked: pickedRef.current, drop: dropRef.current };
      if (source.handle || source.picked || source.drop) {
        dispatch({ type: 'SET_LOADING', loading: true, mode: 'rescan', detail: 'Updating workspace files…' });
        try {
          dispatch({ type: 'LOAD_REPO_SUCCESS', payload: { ...await readProject(await collectFrom(source, clean), Boolean(source.handle)), disk: openDisk(source) } });
        } catch (err) {
          dispatch({ type: 'SET_LOADING', loading: false, error: err?.message || 'Failed to rescan folder.' });
        }
        return;
      }

      if (state.repoName) {
        const nextFiles = {};
        let ignoredCount = 0;
        for (const [path, record] of Object.entries(state.files)) {
          if (shouldIgnorePath(path, clean)) ignoredCount++;
          else nextFiles[path] = record;
        }
        const tree = buildFileTree(Object.keys(nextFiles));
        const checkedPaths = state.checkedPaths.filter((p) => Boolean(nextFiles[p]));
        const meta = detectProjectMeta(nextFiles);
        dispatch({
          type: 'LOAD_REPO_SUCCESS',
          payload: {
            repoName: state.repoName,
            isSampleRepo: state.isSampleRepo,
            isWritableFolder: false,
            files: nextFiles,
            tree,
            loadStats: { ...state.loadStats, ignoredCount },
            checkedPaths,
            expandedFolders: state.expandedFolders,
            detectedMeta: {
              ...meta,
              existingMcpParseError: meta.existingMcpRaw
                ? parseExistingMcpConfig(meta.existingMcpRaw).error
                : null,
            },
          },
        });
      }
    },
    [state.repoName, state.isSampleRepo, state.files, state.checkedPaths, state.expandedFolders, state.loadStats],
  );

  const checkRepoFileExists = useCallback(async (filename) => {
    if (!dirHandleRef.current) return false;
    return fileExistsInDir(dirHandleRef.current, filename);
  }, []);

  /** The project's folder with write access. Asks for it once if the project was opened without. */
  const openProjectFolder = useCallback(async () => {
    if (!supportsDirectoryPicker()) {
      return { ok: false, error: 'Direct folder saving requires a Chromium browser (Chrome/Edge).' };
    }
    if (dirHandleRef.current) return { ok: true, handle: dirHandleRef.current };
    try {
      return { ok: true, isNew: true, handle: await window.showDirectoryPicker({ mode: 'readwrite' }) };
    } catch (err) {
      if (err?.name === 'AbortError') return { ok: false, cancelled: true };
      return { ok: false, error: err?.message || 'Could not pick folder.' };
    }
  }, []);

  const keepProjectFolder = useCallback((handle) => {
    dirHandleRef.current = handle;
    dispatch({ type: 'SET_WRITABLE_FOLDER', value: true });
  }, []);

  /** Writes changed files into the project, but only where the file on disk is still the one that was opened. */
  const saveChangedFiles = useCallback(async (files) => {
    const { handle, isNew, ...failed } = await openProjectFolder();
    if (!handle) return failed;
    const res = await writeCheckedFiles(handle, files, state.ignorePatterns);
    if (res.ok && isNew) keepProjectFolder(handle); // a wrong folder is not kept
    return { ...res, folderName: handle.name };
  }, [openProjectFolder, keepProjectFolder, state.ignorePatterns]);

  const saveTextToRepo = useCallback(async (filename, content, { skipConfirm = false } = {}) => {
    const { handle, isNew, ...failed } = await openProjectFolder();
    if (!handle) return failed;
    if (isNew) keepProjectFolder(handle);

    if (!skipConfirm) {
      const exists = await fileExistsInDir(handle, filename);
      if (exists) {
        return { ok: false, needsConfirm: true, folderName: handle.name };
      }
    }

    const res = await writeTextFileToDir(handle, filename, content);
    return { ...res, folderName: handle.name };
  }, [openProjectFolder, keepProjectFolder]);

  const isExactMode = Boolean(
    state.packer.useExactTokenizer && state.exactTokenizerStatus === 'ready',
  );

  const activeTokenCounter = isExactMode ? countExactTokens : estimateTokens;

  // Derived per-file token counts (recomputed cleanly when exact tokenizer toggles on)
  const fileTokenCounts = useMemo(() => {
    const map = {};
    for (const [path, file] of Object.entries(state.files)) {
      map[path] = isExactMode ? countExactTokens(file.content) : file.tokenCount;
    }
    return map;
  }, [state.files, isExactMode]);

  // Derived outputs shared across tabs
  const generatedAgentsMd = useMemo(
    () => buildAgentsMd(state.agents, state.detectedMeta, AGENTS_PRESETS),
    [state.agents, state.detectedMeta],
  );

  const effectiveAgentsMd = useMemo(() => {
    if (state.packer.agentsMdSource === 'existing' && state.detectedMeta.existingAgentsMd) {
      return state.detectedMeta.existingAgentsMd;
    }
    return generatedAgentsMd;
  }, [state.packer.agentsMdSource, state.detectedMeta.existingAgentsMd, generatedAgentsMd]);

  const promptBundle = useMemo(
    () =>
      buildPromptBundle({
        files: state.files,
        checkedPaths: state.checkedPaths,
        packer: state.packer,
        agentsMdText: effectiveAgentsMd,
        tokenCounter: activeTokenCounter,
      }),
    [state.files, state.checkedPaths, state.packer, effectiveAgentsMd, activeTokenCounter],
  );

  const mcpJson = useMemo(() => buildMcpJson(state.mcp), [state.mcp]);

  const mcpToml = useMemo(() => buildMcpToml(state.mcp), [state.mcp]);

  const mcpFindings = useMemo(() => lintMcpServers(state.mcp.servers), [state.mcp.servers]);

  const flaggedCheckedFiles = useMemo(() => {
    const out = [];
    for (const p of state.checkedPaths) {
      const f = state.files[p];
      if (f && (f.isSecretFile || f.secrets.length > 0)) {
        out.push(f);
      }
    }
    return out;
  }, [state.checkedPaths, state.files]);

  const totalFlaggedInRepo = useMemo(
    () => Object.values(state.files).filter((f) => f.isSecretFile || f.secrets.length > 0).length,
    [state.files],
  );

  const hasRawFileHandles = Boolean(state.repoName && !state.isSampleRepo);

  const value = useMemo(
    () => ({
      state,
      dispatch,
      loadFolderFiles,
      openWritableFolder,
      loadDroppedItems,
      cancelLoading,
      loadSampleRepo,
      clearRepo,
      applyIgnorePatterns,
      canUseDirectoryPicker,
      checkRepoFileExists,
      saveTextToRepo,
      saveChangedFiles,
      setUseExactTokenizer,
      isExactMode,
      activeTokenCounter,
      fileTokenCounts,
      hasRawFileHandles,
      generatedAgentsMd,
      effectiveAgentsMd,
      promptBundle,
      mcpJson,
      mcpToml,
      mcpFindings,
      flaggedCheckedFiles,
      totalFlaggedInRepo,
    }),
    [
      state,
      loadFolderFiles,
      openWritableFolder,
      loadDroppedItems,
      cancelLoading,
      loadSampleRepo,
      clearRepo,
      applyIgnorePatterns,
      canUseDirectoryPicker,
      checkRepoFileExists,
      saveTextToRepo,
      saveChangedFiles,
      setUseExactTokenizer,
      isExactMode,
      activeTokenCounter,
      fileTokenCounts,
      hasRawFileHandles,
      generatedAgentsMd,
      effectiveAgentsMd,
      promptBundle,
      mcpJson,
      mcpToml,
      mcpFindings,
      flaggedCheckedFiles,
      totalFlaggedInRepo,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
