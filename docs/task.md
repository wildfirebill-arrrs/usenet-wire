# Task Checklist — Usenet Wire

## Core app

- [x] Express API with JSON storage in `data/` and atomic writes (`server/store.ts`)
- [x] AES-256-GCM secret encryption and key file (`server/secret-box.ts`)
- [x] Newznab and NZBHydra2 client, feed parsing, caps/search/download (`server/newznab.ts`)
- [x] Indexer CRUD, test, pause, and URL normalization (`server/wire.ts`, `server/app.ts`)
- [x] Downloader CRUD, test, pause for SABnzbd and NZBGet (`server/downloaders.ts`, `server/wire.ts`)
- [x] Prowlarr connect, list, import, catalog browse/detail, catalog add (`server/prowlarr.ts`, `server/wire.ts`)
- [x] Feed refresh, per-indexer results, health updates, bounded run history (`server/refresh.ts`, `server/feed.ts`)
- [x] Scheduler with configurable auto refresh and interval, one refresh at a time (`server/scheduler.ts`)
- [x] Feed grouping, dedup, filters, live search, send tray (`server/feed.ts`, `web/src/pages/FeedPage.tsx`)
- [x] SABnzbd upload and NZBGet JSON-RPC send with link fallback (`server/downloaders.ts`, `server/nzb.ts`)
- [x] Activity: send history and refresh log (`server/wire.ts`, `web/src/pages/ActivityPage.tsx`)
- [x] Secret redaction and API key masking (`server/errors.ts`, `server/dto.ts`)
- [x] Settings page: dark mode, auto refresh, release group filter (`web/src/pages/SettingsPage.tsx`, `shared/settings.ts`)
- [x] Release group detection and read-time filtering with hidden counts (`server/feed.ts`)
- [x] Theme persistence in browser `localStorage` (`web/src/theme.ts`)

## Packaging and delivery

- [x] Production build served by Express with SPA fallback (`server/app.ts`, `vite.config.ts`)
- [x] Windows one-click launcher `start.bat`
- [x] Multi-stage `Dockerfile` and `PUID`/`PGID` entrypoint (`docker/entrypoint.sh`)
- [x] CI workflow on Node 22 and 24 (`npm ci`, typecheck, test, build)
- [x] Docker workflow for GHCR with smoke test
- [x] README screenshots and documentation
- [x] README ends with AI Assistance Disclosure

## Tests

- [x] Newznab parsing tests (`tests/newznab.test.ts`, 12 tests)
- [x] Scheduler tests (`tests/scheduler.test.ts`, 3 tests)
- [x] Backend integration tests (`tests/integration.test.ts`, 2 tests)
- [x] Settings and release group tests (`tests/settings.test.ts`, 8 tests)

## Documentation under global coding rules

- [x] Add `AGENTS.md` with project instructions and language/framework rules
- [x] Add `TODO.md` backlog
- [x] Add `docs/PROJECT_STATE.md`
- [x] Add `docs/SPECS.md`
- [x] Add `docs/task.md`
- [x] Confirm `README.md` exists and ends with the AI Assistance Disclosure (not rewritten)
- [x] Run typecheck, tests (25 passed), and build after the docs update
- [ ] Commit the docs when the user asks (not requested)

## Pending / optional

- [ ] Add a lint/format script if the user wants one (none configured today)
- [ ] Build the Docker image locally and run the smoke test
- [ ] Live check against real indexers and download clients after connection or transport changes
