# AGENTS.md — Usenet Wire

Project instructions for AI coding agents. The rules below are adapted from `G:\zed\agent_rules\languages\typescript-javascript.md`, `G:\zed\agent_rules\languages\node-backend.md`, and `G:\zed\agent_rules\languages\react-nextjs.md`.

## Project

- Usenet Wire is a local Usenet release desk. It reads Newznab-compatible indexers, NZBHydra2, and Prowlarr, groups releases into one feed, searches indexers, and sends NZBs to SABnzbd or NZBGet.
- Stack: TypeScript (`strict`), ESM, Node.js 22.12+, Express 5, zod 4, React 19, Vite 8, vitest 5, plain CSS, local JSON storage.
- Layout:
  - `server/` — Express app, services, scheduler, storage, encryption, indexer and downloader clients.
  - `shared/` — shared DTOs, settings constants, validators, and category data.
  - `web/src/` — React SPA, pages, components, API client, theme helper, styles.
  - `tests/` — vitest tests with local stub servers.
  - `docker/`, `Dockerfile`, `.github/workflows/` — container image, Unraid entrypoint, CI, and GHCR workflow.
- `data/` holds runtime state and secrets (`config.json`, `state.json`, `secret.key`). It is ignored by git. Never commit it or copy its contents into docs, tests, or logs.

## Commands

Use npm only. The lockfile is `package-lock.json`; do not add pnpm or yarn lockfiles.

```sh
npm run typecheck    # tsc for server and web
npm test             # vitest run
npm run build        # vite build to dist/web
npm start            # tsx server/index.ts
npm run dev          # API on 8787 plus Vite on 5173
```

- No lint script or formatter config is configured. Do not claim lint ran. Do not add a lint dependency unless the user asks.
- CI (`.github/workflows/ci.yml`) runs `npm ci`, typecheck, test, and build on Node 22 and 24.
- Before saying work is done, run `npm run typecheck`, `npm test`, and `npm run build`, and check each exit status.
- UI changes need a real browser check. If you did not view the UI, say so.

## Required project documentation

Keep these files current so a new thread can reload state from disk:

- `docs/PROJECT_STATE.md` — current status, what works, what does not, next steps, recent decisions.
- `docs/SPECS.md` — behavior specifications and constraints.
- `docs/task.md` — granular task checklist.
- `TODO.md` — high-level backlog.
- `AGENTS.md` — this file.
- `README.md` — human overview; keep the AI Assistance Disclosure at the end.

Do not overwrite existing docs only to refresh them. Update the parts that changed. Write real content derived from the code, not empty stubs.

## Workflow

- On starting a new thread, read `docs/PROJECT_STATE.md`, `docs/task.md`, `TODO.md`, and the relevant code before answering.
- Mempalace tools (`mempalace_diary_read`, `mempalace_search`, `mempalace_kg_query`, `mempalace_checkpoint`, `mempalace_diary_write`) are available only when the MCP server is connected. If they are not connected, say the server is not connected instead of guessing from memory.
- After substantive work, update the docs. Persist a mempalace checkpoint when the tools are available.
- Never commit, push, amend, force-push, or open a PR unless the user explicitly asks. Stage only intended files after inspecting `git status` and `git diff`.
- Full tool access is granted for requested work: run commands, install packages, and edit files without asking again. Ask only when a requirement is genuinely unclear or a new dependency is needed.

## TypeScript / JavaScript rules

- Use TypeScript with `strict`; no `any`. Use `unknown` plus narrowing at boundaries.
- Prefer `satisfies` over bare annotations when checking literal shapes.
- Derive types from schemas (`z.infer<typeof X>`) instead of duplicating shapes.
- Avoid new non-null assertions (`!`); narrow explicitly.
- Use ESM imports (`"type": "module"`).
- Use zod for runtime validation at trust boundaries: HTTP input, external API responses, and stored data.
- Keep Node.js compatibility with `engines.node >=22.12`; check before using newer APIs.
- Use vitest for tests. Match the existing naming and file layout.
- Barrel files only when they do not create circular imports.
- Do not edit `package-lock.json` by hand; use npm.
- Do not add comments unless asked. Keep existing comments unless the related code changes.
- Prefer minimal, surgical changes. Do not refactor unrelated code.

## Node.js / Express backend rules

- Keep the route → service → store split. Routes validate and call `WireService`, `ReleaseService`, `RefreshService`, or the catalog; they do not touch the store directly.
- Handle errors explicitly. Throw `AppError` or let zod fail; the central error handler maps errors and redacts secrets. Do not swallow errors silently.
- Do not log secrets, API keys, passwords, or NZB URLs. Use the existing redaction helpers.
- The event loop is single-threaded. Do not add busy loops, large synchronous scans, or CPU-heavy inline work.
- Keep caches and history bounded. `runs` is capped in the scheduler/store path; keep similar limits for new data.
- Never put `process.exit` where it can drop pending writes. Preserve graceful shutdown in `server/index.ts`.
- Validate request bodies with zod and limits (length, count, enum, integer ranges), not just types.
- Persist config and state through `DataStore` atomic writes. Keep secrets encrypted (`enc:v1:`, AES-256-GCM) on disk.
- Logging currently uses `console.log`/`console.error` with `[usenet-wire]` in a few places. Match the local style unless the user asks for structured logging.

## React / frontend rules

- This is a React 19 + Vite single-page app, not Next.js. There is no server-side rendering and no App Router.
- Keep the existing plain CSS in `web/src/styles.css` and the light/dark theme system in `web/src/theme.ts`. Do not add Tailwind or another styling system.
- Theme choice is stored in browser `localStorage` under `usenet-wire.theme`; light is the default. Settings that affect the server (auto refresh, release groups) are saved through `/api/settings`.
- Use shared DTOs from `shared/types.ts` and API calls from `web/src/api.ts`; do not duplicate response shapes.
- Extract components before they exceed about 150 lines; prefer composition over prop drilling.
- Use stable ids as keys, never the array index for lists that can reorder.
- Accessibility baseline: real buttons and links, visible focus, labels on inputs, no `div` with `onClick`.
- Avoid `any` leaks from props or API data.
- The UI polls `/api/status` every 5 seconds. Keep timers and effects cleaned up.

## Security and privacy

- The server binds `127.0.0.1` by default. In Docker it binds `0.0.0.0` inside the container; port publishing controls reachability.
- API keys, passwords, and NZB links must never be sent to the browser. Show only masked hints.
- Error messages are redacted before they reach the UI or logs.
- Do not weaken the CSP or security headers in `server/app.ts` without a specific reason.
- Keep `data/` out of git and out of messages.

## Windows notes

- Freebuff runs commands in Git Bash. Use POSIX syntax there. PowerShell scripts use full cmdlets and quoted paths.
- `.gitattributes` sets CRLF for `*.bat` and `*.cmd`; `.editorconfig` sets LF for other files. Keep line endings consistent.
