# Repository DNA · Phase 1

## 1. Features

Added a fourth workspace with repository metrics, language distribution, four graph modes, searchable file selection, a file inspector, source previews, Context Packer selection actions, and evidence-based architecture findings. The analysis includes static imports, exports, symbols, route and model candidates, package manifests, dependency links, and entry points.

## 2. Architecture

Pure analysis lives in `src/core/repository/`. A module worker parses files with Babel and returns structured metadata. The React hook manages progress, cancellation, stale results, and a memory-only cache keyed by file identity and ignore rules. The graph uses a custom SVG and HTML renderer with grouped nodes and a deterministic grid layout. The existing workspace owns file selection.

## 3. Files

Created

- `src/core/repository/analysis.worker.js`
- `src/core/repository/analysisCache.js`
- `src/core/repository/findings.js`
- `src/core/repository/graph.js`
- `src/core/repository/languages.js`
- `src/core/repository/repositoryAnalyzer.js`
- `src/core/repository/resolution.js`
- `src/core/repository/sourceAnalysis.js`
- `src/components/RepositoryDNA.jsx`
- `src/components/RepositoryGraph.jsx`
- `src/hooks/useRepositoryAnalysis.js`
- `tests/repository.test.js`
- `REPOSITORY_DNA_REPORT.md`

Modified

- `src/App.jsx`, `src/components/Header.jsx`, `src/index.css`
- `README.md`, `package.json`, `package-lock.json`

## 4. Dependencies

Added `@babel/parser` for JavaScript, JSX, TypeScript, and TSX syntax trees. The parser is bundled with the worker. The graph uses existing React and browser primitives.

## 5. Verification

Baseline lint and build succeeded, and all 18 existing tests passed. After implementation, `npm run lint`, `node --test`, and `npm run build` succeeded. All 30 tests passed, including 12 new repository tests. Vite retains its existing large tokenizer chunk warning.

## 6. Browser verification

Chrome displayed the demo analysis, graph controls, and file list. Expanding a frontend group revealed its files. Further interaction was interrupted by browser input detection. File selection, source preview, Packer actions, keyboard navigation, and responsive layouts still need a dedicated browser pass.

## 7. Performance

Analysis runs off the UI thread. The worker terminates on cancellation or unmount. Graph dependencies load lazily. Graphs group files and cap rendered nodes and edges. Cache entries are held in memory using weak file-set keys.

## 8. Limitations

Non-JavaScript languages receive metadata analysis. Alias resolution supports static mappings and a subset of Vite syntax. Dynamic targets, inherited compiler configuration, and runtime conventions may be missed. Classifications, related tests, and unreferenced findings are heuristic. Source lines include comments.

## 9. Remaining issues

Complete browser verification across viewport sizes and keyboard workflows. Large repositories can exceed graph rendering limits. Existing security-specific functionality was left untouched and was not reviewed as part of this phase.

## 10. Diff summary

The changes add the analysis engine, worker, cache, workspace, graph, tests, and documentation. Navigation and styles were extended. Git metadata was unavailable in this workspace, so a Git diff and prior working-tree status could not be verified. No commit, push, or deployment was performed.
