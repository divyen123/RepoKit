# RepoKit

RepoKit is a developer platform with two sides, **Backend** and **Frontend**. **Get Started** asks which one you want and shows its modules as cards. You can switch to any module at any time from the header.

### Backend

1. **Repository Hub** *(100% browser-only, local processing)* — Needs Attention, Context Packer, AGENTS.md Studio, MCP Studio, Repository DNA, Smart Context, AI Readiness, Change Impact, and Agent Handoff Studio.
2. **LLM Prompt Manager** — Prompt version editor with variable extraction and inline diffs, test-case eval matrix, regex / JSON Valid / JSON Schema evaluators, a Database Check that compares a prompt's JSON Schema with the PostgreSQL table it is saved to (types, enums, `CHECK` rules, lengths, required columns), model comparison charts, and SaaS runner endpoints (`apps/server/src/routes/promptRoutes.js`).
3. **Team .env** — Cross-environment key matrix with masked-by-default values, missing/risk flags, sanitized `.env.example` export, and SaaS envelope-encrypted vault, RBAC, hash-chained audit logs, atomic one-time share links, and companion CLI (`apps/cli/repokit-env.mjs`).
4. **Visual Database Schema** — Explore PostgreSQL tables, edit DDL, save column notes, and run read-only SQL. Inspect local samples or live MongoDB collections, run read-only queries and preview migrations in the browser.
5. **Outage Lab** *(100% browser-only, local processing)* — A live map of the databases, outside services, API routes, and screens of the open project. Switch a part off to see which screens tell the user and which ones hide the failure, down to the line of code.
6. **Migration Rehearsal** *(100% browser-only, local processing)* — Plays the SQL migrations of the open project like a film. The table diagram changes step by step, and screens that still use an old table or column turn red.
7. **Growth Lab** *(100% browser-only, local processing)* — Estimates how many rows each API route of the open project reads while its tables grow from 100 rows to a million. Lists without a limit, lookups without an index, and queries in loops turn red, and every suggested fix can be tried out before it is written.

### Frontend

