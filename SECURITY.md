# Security Policy

## Supported versions

Usenet Wire is developed on `main`. Only the latest commit on `main` is
supported with fixes; there are no maintained release branches yet.

## Reporting a vulnerability

Please report security issues **privately**. Do not open a public issue.

- Use GitHub's private reporting: **Security** tab of the repository →
  **Report a vulnerability**
  (<https://github.com/wildfirebill-arrrs/usenet-wire/security/advisories/new>).
- If that is not available to you, contact the maintainer,
  [@wildfirebill](https://github.com/wildfirebill), privately on GitHub.

Include:

- What the issue is and where (file, endpoint, or UI page)
- Steps to reproduce, or a proof of concept
- The commit or version you tested
- The impact you believe it has

You can expect an acknowledgement as soon as possible, and a fix or an
explanation on the public issue once the report is triaged. Credit in the
advisory is offered unless you prefer to stay anonymous.

## What is in scope

Usenet Wire stores indexer and download client credentials on disk and talks
to user-configured servers, so the interesting areas are:

- Secret handling: `server/secret-box.ts`, redaction in `server/errors.ts`,
  and anything that could send a key, password, or NZB link back to the browser
- Server-side request handling: `server/net.ts`, `server/newznab.ts`,
  `server/prowlarr.ts`, `server/downloaders.ts`, `server/nzb.ts`
- Path handling around the data folder (`data/`, `WIRE_DATA_DIR`)
- The web UI (`web/`) for injection issues (XSS, unsafe HTML)

Out of scope: issues that require the attacker to already have local access to
the machine and the `data/` folder (including `data/secret.key`), and
vulnerabilities in the third-party indexers or download clients you connect.

## Please redact

Never attach `data/secret.key`, `data/config.json`, `data/state.json`, API
keys, passwords, or NZB download URLs to a report. Mask keys and use the
placeholder servers from `tests/` when you need an example.
