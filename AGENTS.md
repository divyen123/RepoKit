# AGENTS.md

## Project Overview
RepoKit is a developer platform with two sides, Backend and Frontend, and seven suites on each. `src/core/suites.js` lists them.

Backend:
1. **Repository Hub** (100% client-side, browser-only processing): Needs Attention, DNA, Change Impact, AI Readiness, Context Packer, Smart Context, AGENTS.md Studio, MCP Studio, and Agent Handoff
2. **LLM Prompt Manager** (prompt versioning, eval matrix, model comparisons, cost/latency charts)
3. **Team .env** (env matrix, AES-256-GCM envelope-encrypted vault, RBAC, audit logs, expiring share links, CLI)
4. **Visual Database Schema** (PostgreSQL ER diagram canvas via `@xyflow/react`, CodeMirror 6 SQL editor, read-only sandbox)
5. **Outage Lab** (100% client-side: a map of databases, services, API routes, and screens via `@xyflow/react`; switch a part off to see which screens hide the failure)
6. **Migration Rehearsal** (100% client-side: plays SQL migrations like a film on a table diagram via `@xyflow/react`; screens that still use an old table or column turn red)
7. **Growth Lab** (100% client-side: estimates the rows each API route reads as tables grow from 100 rows to a million, never seconds; switch a suggested index, limit, or combined query on to see the effect)

Frontend (all 100% client-side, all start with an example):
1. **UI Check** (finds and fixes what is slightly off on a page, saves to the code)
2. **Page Builder** (drag and drop with the parts and styles of the open page)
3. **Layout Debugger** (why sticky, z-index, a class, or an anchor fails)
4. **Overflow Scanner** (four screens at once; the same checks in `apps/cli/repokit-scan.mjs`)
5. **Network Chaos** (holds, swaps, and breaks the answers a running app gets)
6. **Bug Reporter** (click and red box become one prompt; uses `react-grab/primitives`)
7. **Asset Workbench** (pictures, SVG, and 3D models before and after; curve, gradient, and shader tuner with Three.js)

## Tech Stack
- Frontend: React + Vite (JavaScript / JSX), Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`
- Backend (`apps/server/`, Phase 2+): Node.js + Fastify + PostgreSQL + Drizzle ORM + Node `crypto` (AES-256-GCM envelope encryption)
- Node built-in test runner (`node --test`) for `src/core/` and pure backend modules

## Strict Architecture Rules
- **Repository Hub stays 100% client-side**: zero uploads of repo source files, zero telemetry, all file processing in memory.
- Keep all pure logic inside `src/core/` with NO React or DOM imports (except browser IO helpers in `download.js` and `fileSystem.js`). Code that measures or changes a page goes in `src/page/`.
- `src/helper/` runs inside other people's apps: no React, no requests of its own, and nothing kept except its own settings in `sessionStorage`. `vite.config.js` bundles it into the plugin and the extension.
- Functions that are sent into another page as text (`collectPage`, `scanPage`) must not use anything from outside themselves.
- Pages shown in Frontend modules never run their own scripts, except the user's running app and the examples, which are sandboxed.
- Heavy suite libraries (`@xyflow/react`, CodeMirror 6, charts, Three.js, picture codecs) must remain lazy-loaded per suite so initial load stays lean. `js-tiktoken/lite` + `cl100k_base` must remain dynamically imported (lazy chunk, zero CDN fetches).
- Check `shouldIgnorePath()`, `isBinaryExtension()`, and the 500 KB cap BEFORE calling `file.text()`. Files dropped on the Asset Workbench have their own limits in `src/core/assets/kinds.js`.
- Never persist uploaded file contents, repo text, session tokens, API keys, or MCP/secret env values in `localStorage`.
- Backend secrets & DB URLs must use AES-256-GCM envelope encryption (per-project DEK wrapped by master KEK, unique 96-bit IV, AAD binding). Never log secret values or prompt payloads.
- SQL query runner must enforce a read-only DB role, `BEGIN READ ONLY`, `statement_timeout`, and row/byte caps.
- Use `Blob` + `URL.createObjectURL` for downloads and `navigator.clipboard.writeText` for copying.

## Verification
- After every phase, run `npm run build` and `node --test` (once Phase 1 adds tests) and confirm zero errors. For changes to the screens, also run `npm run test:browser`.
- Keep components concise, modular, and scoped strictly to the current phase.
