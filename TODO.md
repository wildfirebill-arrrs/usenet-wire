# TODO

High-level backlog for Usenet Wire. Completed feature detail is in `docs/task.md`.

## Open

- [ ] Commit the new project docs (`AGENTS.md`, `TODO.md`, `docs/`) when the user asks for a commit.
- [ ] Decide whether to add a lint/format script (eslint or biome). The project has typecheck, tests, and build only today.
- [ ] Build the Docker image locally and run the smoke test on a machine with Docker. The workflow defines this check, but it was not run here.
- [ ] Check a live refresh against real indexers and a real SABnzbd/NZBGet send after any connection or transport change. Tests use local stubs.

## Done

- [x] Local release desk with Newznab, NZBHydra2, and Prowlarr support.
- [x] Scheduled feed refresh with configurable auto refresh and interval.
- [x] Release grouping, live search, category and indexer filters, send tray.
- [x] SABnzbd and NZBGet sends with upload and link fallback.
- [x] Activity and refresh log, indexer and downloader health checks.
- [x] Settings page: dark mode, auto refresh controls, release group filtering.
- [x] Encrypted secrets at rest and secret redaction.
- [x] Docker image, Unraid entrypoint, CI, GHCR workflow, `start.bat`.
- [x] README with screenshots and AI Assistance Disclosure.
- [x] Required project docs added under the global coding rules.