All seven run 100% in the browser. Each opens with an example, so you can try it without a project. See [Frontend modules](#frontend-modules).

1. **UI Check** — Finds what is slightly off on a page, such as heights that differ by 2px or text that gets cut off, and saves the fix to your code.
2. **Page Builder** — Builds a new page by dragging the parts, colours, and sizes your project already has.
3. **Layout Debugger** — Shows why `position: sticky`, `z-index`, or a class doesn't work, with a fix that was tried first.
4. **Overflow Scanner** — Shows a page on a phone, a foldable, a tablet, and a desktop at once, and marks what doesn't fit.
5. **Network Chaos** — Holds, swaps, slows down, and breaks the answers your app gets, and tells you what the app got wrong.
6. **Bug Reporter** — Click what is broken and drag a red box over it to get one prompt with everything a coding agent needs.
7. **Asset Workbench** — Builds interactive UI components, saves designs in local collections, generates design tokens and themes, tunes curves, gradients and shaders, and makes pictures, SVG files and 3D models lighter.

> **Privacy boundary:** **Repository Hub** and all **Frontend** modules remain 100% client-side with zero uploads, zero telemetry, and no `localStorage` persistence of source files or secrets. The optional SaaS backend (`apps/server/`) powers shared team persistence using PostgreSQL, Drizzle ORM, HTTP-only session cookies, and AES-256-GCM envelope encryption (per-project DEK wrapped by a master KEK with unique 96-bit IVs and AAD binding).

### Running the SaaS backend & CLI

```bash
cd apps/server
cp .env.example .env            # set MASTER_KEK_BASE64 (32 bytes base64)
docker compose up -d --wait postgres
npm ci
node --env-file-if-exists=.env src/db/setup.js  # also upgrades existing databases
npm test && npm run dev

# In a second terminal at the repository root, run the Team .env CLI (writes 0600 atomically)
REPOKIT_TOKEN=rk_pat_... REPOKIT_API_URL=http://127.0.0.1:3001 node apps/cli/repokit-env.mjs pull --env development --out .env
```

Run the server from a full checkout. It shares `src/core/jsonSchema.js` with the browser, so live and in-browser evals check answers against the same rules.

After five wrong passwords in a row, an email address has to wait 15 minutes, even with the right password. People who are already signed in are not affected. A CLI token can only read what its owner's current role allows. To cancel one before it expires, open **CLI Tokens** in the vault: you can cancel your own tokens, and admins can cancel any token in the project.

### Deploying

| Part | Runs on | Settings |
| --- | --- | --- |
| Website | Vercel | `vercel.mjs` |
| Server (`apps/server`) | Render | `render.yaml` |
| Database | Neon | None. The server creates its own tables |

1. **GitHub:** push the whole project. `.gitignore` keeps `apps/server/.env` out.
2. **Neon:** create a project in **AWS Singapore**, the same region as in `render.yaml`, and copy its connection string.
3. **Render:** choose **New > Blueprint** and connect the repository. For `DATABASE_URL`, paste the connection string. For `ALLOWED_ORIGINS`, enter `http://localhost:5173` for now. When the service is live, copy its `https://….onrender.com` address. Then open its **Environment** page and save a copy of `MASTER_KEK_BASE64` somewhere safe: without that key, stored secrets can't be opened.
4. **Vercel:** import the repository and keep the suggested settings. Add an environment variable named `API_URL` with the Render address, then deploy.
5. **Render again:** on the **Environment** page, change `ALLOWED_ORIGINS` to the website's Vercel address and choose **Save and deploy**.

To check it, open the website and one of its suites. The button at the top right should say **Server ready**, and you can create an account there.

- On Render's free plan, the server sleeps after 15 minutes without visitors and needs about a minute to wake up. The website says so and connects by itself. Repository Hub works without the server.
- A new `API_URL` takes effect after the next Vercel deploy.
- Signing in only works on the addresses in `ALLOWED_ORIGINS`. Separate several with commas. Vercel's preview deployments each have their own address.
- For the companion CLI, set `REPOKIT_API_URL` to the website's address.

## Work across modules

Contextual links carry the selection in browser memory. The URL only identifies the destination.

| Start here | Next step |
| --- | --- |
| Outage Lab | From a failed request, choose **Test in Network Chaos**. Review the path and apply the suggested failure when ready. It matches every method containing that path. |
| DB Schema | Hover over a PostgreSQL column or open Notes. Choose the pencil to rehearse a rename, edit its draft SQL, and check the affected screens. Live connections supply only names and types. |
| Growth Lab | Open a route and inspect a known table in DB Schema. Its read-only diagram shows related tables, keys and indexes without changing the open database. |
| Overflow Scanner | Expand a finding on a page copy. **Explain in Layout Debugger** selects the element at the first affected width. |
| Layout Debugger | After trying a fix, choose **Check all four screens** to rescan the same page with your edits. |
| Bug Reporter | With a project open, choose **Find files in Smart Context**. Review the search terms and generate context. Screenshots, network data and console logs stay in the report. |
| Page Builder | **Review in UI Check** opens a temporary copy. Changes in the preview disappear when you leave it. |
| Change Impact | Choose **Plan Handoff**, review the suggested change and verification steps, then save the starting point to include them in HANDOFF.md. |

## Repository Hub Workflows

RepoKit organizes all nine modules inside a compact IDE-style workspace with a shared repository selector, live analysis status bar, global settings popover, theme toggle, and collapsible sidebar grouped into **Project**, **Explore**, **Context**, and **Agents**.

- **Project**
  - **Needs Attention:** The page a project opens on. It lists possible secrets in files, env keys that are missing, prompt answers the database can't always store, and agent changes outside the plan. Each entry opens the place to look. It also says what is fine and what has not been checked.
- **Explore**
  - **Repository DNA:** Automatically displays detected tech stack, compact summary counts, and a folder-level architecture graph beside a node inspector. Switch to **List** view for keyboard navigation and small screens. Detailed metrics, language charts, findings, routes/models, and node limits live under **View Details & Options**.
  - **Change Impact:** Pick a file, database column, env key, or prompt to trace the files, screens, and related tests that depend on it, with an interactive impact graph. Click **Generate Fix Context** to send affected files to Smart Context. Multi-file selection, symbol-level analysis, scenarios, depth/limit controls, filters, checklists, and report exports live under **Advanced Options**.
  - **AI Readiness:** Automatically runs local preparedness heuristics when opened and highlights the score, coverage, provisional notice, and top improvements with the points each one is worth. Tick a fix to see what it would do to the score. There are direct links to **AGENTS.md Studio**, **Context Packer**, **Smart Context**, and **Repository DNA**. Click **View Details** for category breakdowns, all findings, and methodology.
- **Context**
  - **Context Packer:** Resizable file tree with selection and ignore filters beside a live XML/Markdown bundle preview, **Copy Bundle**, and **Download**. Token budget bar, comment stripping, `AGENTS.md` inclusion, secret masking, and exact `cl100k_base` tokenizer settings live under **Advanced Options**.
  - **Smart Context:** Enter a task and click **Generate Context** to rank relevant files, expand dependencies/tests/configs, mask secrets, and preview a budgeted bundle. Quick budget dropdown sits in the header; recipes, categories, depth, context modes, formats, sorting, and manifest exports live under **Advanced Options**.
- **Agents**
  - **AGENTS.md Studio:** Loads an existing `AGENTS.md` verbatim when detected (never overwriting automatically) or generates collapsible editable Markdown sections from detected stack, scripts, folder structure, and suggested defaults beside a live Rendered/Raw preview. Presets and chip selectors live under **Advanced Options**.
  - **MCP Studio:** Template-first workflow (`Filesystem`, `GitHub`, `Fetch / Docs`, `Custom`) with `mcpServers` / `servers` root switching, safe defaults, required-field markers, inline hazard validation, collapsible env vars, and raw JSON import/editing under **Advanced Options**. Direct folder writes preserve explicit overwrite confirmation.
  - **Agent Handoff:** Automatically drafts a consolidated `HANDOFF.md` from repository analysis, manifests, docs, reports, and instructions without fabricating history or verification results. See below for details.

### Agent Handoff Studio

Open **Agent Handoff** with a repository already loaded to automatically generate a draft `HANDOFF.md` without re-uploading files, or choose **Get Started → Create a handoff** for a standalone draft. RepoKit reuses the loaded repository and cached Repository DNA analysis to prefill project overview, technology stack, architecture summary, documented timeline (or detected functionality when history is absent), documented decisions (or observed choices without invented rationales), detected `AGENTS.md` instructions (pending approval), and verification commands/known issues (marked `Not verified` unless independently recorded).

The workspace uses a resizable two-panel layout on desktop (and an **Editor / Preview** switch on smaller screens):

- **Left panel:** Eight collapsible Markdown sections (`Project Overview` expanded by default, others collapsed) showing status badges (`Auto-filled`, `Edited`, `Review suggested`, `Not available`, `Excluded`). Each section supports editing, resetting, refreshing from the repository, and including or excluding it. Manual edits are preserved when analysis refreshes and flagged as outdated if underlying repository data changed. Switching repositories with unsaved changes prompts before replacing the draft.
- **Next Agent Task:** Simplified to two primary controls — **Destination agent** (`Codex`, `Antigravity`, `Claude Code`, `Cursor`, `Generic AI`) and an optional **Next task** textarea. Supporting task instructions and Smart Context file suggestions are prepared automatically behind compact collapsible disclosures.
- **Scope Check:** Compares what the agent changed with what you planned. See below.
- **Advanced Options:** Collapsed by default, keeping source agent, branch/commit metadata, task overrides, detailed task tracking, structured architecture decisions, restrictions, verification evidence records, staged reports, and ZIP package toggles available without cluttering the default workflow.
- **Right panel:** Live consolidated `HANDOFF.md` preview supporting **Rendered** (safe pure-React Markdown without executing embedded HTML or loading external images) and **Raw** views, search, line wrapping, copy, and fullscreen preview.

The export toolbar provides immediate **Copy HANDOFF.md** and **Download HANDOFF.md** actions. **More Options** contains **Export JSON**, **Export ZIP package**, **Export individual sections**, staged report/context inclusion, **Import existing handoff** (`handoff.json`), **Import agent report**, and **Reset entire draft** (with confirmation).

Drafts stay in memory and are scanned locally with RepoKit's regex secret detector; detected secret patterns are masked in exported output when **Mask in export** is enabled (default). Manual review before sharing is still recommended. Imported claims and instructions remain unverified and unapproved until explicitly reviewed by the developer. RepoKit never executes commands or connects directly to external AI agents.

#### Scope Check

1. **Plan.** List the files to change and the files to protect, or choose **Plan Handoff** on a Change Impact result (a file, column, env key, or prompt). RepoKit adds the files that depend on them.
2. **Save Starting Point.** This records a fingerprint of every file, adds the plan to `HANDOFF.md`, and downloads `repokit-scope.json`. Keep that file: with it you can run the check after closing the page.
3. **Open the project again** when the agent is done. A folder opened with write access needs only **Check for Changes**.

Every added, edited, moved, or deleted file is then listed as **Protected**, **Outside the plan**, **Not planned, but linked** (it imports, is imported by, or tests a file the plan covers), **Predicted**, or **Planned**.

- A planned folder covers only that folder. A protected name covers every file and folder with that name.
- **Show on Graph** draws the result in Repository DNA. Every changed file has its own box with its group and change written on it, and files that were planned but not changed have a dashed box. Before the agent has run, the same view shows the plan.
- `repokit-scope.json` holds file paths and fingerprints, never contents. Files with secrets get a shortened fingerprint, so the file can't be used to confirm a guessed value.
- Binary files and files over 500 KB are compared by size. Files on the ignore list, such as `package-lock.json`, are not compared, and changed line endings don't count.
- Predictions come from static analysis. A file outside the plan is worth a look, not proof of a mistake.

### Shared workspace

- Needs Attention collects what the other tools found.
- Context Packer assembles selected files into a prompt bundle.
- AGENTS.md Studio edits project instructions.
- MCP Studio edits configuration templates.
- Repository DNA summarizes static structure and relationships.
- Smart Context ranks files for a task.
- AI Readiness audits preparedness using local heuristics.
- Change Impact explores what depends on a file, database column, env key, or prompt.
- Agent Handoff Studio prepares portable continuation documents.

All nine workspaces share the local repository and ignore rules. A separate AI Privacy Shield workspace is not available. Handoff drafts, staged reports, and starting points live in memory and are lost when the page closes or reloads, unless you saved the exported files. The browser asks before you leave a page with an open project or typed work.

### Change Impact Analyzer

Open **Change Impact** with a repository loaded. Select up to 100 files or select one file and an exported symbol, choose a change type, set the traversal depth and limit, and run **Analyze Impact**. Related tests can be included. Mark any file for critical review manually.

The analyzer reuses Repository DNA's resolved incoming and outgoing links. Breadth-first traversal finds the shortest observed path from a target to each dependent, visits each file once, and stops at the configured depth and limit. Graph arrows point from the changed file toward potential dependents. Expand folders, zoom, pan, or use the searchable findings table to inspect paths and evidence. Results are marked stale when the repository analysis changes.

Symbol mode narrows direct imports using recorded imported names. Namespace and dynamic imports remain uncertain, and later symbol propagation is treated as unverified. Static parsing can miss runtime links, configuration consumers, external clients, and unsupported languages. Coverage is the percentage of eligible files fully parsed by Repository DNA. Review priorities reflect the selected scenario, distance, evidence confidence, and manual critical marks.

The verification checklist includes affected tests, detected public exports, and suggested validation commands from package manifests. Commands are never run. **Generate Safe Modification Context** opens a file review before transferring selected files and the checklist to Smart Context. Review the generated preview before copying or downloading it. Markdown and JSON impact reports are also available. Results and selections remain in memory.

#### Test coverage

Use **Change Impact → Test coverage** to paste or import a unified Git diff and an LCOV or Istanbul `coverage-final.json` report for the same revision. Both inputs stay in memory, up to 500 KB each. Missed lines have zero executions. Lines with no measurement are listed as unknown and excluded from the percentage. The explorer uses Istanbul statement starts and the largest count per line. Paths must match exactly or have a unique suffix matching the full diff path. **Trace file impact** opens a matching project file. The JSON export omits the source text.

#### API contracts

Open **Change Impact → API contracts** for an inventory of discovered handlers, callers and screens. Select a source location to trace the file. Compare two OpenAPI 3.0 or 3.1 JSON specifications (500 KB each) to flag removed operations, parameter changes, newly required inputs and changes to JSON response fields. The comparison follows local references and nested arrays. Review composed schemas, constraints, dynamic URLs and external clients separately. A matching route identifies a possible consumer, without proving it reads that field. Export the report before closing the dialog. Specifications stay in memory.

#### Columns, env keys, and prompts

Switch **Change Impact** from **Files** to **Columns**, **Env keys**, or **Prompts** to follow one of them through code, API routes, and imports to the screens that depend on it. Each file is listed with the line that links it. The same map opens from the other suites: the **See what uses** icon beside a key in Team .env or a column in Visual Database Schema, and **See What Uses It** in LLM Prompt Manager. If no project is open, RepoKit asks for one first.

- **Columns** come from `.sql` files (including added, renamed, and dropped columns), Drizzle tables, and Prisma models. Uses are found in ORM calls, SQL strings, and query builders. Columns with the same name in different tables are kept apart.
- **Env keys** come from `.env*` files, code, and config objects built from them. Only key names are read from `.env*` files, never values, and those files are left out when results are sent to Context Packer or Smart Context.
- **Prompts** are text in names such as `SYSTEM_PROMPT`, system messages, and prompt files. A Prompt Manager version is matched by its sentences of four words or more.
- **Limits:** JavaScript, TypeScript, Vue, and Svelte are followed from file to file; other languages show direct mentions only. GraphQL, tRPC, NestJS controllers, and API paths built from variables are not followed. A result shows potential impact, not confirmed breakage.

### AI Readiness Auditor

Open **AI Readiness** after loading a repository and run the audit. The auditor reuses Repository DNA metadata and checks project structure, documentation, AI instructions, test discoverability, and context efficiency. Results include evidence paths, confidence, and suggested improvements with the points each would add. Ticking improvements shows a hypothetical score beside the real one.

The score is a preparedness heuristic. Category weights are 15, 20, 20, 20, 15, and 10 respectively for structure, documentation, instructions, security and privacy, tests, and context. Security and privacy remain unassessed, so results are provisional. Passed checks earn full credit, warnings earn half, and failures earn zero. Unassessed checks reduce coverage and do not contribute to the score denominator. Inapplicable checks are excluded. A score is withheld below 30% coverage and marked provisional below 85%.

The audit runs locally in a cancellable worker and never executes repository code or tests. Results become stale when the loaded repository or ignore rules change. Reports can be downloaded as Markdown or JSON, copied as a remediation prompt, or printed. Evidence contains generated descriptions and file paths, without source excerpts. Suggestions can open the AGENTS.md editor for review or transfer task hints to Smart Context. Editor notes are appended only after confirmation. Audit results and simulations remain in memory.

Detection uses static conventions and text patterns. Unusual layouts, unsupported languages, and missing or ignored files can affect results. Review suggestions against the project before acting on them.

### Smart Context

Choose **Debug from Error** and paste a stack trace. **Find source** looks up the first 30 distinct locations in the open project, including browser, Node and Python traces. Review the nearby lines, imports and related tests. Choose a file for ambiguous matches. **Use as development task** replaces the current task with a debugging prompt you can edit before generating context. The pasted message and log stay out of the prompt. Use original source locations for bundled code.

Open **Smart Context** with a repository loaded. Describe a task, choose a category and dependency depth, and generate recommendations. Recipes fill in generic task settings. Results show matching signals, dependency links, estimated tokens, and source previews. Pin or exclude files to override automatic selection.

The local search worker reuses Repository DNA metadata and builds a lexical index over eligible files. Ranking combines BM25 source matches with path and symbol matches, category signals, and detected structural metadata. Dependency expansion follows known links and related files with a depth limit and duplicate detection. Scores are relative ranking signals, not probabilities.

The budget includes task text, file wrappers, optional instructions, and a configurable conversation or output allowance. Automatic selection reserves at most a quarter of the available budget for dependency-added files. Pinned and manually included files remain selected when over budget, with a warning. Reduction compares the generated bundle with the same formatting and context mode applied to all eligible files.

Full files are the default. Relevant sections include line numbers and omission markers, with a full-file fallback when no matching lines are found. Structural summaries list detected symbols and links. These modes can omit important context. Review the preview before using it.

Token counts use the existing character estimate or the optional locally bundled `cl100k_base` counter when enabled in Context Packer. Exact counts apply to `cl100k_base` only. Indexes and tasks stay in memory. The selection manifest contains paths and settings, and selected files can be opened in Context Packer. That action transfers file selection only.

The workspace provides a preview, selection manifest, and direct copy or download of the generated context.

### Repository DNA

Open **Repository DNA** after loading a folder, dropping a repository, connecting a writable folder, or choosing the demo. It uses the files already loaded in the workspace.

- Review eligible file and folder counts, nonblank source lines, detected tools, entry points, tests, routes, dependency counts, and parsing coverage.
- Explore architecture, folder, file, and package graphs. Expand groups, search visible nodes, pan, zoom, fit, reset, or open the graph fullscreen. The searchable dependency list provides a keyboard-friendly alternative.
- Select a file to inspect its symbols, imports, incoming and outgoing links, related tests, and estimated tokens. Preview its source or add it and its direct dependencies to Context Packer.
- Switch the graph to **Footprint** to see where an agent went, once Agent Handoff has a starting point. **Mermaid** copies the map with its groups and colors.
- Review evidence for circular imports, unresolved imports, large files, highly connected files, possible cross-layer coupling, and potentially unreferenced files.
- Switch language distribution between eligible file count and nonblank source lines. Source lines include comments and exclude data and documentation files.

JavaScript, JSX, TypeScript, and TSX use the bundled Babel parser for static imports, exports, functions, classes, and component candidates. Relative paths, index files, common TypeScript and JavaScript path mappings, and literal Vite aliases are supported. Static route detection covers common Express-style calls and Next.js app route handlers. Model detection covers Prisma models, common Mongoose and Sequelize declarations, and classes decorated with `Entity`.

Other languages are identified by extension and receive metadata analysis. Configurations are read as syntax and are never executed. Dynamic targets, complex aliases, inherited compiler configurations, framework conventions, and runtime behavior may be missed. Classifications and related tests use heuristics. Unreferenced findings are tentative. Coverage is the percentage of all eligible files successfully parsed as JavaScript or TypeScript.

Analysis runs in a local Web Worker and can be cancelled. Results are cached in memory for the current file set and ignore rules. Graphs group files and limit rendered nodes and edges. Repository contents and analysis results are not stored in browser storage or sent to a service. Imported code and its dependencies are never executed. Repository DNA requires JavaScript modules, Web Workers, and ResizeObserver.

### Context Packer

- Load a folder with the browser folder picker or drag and drop a repository into the window. RepoKit asks before it opens a dropped folder, and reads it in the browser without uploading it. Chrome and Edge also support opening a writable folder for direct config saves.
- Review a searchable, collapsible file tree. Select files individually or by folder, and adjust the ignore patterns.
- Ignored paths, known binary extensions, and files larger than 500 KB are filtered before their text is read.
- Review the estimated token budget and heaviest selected files. Optionally strip comments, prepend generated or existing `AGENTS.md` instructions, and mask detected secrets.
- Preview and copy or download the resulting XML or Markdown bundle.
- Optionally enable exact `cl100k_base` token counts. The tokenizer is bundled locally and loaded on demand. It is exact for `cl100k_base` and an approximation for other tokenizers.

### `AGENTS.md` Studio

- Detect project stacks, scripts, config files, top-level folders, and an existing `AGENTS.md` from the loaded repository.
- Select stack details, commands, coding rules, guardrails, and custom notes. The Markdown preview updates as you edit.
- Copy or download the generated file, or save it into a connected folder in Chrome or Edge.
- Save, apply, import, and export sanitized rule presets. Presets and selected preferences may be stored locally; repository contents are not.

### MCP Studio

- Build an MCP configuration using either the `mcpServers` root key (Claude Desktop and Cursor) or the `servers` root key (VS Code).
- Add Filesystem, GitHub, Fetch / Docs, or Custom server templates and edit commands, arguments, and environment variable placeholders.
- Import an existing `mcp.json` for review. The linter checks missing or duplicate names, missing commands, hard-coded secrets, and broad filesystem paths.
- Preview, copy, or download `mcp.json`, or save it into a connected folder in Chrome or Edge.

## LLM Prompt Manager

**Field evaluation** in the Test-Case Matrix scores recorded JSON for the two selected versions across models, without additional API calls. Enter a JSON object in **Expected answer** for different target values per field, or one scalar for a single target. Use dot paths such as `items.0.price`. Choose exact scalar matching, absolute numeric tolerance, an allowed JSON array, or ignore. Untested or stale recordings are excluded. Invalid JSON fails each scored field. The score weights all scored checks across the recorded cases. Export field accuracy and case outcomes without prompt or response text.

In the **Test-Case Matrix**, remove the examples or edit them, then choose **Add case**. Fill in values for the variables in your system and user prompts. Exact match and contains checks use the expected answer. JSON checks use the selected JSON rules. You can paste a recorded answer for the selected model and version to test locally.

Use **Compare with version** to see both answers and their estimated cost difference. Only cases with recorded responses count toward the pass rate. Changing the input clears its answers. Changing prompt text hides responses for the previous text.

**Run Live Eval** requires an exact saved prompt and sends all listed cases (up to 50) to the selected project. Model calls may incur costs. Live responses update the matrix. Local case edits and pasted answers stay in memory and clear when you reload or leave the project.

**Test reliability** repeats one case 2–10 times per version. Choose the baseline in the matrix. Paste independent answers for a local comparison or select **Live provider** with the exact versions saved. The pass rate uses the current evaluator. Agreement measures how often the most frequent nonempty answer appears after trimming outer whitespace. Exports include metrics and trial outcomes without prompts, inputs or responses.

Live trials alternate versions and send only the referenced variables for each saved prompt. They bypass the evaluation cache and leave saved runs and matrix answers unchanged. The spending limit applies to one test at RepoKit catalog rates. The full estimate reserves one input token per UTF-8 byte plus 256 for message framing and up to 1,024 output tokens per call. Provider pricing and reported usage can differ. Stopping prevents further calls while the current one may still be billed.

## Team .env

Open **Resolution inspector** to compare development, build and production with [Vite](https://vite.dev/guide/env-and-mode), [Next.js](https://nextjs.org/docs/app/guides/environment-variables) or [Node.js](https://nodejs.org/api/cli.html#--env-filefile). Select one folder, choose the Vite build mode or supply Node flags in order, and expand overrides to see file names and line numbers. The inspector uses the default client prefixes, flags sensitive names, and compares keys with static references across the open project. Missing and unused keys are review suggestions. Process variables, interpolation, custom loaders and deployment overrides are outside the preview. The local report contains key names and locations only, with usage counts and flags.

**Validation rules** checks the final matrix values for required keys, types, allowed public labels and dependencies. An optional key triggers dependencies only when set. Rules can cover all environments or one named environment. They stay in memory until you replace the matrix. The encrypted vault is separate.

Choose **Export CI validator**, load the variables in your CI runner and run `node validate-env.mjs production`, replacing `production` with a listed environment. The script returns 0 on success, 1 for failed checks and 2 for missing or unconfigured environments. It exports rules, public allowed lists and environment names. Avoid entering secrets in the rule editor.

Choose **Duplicates** to review keys defined more than once in the same environment. A **Duplicate** repeats a key in a single file. An **Override** comes from separate files, such as `.env` and `.env.local`. Expand a label to see the original file names, line numbers and the definition used in the preview. Keys shared between different environments are expected.

RepoKit processes uploaded files in selection order and Hub files in sorted path order. The preview uses the last definition, even if it is empty. Your framework may load files in a different order. The details show locations only, and **Export .env.example** still exports just the keys.

## DB Schema

Open **Query plans** in PostgreSQL or a MongoDB collection. Paste or import one JSON plan (up to 500 KB) and optionally another to compare metrics and index usage. PostgreSQL accepts `EXPLAIN (FORMAT JSON)` output with or without execution measurements. MongoDB accepts a winning plan or execution stages and can inspect the cursor portion of an aggregation. Expand stages for review hints about scans, joins, sorts, repeated work and disk use. Cost and time are separate. Large inputs and full scans can be intentional. Validate proposed indexes against your workload. Importing plans never connects to a database. Export the review before closing.

Choose **Compare schemas → Pin schema** on a PostgreSQL diagram or MongoDB collection. Load another DDL file or sample, or inspect another connection, then reopen **Compare schemas**. Give each side a name, filter changes and export the differences as JSON. A pin keeps structural metadata in this tab and clears when the account, project or role changes. The comparison uses the last loaded diagram or sample and never connects on its own.

PostgreSQL checks tables, column types, nullability, key flags, foreign key targets, named checks and simple indexes. It compares the presence of a default or named check, excluding expressions and index sort options. Review SQL drafts for supported column additions, type and nullability changes from pinned to current. Open them in **Migration Rehearsal** for an isolated structural preview. Existing data, indexes and constraints still need separate review.

MongoDB compares the observed types and presence rate for each nested field in the two selected samples. Equal rates with different sample sizes match. A field missing from a sample may still exist in the collection.

**PostgreSQL** opens by default. The ER diagram applies `ALTER` statements in order. The SQL editor, inline notes, Markdown summary, live introspection and read-only queries stay available when you switch back from MongoDB.

Use **Pin results** after a PostgreSQL or MongoDB query, then run another query to compare the returned rows side by side. Filter by added, removed or changed records. The default match uses a unique `id` or `_id`. Pick another unique field or compare whole rows, including duplicate counts. Row order is ignored. A missing record in capped results may simply be outside the returned page.

Pins stay in memory for the current connection and collection. Within a MongoDB collection you can compare the original sample with a migration preview. A comparison never reruns the pinned query.

### Local MongoDB samples

Choose **MongoDB** to start with the example shop or use **Import JSON**. Paste a document, an array of documents or JSON Lines, or open a `.json`, `.jsonl` or `.ndjson` file. Choose **Multiple collections** for an object such as `{"users":[{"_id":1}],"orders":[{"userId":1}]}`. Importing replaces the local sample. The sample stays in this browser tab until you reload.

- **Schema** shows the types and presence of each field across the sample. Expand nested fields, inspect a document, or choose **Needs review** to see missing fields, mixed types, repeated IDs and unmatched references. Possible links come from field names like `userId` and the IDs present in the sample.
- **Query** accepts a JSON filter such as `{"active":true,"orders":{"$gte":5}}`. Sort, limit or project the results, or select **Aggregate** and try `[{"$group":{"_id":"$plan","count":{"$sum":1}}}]`. **Supported queries** lists the local subset. Mingo runs it in a browser worker with scripts and writes disabled. Results describe the sample and can differ from a live MongoDB server.
- **Migration** previews one rename, move, removal or type conversion on a copy. Try moving `name` to `profile.fullName`. Review conflicts, compare documents, and select **Query preview** to test the same filter against the preview and original. Missing fields, occupied destinations, blocked paths and invalid conversions leave the document intact. Changes cannot modify `_id` or traverse arrays.
- **Download JSON** saves the entire preview. With unique string, number or ObjectId IDs, **Export mongosh script** saves proposed updates for changed documents only. The script includes the original sample values to check for changes. Review the file and the target database before enabling writes. RepoKit never executes it.

Use a sample of up to 500 KB, 32 collections, 5,000 documents total, 500 paths per collection and 24 levels of nesting. Use ordinary JSON fields without dots or `$` prefixes. Extended JSON ObjectIds (`$oid`) and ISO string dates (`$date`) are preserved for exact matches and export.

### Live MongoDB connections

1. Run the optional RepoKit server and its database setup above. Render runs setup on startup. Sign in, choose a project and open **DB Schema → MongoDB → Live connection**.
2. As an owner or admin, enter a connection name and a `mongodb://` or `mongodb+srv://` URI for a **read-only MongoDB user**. Specify one application database in the URI path or **Database name**. Select **Test and save**. The server checks collection access and encrypts the settings with the project's key. Only connection names and IDs appear in the saved list.
3. Choose a saved connection and select **Connect**. Viewers can list up to 200 collections. Developers, admins and owners can select a collection to read up to 100 documents or 500 KB. Schema discovery stops if a document exceeds the supported sample shape. Use **Refresh** to reload the collection list and sample.
4. In **Query**, **Live** runs the supported filter or aggregation against the full collection through the server. Results stop at 500 documents or 2 MB. Reads have time limits and aggregation cannot spill to disk. **Sample** and **Preview** run in the browser. **Migration** only previews the sampled documents. A downloaded script contains sample values and starts with writes disabled.
5. **Disconnect** restores your local sample and draft. Changing projects or signing out clears the live workspace. Owners and admins can remove a saved connection under **Connections** without changing MongoDB.

The RepoKit server needs network access to MongoDB. Remote connections require verified TLS and credentials. Use percent-encoded credentials and `authSource` when the authentication database differs from the default (the selected database for standard URIs, `admin` for SRV). RepoKit tries explicit seeds or matching SRV targets directly. It accepts `replicaSet`, `authMechanism` (SCRAM), and `tls` or `ssl`. It tolerates `appName`, `directConnection`, `retryWrites` and `w` from copied URIs but controls its own connection and read settings. Remove other options. For trusted local development only, `ALLOW_PRIVATE_DB_HOSTS=true` on the server allows a local address such as `mongodb://127.0.0.1:27017/shop`. Keep this setting off on a shared server.

## Outage Lab

**Slow services** simulates eight sequential requests to a route using one dependency, starting independently of the outage switches. Set per-attempt delay and timeout, retries, retry pause, intermittent failures and the screen deadline. A timeout wins ties. The server may keep retrying after the screen gives up. The fallback label comes from static analysis of the service failure path. **Review in Network Chaos** transfers an editable approximation of the eight browser responses. Review the method and exact path, especially for dynamic routes. Steps cap the added delay at 10 seconds, approximate timeouts with offline responses and pass successful or fallback responses through to the development server.

Open **Missing configuration** to simulate one or more absent environment keys. Review the use sites, adjust the matched service or choose **Trace references only**. The preview starts with every service on and marks unconfirmed paths for review. **Add failures to map** combines the matched switches with existing outages. Export a JSON report containing names and locations without key values. Static tracing can miss dynamic references, defaults and startup checks.

Open a project, then choose **Outage Lab** to see what the app depends on: its databases, the outside services it calls, its API routes, and its screens. Switch a part off, and the failure travels along the map to every screen that needs it. Without a project, an example shop is shown.

- **Red** screens hide the failure. They look empty, old, or as if everything had worked. **Green** screens tell the user. **Yellow** ones could not be followed, so check them by hand.
- **Details:** select a screen to see the line of code that decides it, a suggested fix, and every step from the part to the screen.
- **Copy fix list** copies all hidden failures as a Markdown checklist with files and line numbers.
- **List** shows the same switches and results without the map. Small windows start with it.
- **Recovery priority** appears when several parts are off and screens are affected. Expand it to see which screens each switch would fully restore and which would still be affected. Try **Turn on** to update the simulation. For example, switch off Resend alongside PostgreSQL in the example shop. Checkout still needs Resend even after the database comes back.

Outage Lab reads JavaScript and TypeScript, with routes from Express, Fastify, Hono, Koa, Next.js, and SvelteKit. It recognizes databases and services by their npm packages and by the addresses that requests go to.

**Limits:** the code is read, never run. Requests in Vue and Svelte files are shown as not sure, and GraphQL, tRPC, and NestJS controllers are not followed. Green means the code sets a message. Service timings are assumptions.

## Migration Rehearsal

**Data checks** builds read-only PostgreSQL queries for supported changes to existing tables. Check required fields, length limits, conversions, simple unique keys and single-column foreign keys. Conversion queries use PostgreSQL 16+ input validation. Paste a local JSON sample like `{"users":[{"id":1,"name":null}]}` using pre-migration names and include referenced tables when checking relationships. Only the first 10 affected rows per check are previewed. Missing sample fields are counted separately. Defaults, backfills, custom conversions, collations, partial indexes and composite relationships need manual review. No queries are executed and sample values stay out of the SQL download.

Choose **Deployment compatibility** to compare the old and new app against the schema before and after a migration. Review the suggested names and edit each release’s actual requirements. Enter one `table.column` per line, `table.*` for table existence, or `INSERT orders(customer_id, total)` to check required columns. Simple identifiers and optional schema prefixes are supported. The four checks suggest an order or a staged rollout. They cannot prove data, triggers, permissions or application behaviour. Export the results before closing.

Open a project, then choose **Migration Rehearsal** to play its SQL migrations like a film. Each step changes the table diagram, and the screens beside it show whether their code still fits. Without a project, an example bicycle workshop is shown.

- **Move through the film** with the play button, the film strip, the bar above it, or the keys: Space plays, Left and Right move one step, and with Shift one migration. The film stops by itself where a screen breaks.
- **Red** screens ask for a table or column that is gone. **Yellow** ones may, because the name is too common to be sure. Select a screen to see the old name, the migration that changed it, and the lines of code that lead there. Select a table or column to see who uses it and how it changed.
- **Try a change** before it is a migration: drop or rename something in the diagram, or write SQL. The screens answer as you type, and **Copy SQL** takes the result to your project.
- **Warnings** show steps that would fail, such as dropping a table that another one points at, or adding a required column without a default to a table that may have rows.
- **Copy fix list** copies every old name that is still in use as a Markdown checklist with files and line numbers.
- **Load .sql files** plays migrations from your computer, with or without a project.
- **Test rollback** compares the schema before a selected migration or draft with the result of applying it and then its rollback. It reads matching `.down.sql` files, folder pairs such as `up.sql` and `down.sql`, matching Flyway undo files, and inline Goose, sql-migrate or dbmate Down sections. For simple changes you can start with the suggested reverse SQL. Paste your own for more complex changes. **Simulate rollback** checks the modeled schema in memory. Review any missing columns, changed definitions and potential data loss. Recreating a dropped column cannot recover the original values.

Migration Rehearsal reads folders of `.sql` files, such as those of Prisma, Drizzle, Supabase, and Flyway, in the order of their numbers. It finds old names in SQL strings, in Prisma and Drizzle code, and in query builders such as those of Supabase and Knex.

**Limits:** neither the SQL nor the code is ever run. Migrations written in JavaScript, Python, or Ruby are not read. JavaScript, TypeScript, Vue, and Svelte are followed from the query to the screen; for other languages only the file with the query is listed. Indexes, triggers, functions, and the data itself are not part of the film.

## Growth Lab

**Data distribution** starts with the current table size and active fixes. Select a route and table. For a detected nonunique equality filter, compare even ownership with one large group and equally sized smaller groups, then adjust the large group’s share of requests and a seasonal multiplier. The estimates model the selected filter, leaving other filter assumptions intact. An unchanged read count can indicate a full scan or a limit. Other tables still support the standalone scenarios. Compare offset and cursor entries visited with a suitable ordered index, repeated lookups across frequently read records and extra index entries per insert. These estimates exclude seek costs, cache effects and elapsed time. Export settings and metrics as JSON without running queries or changing your Growth Lab settings.

Set a table size, then open **Traffic simulator**. Start with a common request rate, adjust requests per minute per route, and set unused routes to zero. The simulator multiplies the existing per-request estimates by the rates, using the same table sizes and assumptions before and after the selected fixes. Search filters the list only. Fix switches are shared with the main view. **Export traffic JSON** saves the rates and estimates. Traffic is simulated locally. No load is generated, and the estimates describe rows read.

Open a project, then choose **Growth Lab** to see which API routes get heavy as the data grows. Drag the slider from 100 rows to a million, and each route shows how many rows one request reads. Without a project, an example shop is shown.

- **Move the slider** by its handle, over the curves, with Play, or with the keys: the arrows move it a little, and Page Up and Page Down multiply or divide the rows by ten.
- **Red** routes are heavy: one request reads over 100,000 rows, sends over 5,000 back, or runs over 1,000 queries. **Amber** ones are on their way, and **green** ones stay light.
- **Details:** select a route to see its queries, each with its line of code. The ones that matter come with a square of graph paper: the filled part is what the query reads, and next to it stands the reason, such as a missing index or a loop.
- **What helps** suggests indexes, limits, and combined queries, with the code to add. Switch one on to see the curves drop.
- **How it counts** lists the assumptions, such as 10 admins and two years of dates. You can change how many rows a filter finds, and mark tables that never grow.
- **Copy fix list** copies the fixes that are switched on, or all of them, as Markdown with files and line numbers.

Growth Lab reads JavaScript and TypeScript, with routes from Express, Fastify, Hono, Elysia, Koa, NestJS, Next.js, SvelteKit, Remix, and tRPC. It understands SQL and the queries of Drizzle, Prisma, MongoDB, Mongoose, Sequelize, TypeORM, Knex, Kysely, and Supabase. Tables and indexes come from `.sql` files and from the definitions in the code, including partial, text search, location, and vector indexes.

**Limits:** the code is read, never run, and no database is asked. A loop that tries again until something works counts once, and queries that only run after an error are left out. The numbers are estimates of rows and never of seconds, because the time also depends on the server, its memory, and the size of a row. Queries that are put together while the app runs may be missing, and the page lists the ones it could not read.

## Frontend modules

UI Check, Page Builder, Layout Debugger, and Overflow Scanner look at the same page. Open it once with **Open a page**:

- **From your running app:** drag **Send to RepoKit** to your bookmarks bar, open your app, and click the bookmark. RepoKit gets a copy of the page as it looks right now. This works with any framework.
- **From your project:** a plain HTML page of the open project loads with its styles.

Network Chaos, Bug Reporter, and the live view of Overflow Scanner show your running app itself. For that, the app needs the **RepoKit helper**. Choose **Get the helper** for a Vite plugin that only runs during development, or for a Chrome extension for other apps. The live website may first ask whether RepoKit can reach apps on your computer.

### Rendering verification

Open **Rendering** in the sidebar of UI Check, Page Builder, Layout Debugger or Overflow Scanner. The panel shows the measured CSS viewport, display scale, page size, loaded assets and layout findings. **Partial** flags missing files, disabled scripts, an empty app root and other limits on the measurement. A clean layout scan can still come from an incomplete page. In Page Builder the comparison uses your draft. In Overflow Scanner choose a device to check its copy.

To verify an interaction, install the current **RepoKit helper** in your development app and open its address in the panel. The running app uses the preview’s viewport. Interact with it to reveal a menu, validation message or other state. Actions affect your running app. Measurements refresh after page updates, asset loads and interactions. **Recheck** repeats the measurement. **Disconnect** closes the live frame.

The comparison uses counts and anonymous geometry for the first 80 visible landmarks and controls. It matches by tag and order and lists changes over 1 CSS pixel at equal viewport sizes. Reordered elements can change the matches. Counts are grouped by finding type at the current scroll position. For touch targets and scrolling tests use Overflow Scanner.

### Edit a preview

In UI Check, Layout Debugger and Overflow Scanner, **Select** picks a part. Shift-click to select several. Double-click simple text to edit it, right-click for actions or use **Layers** to find a nested part. **Inspect** shows the selected part’s CSS.

- **Move** snaps to nearby edges and centres. Hold Ctrl to move freely. Use the arrow keys for one CSS pixel or Shift and an arrow for ten. Alt-drag duplicates an element on the copy.
- **Resize** uses corner handles. **Spacing** has green inner padding handles and orange outer margin handles. **Measure** shows the gap from the selection to a part under the pointer.
- Press Escape to cancel a drag. Each completed gesture is one undo step, including edits to multiple elements. **CSS preview** shows the rules in edit order. **Changes** shows source patches. Duplicate markup and changes to a single instance of a repeated source line require manual edits.

### UI Check

**Visual regression** compares two preview captures or local PNGs. Capture the baseline, close the dialog, make an edit, then capture the same viewport at the same scroll position. Save PNGs to reuse across sessions. The local renderer can miss external assets and dynamic content, so import browser screenshots when exact rendering matters. Each image and the combined comparison are limited to six megapixels and 8192 pixels per side. PNG imports are limited to 12 MB.

Drag the divider in **Before / after** or inspect highlighted changes. **Ignore area** excludes a rectangle from scoring. Changing any channel beyond the selected threshold counts one pixel. The allowed percentage uses all non-ignored pixels in either image. Added or removed pixels count even at the highest tolerance. The JSON report includes changed regions, ignored areas, sizes, counts and thresholds. Only PNG downloads include actual screen content.

**Accessibility** numbers the predicted Tab order of the page copy. Step through controls with **Next stop** or choose a finding to highlight its element. **Issues** includes missing names and image descriptions, keyboard access, upward jumps, positive tabindex and estimated low text contrast. Recheck after changing the width or styles. Verify dynamic focus, custom widgets and screen reader behaviour separately in your running app.

- **Wrong** lists what is off, and measures it on the page with thin red lines. **Right** lists what is consistent.
- Click a finding for its fixes, or click any part of the page to change its size, spacing, colours, corners, and words. The lists answer as you go.
- If other parts share a style, RepoKit asks whether to change only this one or all of them.
- **Save to your code** shows the old and new lines first. It writes to folders opened with write access in Chrome or Edge. Otherwise, copy the changes.
- Connect a text to a database column to see whether the longest value the column allows still fits.

### Page Builder

**Data bindings** uses local JSON (up to 500 KB) to configure the current page state. Bind an existing part or insert repeating cards, a table or a form. Repeat a part over an array and bind its descendants relative to each record. One repeating level is supported per branch. Use a truthy or falsy field for visibility. Buttons can call a named prop with the current record and optional validated FormData. Sample values stay out of the generated JSX and TSX. **Data bindings** exports the interactive component separately from the regular static and multi-state exports. The isolated preview uses up to 50 items per list and embedded raster images only. Project CSS and referenced assets still belong to the consuming project.

Use **Page state** to design Success, Loading, Empty and Error independently. New alternatives start with the Success header and footer. **Copy success layout** replaces the active alternative and can be undone. Each state has its own history. **Start over** clears the current layout.

Select a text part and enter a **React data field** such as `title`. The words on the canvas are the fallback when the value is missing. Mark a button to call `onRetry`. In **Code**, choose **Export all states as React** for a component such as `<Orders state="error" data={{ errorMessage: "Offline" }} onRetry={reload} />`. Without this option the original exporter writes just the current layout.

- Drag parts of the open page into rows and columns, then change their sizes and styles. The same checks run while you build.
- Drop in a database table to get a form with the right fields and length limits.
- **Code** gives the page as React or HTML and saves it as a new file. It never overwrites a file, and you still write what the buttons do.

### Layout Debugger

UI Check, Layout Debugger and Overflow Scanner share checks for viewport edges, nested clipping, overlapping text or controls, and uneven alignment or gaps in repeated groups. The scanner also uses these checks in running apps and the CLI. A covered control means another layer intercepted all five sampled points in the visible area. Treat overlap and spacing results as leads for review, especially for intentional layering. Scrollable regions, hidden menus and decorative crops are excluded where identifiable.

The **Container** tab reports how far the box extends beyond either viewport edge separately from overflow inside the box. A temporary width tests the preview only. **Doesn’t work** lists issues for the unmodified width even when an automatic fix is unavailable.

**Layout shifts** opens a running app with the RepoKit helper or an isolated example. Use a browser that reports layout shifts, such as Chrome. Reload to observe startup. Select a timeline event to see its dashed earlier and solid later rectangles in the recorded viewport. The inspector keeps the latest 60 shifts in memory, including events following user input unless filtered. Images, font loads and DOM updates near the shift suggest possible causes. The browser may omit sources or earlier events. The displayed scores are individual shifts.

Choose **Container** to resize one box in the page copy. Click a part to include it and its ancestors in the list. Inspect horizontal overflow and width conditions for CSS size containers. These conditions describe the box, independently of which descendant selectors match. **Find overflow widths** samples every 40px from 120 to 1,200px and refines detected transitions to adjacent pixels. Narrow ranges can be missed. Reset the width or leave the tab to restore the copy.

Layout Debugger tests horizontal overflow in Flexbox and Grid containers at the selected width. It checks whether changing a minimum width, shrink factor, text wrapping, row wrapping or fixed columns actually makes the content fit. Select an item to inspect its sizing and see whether it stretches to fill a row or grid cell. The preview shows the measurements before and after the change on a copy of the page.

Click a part that misbehaves. RepoKit draws the chain of boxes around it and marks the one that causes the problem: the box that stops `sticky`, the layer that traps a `z-index`, the rule, `@layer`, or Tailwind class that wins, or the edge an anchored box runs into. Each fix is tried on a copy first and shown as a before and after change.

### Overflow Scanner

**Find breakpoints** checks every integer width in a range (240–2560 px) on an isolated copy with current edits and localization. Choose a height or use the landscape, short screen or mobile keyboard presets. Keyboard simulation reduces viewport height by the chosen number of pixels. It cannot reproduce native focus or keyboard scrolling. Contiguous failures show the first and last observed widths. Export JSON for affected selectors, measured ranges and suggested media queries. Retest at other heights before using a width rule. Script-driven rearrangements need separate verification on a running app.

Pin a scan and choose **Localization** on a copied page. Try longer translations, Arabic right-to-left layout, long usernames on short labels, or strings without breaks. The synthetic samples are for layout testing. Each switch rebuilds and measures the four preview copies. Compare with the pin, save a picture or copy selectors. **Restore original** brings back the original text and any existing edits. Samples never change your source or the running app.

- Scrolling and picking on one screen happens on all four. With the helper, so do clicks and typing in your running app.
- It marks what sticks out of the page, cut-off words, bars that overlap, and buttons too small for a finger, with their selectors. **Save picture** puts all screens in one marked picture.
- **Pin scan** on a page or a running app, then apply a fix or choose **Check again** in the live view. Review new, resolved and existing findings per selector, issue type and screen. Moving a box alone doesn't create a new issue. Changing a selector can count as a resolution and a new finding.
- The command line scanner returns 1 when something doesn't fit. Add `--baseline` to fail only on new findings. Use the same page and screen sizes. A scan or baseline error returns 2.

```bash
node apps/cli/repokit-scan.mjs http://localhost:5173 --json baseline.json
node apps/cli/repokit-scan.mjs http://localhost:5173 --baseline baseline.json --json current.json
```

### Network Chaos

**Response editor** loads captured JSON or a pasted body. Select a field in the tree to replace or remove it, change its type, or repeat an array. Captured answers stop at 6,000 characters. Paste full JSON for longer responses (100,000 characters, 5,000 values, 24 levels). Save up to 20 fixtures in this tab. **Start mock** replaces any scenario and returns HTTP 200 for matching fetch and asynchronous XHR requests, without sending them to the server. The method, origin and path must match. Query strings are ignored. Other requests, including writes, proceed as usual. Stop the mock or reload the app to restore normal responses. Review fixture contents before exporting a Playwright mock.

Open **Scenario builder** for a sequence of up to eight matching requests. Pick a method and an exact path, such as `GET /api/weather`. Host and query strings are ignored. Add delays, simulated 429, 500, 503 or offline responses and a normal response. Normal requests reach the server. Every request after the last step proceeds normally, including writes. Use a development environment.

Choose **Start scenario** and use the app. Each matching fetch or async XMLHttpRequest consumes one step, including overlapping requests. The timeline shows response codes, waits, possible repeated writes and visible changes. Retry-After checks use the captured URL, operation and body. A matching background refresh can count too. **Stop scenario** cancels unused steps. Changing a lever also ends the sequence. Update the helper in an existing app to enable scenarios.

**Save in this tab** keeps a named plan in memory. **Export Playwright route** downloads the route setup to insert inside a test before navigation. Supply your own interactions and assertions.

- **Order of answers** lets the first request finish last, which shows old answers that overwrite new ones.
- **Waiting time** adds 3G, slow 3G, or a time out, or holds requests so you can look at the loading state. It also measures how far the page jumps.
- **What comes back** sends half of the JSON, broken JSON, 429, 500, or no connection.
- **500 once** resets timing and ordering and returns a simulated 500 for the next matching fetch or XMLHttpRequest. The request does not reach the server. Later requests go through normally. Try **Show the weather** and **Try weather again** in the example. With your app, use the latest helper and narrow the filter to the endpoint or GraphQL operation you want to test.
- RepoKit never resends a request. It watches for a matching method, URL, operation and captured body after the failure, including automatic retries. The elapsed time includes any wait before retrying. A successful response and a visible page change are reported separately. A matching background refresh can also be counted.
- Every request says what the app made of it, suggests a fix, and can be copied as a `fetch` call. GraphQL requests are told apart by their operation.

### Bug Reporter

In **Generate test**, add checkpoints after navigation or any recorded action. Exported Playwright tests use named steps for each action and check. **Verify fix** compares two Playwright JSON reports for a selected test and project. Paste or upload each report (up to 500 KB). Review the failing step, expected and received values when available, retries and optional screenshots side by side. Mark a reproduced issue as fixed while waiting for a retest. Only a failure followed by a clean pass is verified. The exported summary contains test names, outcomes, step positions and timings. Review names before sharing. Imported reports stay with the bug in this tab. Additional screenshots clear when you switch reports.

Choose **Start recording** before reproducing a bug in a development app. **Point at a bug** stops recording and attaches up to 50 actions to that report. Clicks, text edits, checkboxes, single selections, Enter, Escape and Tab are supported. Typed and selected values are omitted. Recording needs the updated RepoKit helper and stays in this tab.

Enter **Expected behavior** and choose **Generate test**. Check the starting path and choose exact page text, element text, visibility or absence. Review the editable code before copying or downloading `regression.spec.js`. Set Playwright’s `baseURL` to your test app and supply numbered `REPOKIT_INPUT_1`, `REPOKIT_INPUT_2` environment variables for test values. Verify generated selectors and dynamic paths. The test runs against a real app and can write data.

To include a failure sequence, open **Scenario builder** in Network Chaos and choose **Build test in Bug Reporter**. Record in your test app and generate a test with the route enabled. The exported test applies the sequence before navigation and checks that every step ran. Recording itself does not simulate the failures.

In RepoKit or the standalone helper, add **Steps to reproduce**, **Expected behavior** and **Actual behavior** to a marked bug. Write one step per line. The prompt numbers the steps and skips empty fields. In RepoKit you can switch between reports without losing your notes.

The prompt includes the file and line, sizes, styles, Tailwind classes, the latest console errors and failed requests. Choose which details to include in RepoKit. The file and line come from [React Grab](https://github.com/aidenybai/react-grab)'s open-source engine for React, and from source attributes elsewhere.

RepoKit masks recognized secrets in the prompt. Keep sensitive details out of your notes and review the prompt and screenshot before sharing either.

### Asset Workbench

- Open **Components → Design system** to choose from all 60 designs. Pick a size and appearance, save named variants, set the initial state and decide which text props consumers can change. **Shared theme** controls colour, typography, spacing and radius.
- **Export system ZIP** includes React TypeScript source, token files, light and dark themes, Storybook stories, usage guides and browser interaction tests. In the extracted folder use Node 24 and installed Chrome. Run `npm install`, `npm run typecheck`, `npm test` and `npm run storybook`.
- **Save editable JSON** keeps the selection and settings in a portable `design-system.json` file up to 500 KB. Use **Import JSON** and review the selection before loading it. The generator works on a copy of the component drafts. **Exchange with Components** lets you bring in a newer draft or explicitly replace one for advanced edits.
- Drop pictures, SVG files, `.glb` files, or a folder with a `.gltf` model. A movable line and a lens show before and after of the same place, and **Go to the worst place** jumps to where the file lost most.
- Pictures become WebP, AVIF, JPEG, or PNG. **As small as it can be** looks for the lowest quality that still looks the same everywhere.
- SVG files lose what editors left behind, and their paths get shorter. **Copy as React** gives a component.
- 3D models show triangles, draw calls, and texture memory, and a budget for a phone or laptop. Their textures shrink, and the geometry stays as it is. Draco, meshopt, and KTX2 models open too.
- In **Tuner**, choose one of 12 easing curves and drag its handles or enter exact control points. Try eight gradient kinds and six palettes, adjust the colour stops, and move the centre or change the repeat count where available. Each of the nine shaders keeps its own colours, size, speed and strength while the workbench stays open.
- Under **Tuner → Shader → Interactive & 3D**, try mesh gradients, a liquid button, a glowing orb, a spotlight, a holographic card, water distortion, a particle field, a product turntable, noise and rotating shapes. Adjust colours, lighting, speed, render resolution and frame rate. For 3D scenes you can also orbit, tilt and zoom. The turntable uses a built-in flask model. Edits stay with each scene until you reload.
- Move the pointer over the preview or focus it and use the arrow keys. Home recentres the view. Playback starts paused when reduced motion is on. **Copy** or **Export** gives you a Three.js module or React component with the current settings. **Download starter ZIP** includes both versions, a Vite demo and setup instructions. Run `npm install` and `npm run dev` in the extracted folder. Previewing the scenes requires WebGPU or WebGL 2. You can still edit and export them without 3D support.
- **Shadow** lets you stack and reorder up to six inner or outer shadows. **Glass** controls tint, opacity, blur, saturation and noise. **Border** offers solid, dashed, gradient, animated and glowing edges. **Background** creates mesh gradients, dots, grids and waves. Preview the effect on a card or button, then copy or download CSS, Tailwind JSX or React. Animated borders respect reduced motion.
- Choose **Apply to component**, select a preset and state, and check the preview before applying. Each effect is copied to the draft. Open **Visual effects** in the component properties to edit or remove it. Default effects carry over to other states until you override them. When combining glass and a background, check the text contrast against the actual page.
- In **Tuner → Motion**, start from 11 presets including magnetic buttons, flip cards, scroll reveals and staggered entrances. Drag clips to change delay, drag their edges to trim them, and move diamonds to place keyframes. Use the arrow keys for small changes or Shift with an arrow key for larger steps. Scrub the ruler to preview a moment. Edit translation, scale, rotation, 3D turn and opacity per keyframe. Choose easing, repeats or a continuous loop. For a custom curve, select **Open Curve Tuner**, adjust the handles and choose **Use easing in Motion**.
- Use **Apply to component** to attach the animation to any preset or state. Reopen it from **Motion** in the component properties. Export a standalone HTML demo, CSS, React or Tailwind JSX. The HTML and JSX files include event handlers for clicks, pointer movement and scrolling. Use the `exiting` prop in React or Vue, or `data-exiting="true"` in HTML, before removing an element. Exports respect reduced motion. You can still play or scrub the timeline manually.
- **Copy** or **Export** uses the selected format and current settings. Curves and gradients support CSS, Tailwind JSX and React. Shaders export a Three.js Shading Language (TSL) colour node, a Three.js mesh factory or a React component. Shader code uses Three.js, and the React motion curve uses `motion/react`.
- **Components** has 60 presets across 12 categories. Edit the content, colours, spacing, type and motion in **Default**. Select Hover, Active, Focus, Disabled, Loading, Error or Success to override the label and appearance for that state. Try the controls in the preview. Changes stay in memory while the workbench is open.
- In **Code & export**, copy or download React JSX, React TypeScript, Tailwind JSX, Vue, HTML or CSS. The ZIP includes a working HTML demo, styles and usage instructions. The exported component starts in Default and includes your state changes.
- In **Tokens**, choose one of five starting themes or enter a brand colour. The palette keeps your colour at 500. Edit **Light** and **Dark** separately and compare text, muted text and button contrast on the two previews. Ratios below 4.5 are flagged for review. The checks cover the solid colours shown in the sample.
- Under **Type, spacing & effects**, set the font, type scale, spacing unit, corner radius, shadow depth and animation duration. Select a shade or scale value to copy its CSS variable. **Code & export** includes CSS custom properties, Tailwind CSS v4 theme configuration and JSON. The ZIP contains all three. Use either stylesheet and set `data-theme="dark"` or `data-theme="light"` on a container. The prefix is normalized for CSS and filenames.
- Preview a component and choose **Link to Light** or **Link to Dark**. You can also link all 60 presets. Changes to the theme update linked components, while manual property edits, states, visual effects and custom animations stay in place. In **Components**, change the theme or unlink it to recover the original values. Exported components include fallback values and the ZIP adds a shared token stylesheet. Links and edits stay in memory until you reload.
- Choose **Save to library** in **Components**, **Tokens** or **Tuner**. Give the design a name and optionally type a new collection or choose an existing one. Each saved component includes its eight states, applied effects, motion and any linked theme. You can also save a theme or any individual tuner preset, including a shader or interactive scene.
- Open **My Library** to search, filter by type, mark favourites or open a design in its editor. Click the name or preview to open it. Opening a themed component restores the shared theme, which can update other linked drafts. Edit the name or collection, duplicate a design, or save changes as a copy. The saved version stays unchanged until you explicitly update it.
- **Export ZIP** downloads the generated code for all matching items in separate folders. The ZIP is for using the code in your projects. Editable library entries live in IndexedDB in this browser profile on this site. Clearing site data removes them. Files from **Files**, project contents and values typed into interactive previews stay out of the library.
- Choose **Test & use** on a component or in **My Library** to check a state on phone, foldable, tablet and desktop screens. Add a custom width from 280 to 2000px. Each preview zooms to fit its tile. **Copy report** includes the measured dimensions and findings at the actual widths.
- Open a layout finding in **Layout Debugger**, try a suggested text colour in **UI Check**, or explore all four widths in **Overflow Scanner**. Contrast is estimated from the visible text and background colours. For gradients, check the lightest and darkest areas visually too. Changes stay in the review until you return to Asset Workbench. Your open page and component draft stay intact.
- **Insert in Page Builder** adds an editable copy of that state to your current layout. You can undo the insertion. Use the component's own **Code & export** for event handlers and interactive motion.
- In **Files**, use **Test & use in a page** to preview an optimised image or SVG and edit its alt text. Models use a poster captured from the current angle with a link to the optimised GLB. In Page Builder, choose **Code → Page and assets ZIP** and keep the included files beside the page in your project.
- In **Tokens → Match Repository Hub styles**, review suggestions from the open project's CSS, SCSS and Less files. Apply supported literal colours, sizes, spacing, radii and durations to the theme or undo the match. The suggestions show each source file and property. No project files are changed.

**Limits:** saving changes to code works for React and plain HTML; in Vue and Svelte projects, copy them by hand. In UI Check and Layout Debugger, "wrong" means that something differs from what is around it. That can be on purpose. The limits of the 3D budget are rules of thumb. The live modules were tested in Chrome.

## Getting Started

Install a recent Node.js release, then run:

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. Choose **Try Demo Project** to explore the workflows without selecting a folder.

## Workspace Controls

- **Search:** press **Ctrl+K** (**⌘K** on a Mac) on any page to find files, columns, env keys, prompts, and actions. **Enter** opens a result. **Ctrl+Enter** follows a column, key, or prompt.
- **Follow one thing:** use the pin beside a database column, env key, or prompt. A bar in every suite then shows the files and screens that use it, and which other columns, keys, and prompts the same code uses. The column is marked in the diagram and Database Check, the key in Team .env, and the files in the tree and graph. **Limits** are those of the impact map: results come from static analysis.
- **What left this page:** the paper-plane button counts the requests that carried something you typed or loaded, and lists every request RepoKit made, such as "3 prompts sent to OpenAI". It never shows what was sent. The list is kept in memory only, and also names any other site the browser contacted.
- **Back and Forward** move between tools and suites. Addresses hold the name of the page only, never a project, file, or key name.
- In LLM Prompt Manager, **Apply** beside a Database Check finding changes the JSON Schema for you. **Undo** or **Ctrl+Z** in the editor takes it back. The prompt text is not changed.
- The Context Packer keeps the selected file count, token count, output format, and export actions together at the top of the workspace.
- Output previews support text search, match navigation, line numbers, and line wrapping. Search is limited to the first 2,000 matches.
- On desktop, drag the divider beside the repository tree to resize it. In the configuration workspaces, drag the divider between the editor and preview when both are visible. Focus a divider and use the arrow keys to resize it with the keyboard.
- On smaller screens, use the **Editor** and **Preview** controls to switch panes in the configuration workspaces.

## Development Checks

```bash
npm run lint
node --test
npm run build
```

For the browser checks of both sides, start **npm run dev** and run **npm run test:browser** in another terminal. The check requires installed Google Chrome and defaults to the local Vite server on port 5173. Set REPOKIT_URL to use another local server.

The Node test runner covers the core logic, including preview search. There is no `npm test` script; use `node --test`.

The production build writes static files to `dist/`. No server-side code is required. To deploy below a URL subpath, set Vite's `base` option in `vite.config.js`.

The production build ships the exact tokenizer’s rank table as a local JSON file. The app loads it on demand and includes it in the offline copy. Asset Workbench loads the 3D engine and picture codecs only when needed and excludes them from the offline copy.

## Browser Support

| Capability | Browser support |
| --- | --- |
| Folder selection and downloads | Browsers that support the `<input webkitdirectory>` attribute; downloads use browser file downloads |
| Drag-and-drop folders | Browsers that expose `webkitGetAsEntry()` for dropped directory entries |
| Direct folder open/save | Chromium browsers (Chrome and Edge) with the File System Access API |
| Install as an app | Chrome and Edge show an install icon in the address bar. Safari: **File > Add to Dock** on a Mac, **Share > Add to Home Screen** on an iPhone |
| Copy to clipboard | Requires browser clipboard support and the browser's normal clipboard permission rules |
| Handoff ZIP export | Modern browsers with Blob downloads and JavaScript modules |

Folder and clipboard APIs can behave differently across browsers. Direct folder writes are only offered where the File System Access API is available.

## Privacy and File Handling

- All repository parsing, secret scanning, bundle generation, and MCP linting run in the browser.
- RepoKit does not send files or MCP environment values to a server and does not persist them in `localStorage`.
- `localStorage` is used for lightweight preferences, theme selection, and sanitized `AGENTS.md` presets only.
- The optional tokenizer uses local data and makes no requests to a CDN or model API.
- After the first visit, the browser keeps a copy of RepoKit's own files (`public/sw.js`), so it opens without internet. Projects, secrets, and answers from the server are never part of that copy.
- Pages, pictures, and models opened on the Frontend side stay in memory too. The helper talks only to the RepoKit window that shows your app.
- File processing stays in memory. Downloads use `Blob` URLs, copying uses `navigator.clipboard.writeText`, and folder writes use the browser's File System Access API when available.

## Project Layout

```text
public/         App icons, install details, and the offline copy
src/
  components/   React views for the workspace workflows
  context/      Shared workspace state and derived outputs
  core/         Pure parsing, filtering, linting, and output-building logic
    repository/ Repository DNA analysis, graph aggregation, and worker
    smartContext/ Local retrieval and ranking
    readiness/   Preparedness rules, scoring, reports, and audit worker
    impact/      Dependency traversal, column/env/prompt tracing, impact graph, reports, and workers
    handoff/     Handoff model, report import, document generation, scope check, and ZIP export
    outage/      Outage Lab: finds parts, routes, and screens, and follows each failure between them
    rehearsal/   Migration Rehearsal: plays migrations step by step and finds code that uses old names
    growth/      Growth Lab: follows each route to its queries and estimates the rows they read
    page/        Frontend: findings, code changes, reasons, screen sizes, and written pages
    helper/      Frontend: broken answers, requests, and bug prompts
    assets/      Asset Workbench: 3D files, SVG paths, damage, budgets, tuner and component exports
  data/         Built-in presets, demo repository, and example projects
  helper/       The helper that runs inside of other apps, bundled into the plugin and the extension
  hooks/        Workspace analysis, audit, and theme hooks
  modules/      The suites beside Repository Hub, each loaded when it is first opened
  page/         Measures and changes the page shown in a Frontend module
  shaders/      Shaders of the Asset Workbench, for the preview and for copying
apps/cli/       Command line tools: Team .env and the screen scanner
browser/        Checks of both sides in real Chrome
tests/          Node tests for core logic
```
