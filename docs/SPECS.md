# Specifications — Usenet Wire

## Purpose and constraints

- Local release desk for Usenet. It fetches releases from indexers, groups and searches them, and sends NZBs to download clients.
- Must run on a single machine with local JSON files. No external database or cloud service is required.
- Supported runtime: Node.js 22.12 or newer (tested on Node 24), npm 10 or newer, modern browser.
- Stack from `package.json`: TypeScript 7, ESM, Express 5, zod 4, fast-xml-parser, React 19, Vite 8, lucide-react, vitest 5, tsx. No lint or format tool is configured.
- The server listens on `127.0.0.1:8787` by default. `PORT`, `HOST`, and `WIRE_DATA_DIR` override the port, bind address, and data folder. The port must be a number from 1 to 65535.
- Production serves the built SPA from `dist/web`; non-`/api` GET requests fall back to `index.html`. When the UI is not built, GET pages return a plain 404 message. Unknown `/api` routes return JSON 404.

## Connections

### Indexers

- Kinds: `newznab`, `nzbhydra2`; Prowlarr-managed indexers are stored with kind `prowlarr`.
- Input: name (1–80 chars), kind, base URL (1–500 chars), API path (optional, default `/api`), API key, category ids (1–9,999,999, up to 50), feed query (up to 200 chars), enabled.
- A pasted full Newznab API URL is normalized to a base URL and API path.
- API: list, create, update, test input, test saved, enable/disable, delete.
- Only enabled indexers are refreshed and searched.

### NZBHydra2

- Treated as a search and feed source (Newznab under `/api`), never as a download client. Sends always go to SABnzbd or NZBGet.

### Prowlarr

- Config holds URL and API key (`PUT /api/prowlarr` tests the connection and returns indexer count).
- Import lists Prowlarr indexers; only Usenet, search-capable indexers are imported. Already imported indexers are skipped.
- Catalog lists Prowlarr indexer schemas; detail shows fields. Catalog add requires a 12-hex catalog id, a name (1–100 chars), a field map, and defaults `addToMyIndexers` to true. Prowlarr runs its own test before save.
- Prowlarr-backed indexers are fetched through Prowlarr's Newznab proxy.

### Download clients

- Types: `sabnzbd` (API key) and `nzbget` (control username and password; empty credentials when auth is off).
- Input: name (1–80), type, URL (1–500), API key, username (up to 200), password, category (up to 80), priority (integer −100 to 900), enabled.
- API: list, create, update, test input, test saved, enable/disable, delete.

## Feed, grouping, search

- A refresh fetches each enabled indexer's feed, records a run with per-indexer results (found, added, updated, duration, error), and updates releases and health.
- Releases match across indexers by normalized title/identity and merge into one feed card with multiple sources. Feed items include category ids/label, bucket, size, published/first-seen time, grabs, release group, new flag, and sources.
- Search (`POST /api/search`) takes query (1–200 chars), optional category (1000–8999), optional indexer ids (up to 100), and limit (1–100). It runs against enabled indexers and returns items, per-indexer errors, hidden count, and duration.

## Settings

`GET /api/settings` returns and `PUT /api/settings` updates:

| Field | Values | Default |
| --- | --- | --- |
| `autoRefresh` | boolean | `true` |
| `refreshIntervalMinutes` | whole number 1–1440 | `5` |
| `releaseGroupMode` | `all`, `hide`, `only` | `all` |
| `releaseGroups` | up to 50 names | `[]` |

- Invalid values are rejected with 400 and a field-prefixed message. Fractional intervals are rejected by the service message: `Refresh interval must be a whole number between 1 and 1440 minutes.`
- `only` mode requires at least one valid group; an empty `only` list is rejected. Stored config with `only` and no groups falls back to `all`.
- Group cleanup: trim, strip leading dashes (`-`, `–`, `—`), require `^[A-Za-z0-9][A-Za-z0-9._]{0,39}$`, drop blanks and invalid names, deduplicate case-insensitively, cap at 50.
- Release group extraction uses the trailing `-GROUP` token of a release title, excluding common codec/source/format suffixes and pure digits. Releases without a group have `releaseGroup: null`.
- Filtering applies when reading the feed and search results, so a saved change takes effect without a refetch. Hidden releases are counted (`hiddenByGroup`) and shown in a notice. In `hide` mode, releases without a group stay visible.
- Changes require a successful server save. Dark mode is browser-only: `localStorage` key `usenet-wire.theme`, values `light` or `dark`; light is default; applied immediately; if storage is blocked the theme still applies for the visit.

