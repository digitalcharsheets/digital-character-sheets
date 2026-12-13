# Contributing to Digital Character Sheets

Thanks for taking the time to contribute. This is a self-hosted Next.js app
with game sheets implemented as plugins; small, focused changes are the easiest
to review.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).
Security issues must **not** be reported in a public issue — see
[SECURITY.md](SECURITY.md).

## Where to start

- **Bug or small fix** — open a pull request directly.
- **Larger change** (new plugin, API/storage change, UI refactor) — open an
  issue first so we can agree on the approach before you spend time on it.
- **Deployment or configuration question** — [docs/deployment.md](docs/deployment.md).
- **Plugin authoring** — [docs/plugin-sdk.md](docs/plugin-sdk.md).

Issues and pull requests may be written in English or Russian.

## Setup

Requirements: Node.js **>= 22.12.0** (`.nvmrc` points to 24) and npm 11.

```bash
npm ci
npm run dev
```

`npm ci` runs the plugin generator through `postinstall`. If generated files
are missing, run `npm run plugins:generate`. To keep experiments out of the
repository, point the app at a temporary data directory:

```bash
DCS_DATA_DIR=/tmp/dcs-dev npm run dev
```

The first start creates the data directory and a bootstrap administrator; see
[docs/admin.md](docs/admin.md).

## Before opening a pull request

Run the same gate as CI:

```bash
npm run verify
```

It covers the lockfile, line endings, Prettier, ESLint and plugin boundaries,
TypeScript, dead code, unit tests, the production build and smoke tests. For
docs-only changes, `npm run verify -- --skip-build --skip-smoke` is enough;
still run `npm run format:check`.

For UI changes, run `npm run test:visual:fast` (or the affected spec) and attach
before/after screenshots. New visual baselines are produced with
`npm run test:visual:update` and are reviewed like code.

## Code rules

- Follow the existing style; Prettier and ESLint are the source of truth.
- Do not add runtime dependencies without discussing them first.
- Core stays game-agnostic: game-specific logic lives in `src/games/<id>/`.
- User-facing strings go through both dictionaries; see [docs/i18n.md](docs/i18n.md).
- Never edit `data/` or commit secrets, `.env` files or `dcs.config.json`.
- Keep API changes backwards-compatible, or document the migration in
  [docs/api.md](docs/api.md) and the changelog.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/):
  `type(scope): subject`. The project usually writes subjects in Russian;
  English is fine for external contributions.
- In the body, explain **what** changed, **why**, and **what was checked**.
- One topic per pull request; avoid unrelated formatting changes.
- Update `CHANGELOG.md` for core/API/SDK changes, or the plugin's
  `CHANGELOG.md` for game changes. Version bumps and release commits are made
  by the maintainer; see
  [docs/development.md](docs/development.md#versions-and-changelog).
- Link the issue the pull request closes, if any.

## Content and legal

Do not paste text from rulebooks, scans or artwork. Game names and short
mechanical statements are fine; the boundaries are in
[CONTENT-POLICY.md](CONTENT-POLICY.md) and [NOTICE](NOTICE). Contributions are
accepted under the MIT license (see [LICENSE](LICENSE)); no CLA is required.

## Review

The maintainer reviews pull requests on a best-effort basis. Once the CI
workflow is enabled, it must be green before a merge. If a change is out of
scope, it may be closed with an explanation and moved to the backlog.

Thank you for helping.


## Legal texts and versions

The privacy policy and the terms describe only what the code processes. Their
structure is in [`src/lib/legal/data-map.ts`](src/lib/legal/data-map.ts) and is
checked by `tests/unit/legal-data-map.test.ts`. A content edit must change
`PRIVACY_VERSION` (`PRIVACY_VERSION` in `src/lib/legal/privacy.ts`) or
`TERMS_VERSION` and update the version hash in the data map in the same change;
a version bump without a content edit fails the test.
