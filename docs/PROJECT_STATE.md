# Project State — Usenet Wire

- Location: `G:\zed\usenet\usenet_wire`
- Version: 1.0.0 (`package.json`)
- Updated: 2026-12-24
- Repo: git repository, branch `main`. Last commit at doc time: `cd366fc Add start.bat for one-click server start on Windows` (earlier commits added Docker, GHCR workflow, README links, and the AI disclosure).
- Origin: copy of the original local Usenet Wire project. This folder has its own git history and its own `data/` snapshot, so changes here do not sync with the original folder.

## What works

- **Indexers**: add, edit, test, pause, and remove Newznab indexers and NZBHydra2. A full Newznab API URL is normalized to base URL plus API path. Prowlarr connection, indexer listing/import, catalog browse/detail, and catalog add are implemented. Only Usenet-protocol Prowlarr indexers are imported or added.
- **Feed refresh**: `FeedScheduler` runs one refresh at a time, runs on the interval from settings (5 minutes by default), and schedules the next run one interval after the finish. Auto refresh can be turned off; manual refresh (`POST /api/refresh`) still works. Per-indexer results are recorded in `runs`, with the newest 40 kept.
- **The Wire**: releases from all enabled indexers are grouped into cards; sources, sizes, categories, indexer filters, live search, and a Send tray are present. Group filtering is applied at read time in `ReleaseService.getFeed()` and `search()`, with hidden counts returned to the UI.
- **Sending**: SABnzbd gets an NZB upload through its API; NZBGet uses JSON-RPC `append`. If the NZB download or upload fails, the send falls back to the download link. Each send is logged in Activity with client job number or error.
- **Connections and health**: indexers and download clients have health records and test buttons.
- **Settings**: Appearance dark mode (browser `localStorage`, key `usenet-wire.theme`; light default), auto refresh on/off with interval choice 1/5/10/15/30/60 minutes, and release group filter (`all`, `hide`, `only`) with chips. Server accepts whole-minute intervals from 1 to 1440.
- **Security**: secrets and NZB URLs are encrypted at rest with AES-256-GCM in `data/secret.key`; config and state are written atomically; API keys never go to the browser; masked hints only; error messages are redacted; CSP and security headers are set in `server/app.ts`.
- **Packaging**: Express serves the built web UI from `dist/web` with SPA fallback. `start.bat` checks Node, installs, builds, and starts on Windows. Multi-stage `Dockerfile` runs on Node 24, supports `PUID`/`PGID` through `docker/entrypoint.sh`, and exposes a health check. CI runs `npm ci`, typecheck, tests, and build on Node 22 and 24. The Docker workflow builds amd64/arm64, pushes to GHCR, and smoke-tests the image.
- **Tests**: 4 vitest files cover Newznab parsing, scheduler behavior, backend integration (feed, search, sends, Prowlarr, redaction), and settings/group filtering.

## Checks

- Run on 2026-12-24 in this folder: `npm run typecheck` passed, `npm test` passed (4 files, 25 tests), `npm run build` passed. No lint script exists, so lint was not run. The browser UI was not re-checked because no UI code changed.

## Not verified / known gaps

- No lint or format script exists in `package.json`; only typecheck, tests, and build are available.
- Docker build and smoke test were not run locally in this environment. The workflow exists, but it has not been observed here.
- The tests use local stub servers. Live indexer, NZBHydra2, Prowlarr, SABnzbd, and NZBGet connections are not exercised by the automated tests. No live change was needed for the settings feature.
- `data/` in this folder is a snapshot. The other copy of the app and this folder do not share state.
- UI changes were not re-checked in a browser during the docs update; no UI code changed.

## Recent decisions

- Project docs added on 2026-12-24 to follow the global coding rules: `AGENTS.md`, `TODO.md`, `docs/PROJECT_STATE.md`, `docs/SPECS.md`, `docs/task.md`.
- `README.md` already ended with the AI Assistance Disclosure (commit `17e8730`) and was not rewritten.
- Mempalace is not connected in this session, so no palace checkpoint was written.
- Runtime and layout decisions are recorded in `docs/SPECS.md`.

## Next steps

1. Commit the new docs if the user asks for a commit.
2. Optional: add a lint/format script if the user wants one; do not add it unprompted.
3. Run the Docker workflow or a local image build and smoke test when Docker is available.
4. After any connection or transport change, check a real refresh and a real send, since tests use stubs.