## Scheduler

- Runs only one refresh at a time; concurrent triggers get the same promise.
- Auto refresh on: next run is one interval after the previous run finishes. On startup, if there are enabled indexers and no valid upcoming `nextRefreshAt` within the interval, a startup refresh runs. With no enabled indexers, a timer is armed for the interval.
- Auto refresh off: no timer, no startup refresh, `nextRefreshAt: null`, manual refresh still works and does not arm a timer.
- Changing the interval recomputes the next run from `lastRefreshAt + new interval`; if that time has passed, a refresh starts immediately. While a refresh is running, the change applies after it finishes.
- Status exposes refreshing flag, last/next refresh times, interval in ms, release count, last run, settings, and indexer/downloader counts.
- The UI polls status every 5 seconds and reloads the feed after each refresh.

## Sends and activity

- `POST /api/send` takes a release reference (1–200 chars) and downloader id (1–64 chars). The server downloads the NZB with the indexer key and uploads it to the selected client. If download or upload fails, it falls back to sending the download link.
- Each send is logged with title, indexer, downloader, status (`sent`/`failed`), transfer (`upload`/`link`), remote id, duration, and error.
- `GET /api/activity?limit=` returns sends and runs; limit is clamped to 1–200, default 50.

## Storage and secrets

- Data folder defaults to `./data`, overridden by `WIRE_DATA_DIR`.
- `config.json`: indexers, downloaders, Prowlarr settings, and settings. Secret fields are encrypted (`enc:v1:`).
- `state.json`: releases, refresh log, send history, health, and timestamps. NZB download URLs are encrypted.
- `secret.key`: local AES-256-GCM key, created when missing. Back up together with `config.json` and `state.json`. Losing the key makes saved secrets unreadable.
- Writes are atomic (temp file then rename) and serialized through a write chain. A refresh in progress is reset to false on restart.
- Config and state are validated and normalized when loaded; missing or invalid fields fall back to defaults.

## Security

- Response headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`; non-API paths get a CSP allowing self, inline styles, data images/fonts, and self connections only.
- JSON request bodies are limited to 1 MB. Malformed JSON returns 400; oversized bodies return 413.
- API keys and passwords are never returned to the browser; only masked hints (last four characters of an API key). Error messages and details are redacted against all stored secrets before sending or logging.
- Unexpected errors return a generic 500 message; details are logged only after redaction.

## Web UI

- Views: The Wire (`feed`), Connections (`connections`: Indexers, Delivery, Prowlarr & Hydra tabs), Activity (`activity`), Settings (`settings`).
- The Wire groups releases, supports category and indexer filters, live search, hidden-by-group notices, empty states, and a Send tray. Cards show release group tags and source counts.
- Connections manages indexers, download clients, Prowlarr import/catalog, and NZBHydra2 setup.
- Activity shows send history and the refresh log.
- Settings has three groups: Appearance (dark mode), Auto refresh (on/off and interval choices 1, 5, 10, 15, 30, 60 minutes), and Release groups (mode and chips with add/remove).
- Sidebar, top bar, and footer show countdown, interval, and explicit off/paused state when auto refresh is off. "Refresh now" triggers a manual refresh.
- Plain CSS in `web/src/styles.css` with light palette and `:root[data-theme='dark']` overrides; responsive at mobile widths (no horizontal overflow at 390 px in prior browser checks).

## Tests and delivery

- `npm run typecheck`, `npm test`, `npm run build`; CI runs these on Node 22 and 24 after `npm ci`.
- Tests use temporary data folders, a generated secret key, injected fetch/stub servers, and disabled static serving.
- Docker: multi-stage Node 24 image, runtime installs production dependencies only, runs as root entrypoint that chowns `/data` to `PUID:PGID` (default 1000) and drops with `gosu`. Inside the container `HOST=0.0.0.0`, `PORT=8787`, `WIRE_DATA_DIR=/data`. Health check hits `/api/health`. Image is published to `ghcr.io/wildfirebill-arrrs/usenet-wire` (`latest`, `sha-*`, semver tags).
