# Usenet Wire

[![CI](https://github.com/wildfirebill-arrrs/usenet-wire/actions/workflows/ci.yml/badge.svg)](https://github.com/wildfirebill-arrrs/usenet-wire/actions/workflows/ci.yml)
[![Node.js 22.12+](https://img.shields.io/badge/node-%E2%89%A522.12-5FA04E?logo=node.js&logoColor=white)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A local release desk for Usenet. Connect Newznab-compatible indexers, NZBHydra2, and Prowlarr. The wire refreshes on the schedule you choose (every five minutes by default), and you send releases to SABnzbd or NZBGet in one click.

![The Wire](screenshots/frontpage.jpg)

## Requirements

- Node.js 22.12 or newer (tested on Node 24)
- npm 10 or newer
- A modern browser

## Run it

```bash
npm install
npm run build
npm start
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787). The server listens on `127.0.0.1` only and serves the built web UI.

On Windows you can also run `start.bat`: it checks for Node.js, installs dependencies and builds the UI on first run, then starts the server.

For development with hot reload:

```bash
npm run dev
```

This starts the API on `127.0.0.1:8787` and Vite on `127.0.0.1:5173`. Open the Vite URL. Vite sends `/api` requests to the API server.

Environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Port for the API and web UI |
| `HOST` | `127.0.0.1` | Address to bind |
| `WIRE_DATA_DIR` | `./data` | Folder for config, state, and the encryption key |

## Docker

The image is built and published to GitHub Container Registry (`ghcr.io/wildfirebill-arrrs/usenet-wire`) on every push to `main` (`latest`, `sha-*`, and semver tags for `v*` releases):

```bash
docker run -d \
  --name usenet-wire \
  -p 8787:8787 \
  -v /path/to/appdata:/data \
  ghcr.io/wildfirebill-arrrs/usenet-wire:latest
```

Or with Compose:

```yaml
services:
  usenet-wire:
    image: ghcr.io/wildfirebill-arrrs/usenet-wire:latest
    container_name: usenet-wire
    ports:
      - "8787:8787"
    volumes:
      - ./appdata:/data
    environment:
      PUID: 1000
      PGID: 1000
    restart: unless-stopped
```

- Mount `/data` for config, state, and `secret.key`.
- `PUID` / `PGID` (default `1000`) set the user the app runs as. The entrypoint chowns `/data` to match, so it works as root on Unraid too.
- Inside the container the app listens on `0.0.0.0` (`HOST`), so port publishing controls who can reach it. Use `-p 127.0.0.1:8787:8787` to keep it on the host only.
- On Unraid, use the template at [wildfirebill-unraid/unraid-configs → `templates/usenet-wire.xml`](https://github.com/wildfirebill-unraid/unraid-configs/blob/main/templates/usenet-wire.xml).

## What it connects to

| Service | Role | Credentials |
| --- | --- | --- |
| Newznab indexers | Feed and search sources | API key |
| NZBHydra2 | Search proxy over the indexers Hydra manages | API key |
| Prowlarr | Import existing indexers, or add new ones from its catalog | API key |
| SABnzbd | Download client | API key |
| NZBGet | Download client | Control username and password (or no login when auth is off) |

Notes:

- **NZBHydra2 is not a download client.** Its API cannot receive NZB files. In Usenet Wire it is a search and feed source. Sends always go to SABnzbd or NZBGet.
- **NZBGet has no API key.** It uses the control username and password from its settings. The password is stored encrypted, like every other secret.
- Prowlarr indexers are fetched through Prowlarr's Newznab proxy. Prowlarr tests new indexers before it saves them.
- When you send a release, the server downloads the NZB with your indexer key and uploads it to the download client. If the download fails, it falls back to sending the download link.

## The web UI

- **The Wire** — the latest edition, grouped by release. Releases that match across indexers merge into one card, with each source and size available in the Send tray. Category and indexer filters work on the current edition. The search box runs a live query against every enabled indexer.
- **Connections** — add, test, pause, edit, or remove indexers and download clients. The *Prowlarr & Hydra* tab holds the Prowlarr connection, Prowlarr import and catalog add flows, and NZBHydra2 setup.
- **Activity** — send history with client job numbers and errors, plus the refresh log with per-indexer results.
- **Settings** — three groups of controls:
  - **Dark mode** applies at once and is saved in this browser. The light palette is the default.
  - **Auto refresh** turns the schedule on or off and sets the interval (1, 5, 10, 15, 30, or 60 minutes). Changes apply when you save. Turn it off to refresh only when you press "Refresh now".
  - **Release groups** filters the feed and search results by the trailing group name in a release title (for example `NTb` or `FLUX`). Choose **Show all**, **Hide listed**, or **Only listed**, then add group names to the list. Invalid group names and an empty **Only listed** list are rejected. Changes apply when you save, without another refresh.

The top bar and sidebar show the countdown to the next refresh, the current interval, and an off state when auto refresh is paused. The UI polls status every 5 seconds and reloads the feed after each refresh. "Refresh now" starts a refresh by hand. Turning auto refresh off stops the timer and starts no refresh at startup. Changing the interval schedules the next refresh from the last completed refresh.

## Screens

**Connections** — indexers and download clients, each with a health check.

![Connections](screenshots/connections.jpg)

**Indexers** — the inbound tab, including indexers managed by Prowlarr.

![Indexers](screenshots/indexers.jpg)

**Activity** — send history and the refresh log.

![Activity](screenshots/activity.jpg)

**Settings** — dark mode, the refresh schedule, and release group filtering.

![Settings](screenshots/settings.jpg)

## Data and secrets

Usenet Wire stores its data in `./data` (set `WIRE_DATA_DIR` to use another folder):

- `data/config.json` — indexers, download clients, Prowlarr settings, and the Settings page values (auto refresh, interval, release group filter), with secrets encrypted.
- `data/state.json` — feed releases, refresh log, send history, and health. Secret download URLs are encrypted.
- `data/secret.key` — the local encryption key for secrets (AES-256-GCM).

Back up `data/secret.key` together with `config.json` and `state.json`. If you lose the key, saved API keys and passwords cannot be decrypted and must be entered again. Do not share these files. Do not commit the `data/` folder.

API keys, passwords, and NZB links are never sent back to the browser. The UI shows only a masked hint (the last four characters of an API key). Error messages are redacted before they reach the UI or logs.

## Checks

```bash
npm run typecheck
npm test
npm run build
```

The tests use local mock servers and cover Newznab parsing, scheduler behavior, settings and release group filtering, feed grouping, live search, SABnzbd upload, NZBGet JSON-RPC, fallback sends, failure logging, secret redaction, and the Prowlarr flows.

## AI Assistance Disclosure

This project was developed with the assistance of AI coding tools (opencode running open-source models) for tasks such as code generation, review, refactoring, and documentation. All AI-generated code and content is human-reviewed before merging.
