# RepoKit Project Review

## Workspace UI Update

The workspace now includes larger helper text, a compact bundle summary beside export controls, preview search, line numbers, and wrapping. Desktop dividers resize the repository tree and the editor and preview panes. Smaller screens show an Editor/Preview switch in the configuration workspaces.

The production build, lint, and all 16 core tests pass. New tests cover literal preview search and match limits. A browser check of the updated interface could not be completed because Chrome's windows were minimized and the computer-use tool could not activate them. Keyboard resizing, narrow layouts, and preview interactions still need a visual check.

The proposed quick fixes for lint findings remain unimplemented.

## Original Review Result

No broken module was found in the inspected project. The production build and lint pass, all 14 core tests pass, and a live browser check exercised the Context Packer, `AGENTS.md` Studio, and MCP Studio with the built-in demo repository.

This is a strong functional smoke check, not full end-to-end coverage. Browser folder selection, drag-and-drop, write permissions, downloads, clipboard behavior, and the exact-tokenizer toggle were not exercised in this review.

## Original Checks

| Check | Result | Evidence |
| --- | --- | --- |
| Production build | Pass | `npm run build` completed successfully. |
| Core tests | Pass | `node --test`: 14 passed, 0 failed, across 8 suites. |
| Lint | Pass | `npm run lint` completed with no findings. |
| Context Packer | Pass | The demo repository loaded; the tree showed 7 files, excluded the flagged `.env` by default, and generated a 6-file bundle with budget and preview details. |
| `AGENTS.md` Studio | Pass | Detected stack and scripts were shown; generated Markdown preview rendered. Core builder and preset data handling have unit coverage. |
| MCP Studio | Pass | Imported the demo `mcp.json`, added a Filesystem template, refreshed the JSON preview, and warned on the broad `/` filesystem path. Core parser, linter, and builder have unit coverage. |
| Privacy constraints | Pass by inspection | No `fetch`, `XMLHttpRequest`, or API client calls were found. Source files and MCP environment values are not written to `localStorage`. |

## Module Status and Coverage Gaps

- **Context Packer:** Working in the tested demo flow. Unit tests cover filtering, file-tree construction, token estimation, comment stripping, secret masking, and output building. Real folder and drop APIs still need browser-level testing.
- **AGENTS.md Studio:** Working in the demo flow. Markdown generation and preset serialization/validation are covered by core tests. Preset interactions and direct folder saving were not tested end to end.
- **MCP Studio:** Working in the demo flow. Import, template generation, JSON preview, and the broad-path warning were observed. Copy/download and direct folder save were not tested end to end.
- **Exact token mode:** The lazy tokenizer chunk is present in the production build. The browser toggle and token counts were not manually exercised.
- **Responsive and assistive technology behavior:** The code includes a mobile file-tree drawer, keyboard-operable tabs, visible focus styles, and reduced-motion support. This review did not run a screen reader, high-zoom, or small-viewport test.

## Build Note

The production build succeeds but Vite reports a chunk-size warning. The optional `cl100k_base` tokenizer chunk is about **1.09 MB minified / 510 KB gzip**. It is dynamically imported, so the initial bundle does not include the tokenizer data. If startup size or first-use latency becomes a concern, optimize how the ranks data is represented or loaded; raising the warning threshold alone would not reduce the download.

## Original UI/UX Recommendations

The workspace update above implements the readability, summary, preview, and pane layout recommendations. The remaining items below describe the original review findings.

The existing dark workspace, repository tree, tabbed workflow, monospace previews, and safety indicators already read as a developer utility. Improve scan speed and action clarity in this order:

1. **Improve small text readability.** In the live desktop view, many labels and helper descriptions use 10–12 px text. Raise common helper text to at least 12–13 px and keep dense metadata visually secondary. Preserve the current compact layout with spacing and grouping rather than shrinking type.
2. **Make safety warnings actionable.** Add a “Fix” or “Review field” action to MCP findings that focuses the relevant input. For broad filesystem paths, offer a safe suggested scope such as a detected repository folder, then show the updated lint result.
3. **Strengthen the always-visible workspace summary.** Keep selected file count, included token estimate, output format, and warning count together near the primary copy/download controls. Make the estimate clearly marked as approximate until exact token mode is ready.
4. **Add practical preview controls.** Offer line numbers, wrap/overflow choice, and find-in-preview for large bundles and generated configs. Keep copy and download actions in the preview header so output review and export feel like one task.
5. **Support adjustable work areas.** Let users resize the repository tree and editor/preview split on desktop. On narrow screens, retain the drawer behavior and provide a clear way to switch between editing and preview.
6. **Polish accessibility feedback.** Check contrast and layout at 200% zoom, and verify keyboard and screen-reader flows. Announce file-load results, copy success, and lint changes through status messages, and ensure issue meaning is communicated with text as well as color.

## Suggested Next Verification

Add a small browser-level test pass for folder loading, ignore-rule rescans, Chromium write permission and overwrite confirmation, downloads, clipboard feedback, exact-token loading, and mobile drawer navigation. The current repository has core unit tests but no React or browser end-to-end test suite.
