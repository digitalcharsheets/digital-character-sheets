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
- **New game or edition** — open a [New game issue](https://github.com/digitalcharsheets/digital-character-sheets/issues/new?template=new_game.yml)
  and follow [Adding a new game](#adding-a-new-game).
- **Deployment or configuration question** — [docs/deployment.md](docs/deployment.md).
- **Plugin authoring** — [docs/plugin-sdk.md](docs/plugin-sdk.md).

Issues and pull requests may be written in English or Russian.

## Adding a new game

Game sheets are plugins that live in `src/games/<id>/` and are compiled with
the app: there is no runtime plugin loading, ZIP upload or marketplace (D1, D5).
A new game reaches operators with the next app release, and the contribution
path is a pull request to this repository.

1. **Agree on scope first.** Open a New game issue (template above) with the
   game/edition, the sections you plan to cover and whether you can contribute
   the implementation. For a new game a small, honest sheet beats a half-copied
   edition.
2. **Fork and branch; install.** Follow [Setup](#setup). Start from the
   scaffold, not from a neighbouring edition:
   `npm run plugins:scaffold -- <id> --game <family> --order <n> --title "My Game"`.
   The scaffold copies the minimal 2.0 fixture (`tests/fixtures/example-plugin`),
   not the sandbox.
3. **Use the reference, copy only what you need.** Read
   [`src/games/sandbox/README.md`](src/games/sandbox/README.md) and its
   [`PATTERNS.md`](src/games/sandbox/PATTERNS.md). Each pattern is isolated by
   file and flag; copy `kit/` and the sections (and matching tests) you need,
   and drop the rest. Sandbox is the finished reference; the scaffold is the
   smallest starting point.
4. **Keep the edit contract.** `editMode` comes from the context, sections
   autosave through `useSectionDraft` and `useSheetSaveRegistry`, `SectionCard`
   has no per-block Edit/Save buttons, Add works in view and empty Add rows are
   dropped. The host draws the single toggle, the leave dialog and the autosave
   indicator. Do not bring back `EditSaveBar`, `showEditButtons` or a
   per-section save button.
5. **Follow the UI kit and the content policy.** Use the core primitives and
   the component scale in [docs/ui-contract.md](docs/ui-contract.md) /
   `/ui/theme-palette.png` (40 px fields, button/icon variants, no raw height
   classes); put only layout, font and game tokens in your own CSS module.
   Names, ids, numbers and short mechanical statements are fine; rulebook prose,
   copied tables, flavour text and publisher artwork are not — see
   [CONTENT-POLICY.md](CONTENT-POLICY.md). Contributions are MIT, no CLA.
6. **Fast loop, then the full gate.** While iterating run
   `npm run plugins:check`, `npm run test:plugin -- <id>` and the affected
   visual spec. Before opening a PR run `npm run verify` (about 7–9 minutes with
   build and smoke; CI runs the same gate in about 7 minutes) and the affected
   visual tests (`npm run test:visual:fast`, or
   `npm run test:visual:plugin -- <id>`; a full visual run is about 7 minutes).
   Update PNG baselines only deliberately, in a separate commit.
7. **Open a pull request** using the template, fill in the checks and attach
   before/after screenshots for UI. Add an `[Unreleased]` entry to the plugin's
   CHANGELOG. The maintainer reviews and runs CI; on merge the maintainer bumps
   the plugin version, finalizes its dated CHANGELOG entry and the root
   CHANGELOG/release notes, pushes the branches and creates the signed tag and
   GitHub Release. Contributors do not bump versions, tag or release, and do
   not edit the core: a needed host capability is a separate contract issue/PR
   first.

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

It covers the lockfile, line endings, Prettier, clang-format, NSIS/PowerShell formatters, ShellCheck, ESLint and plugin boundaries,
TypeScript, dead code, unit tests, the production build and smoke tests. For
docs-only changes, `npm run verify -- --skip-build --skip-smoke` is enough;
still run `npm run format:check`.

For UI changes, run `npm run test:visual:fast` (or the affected spec) and attach
before/after screenshots. New visual baselines are produced with
`npm run test:visual:update` and are reviewed like code.

## Code rules

- Follow the existing style; Prettier and ESLint are the source of truth for TS/JS/Markdown plus shell/nginx/systemd configs, clang-format for `scripts/wintray`, `@nsis/dent` for NSIS, and `pwsh-formatter` for PowerShell.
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

The maintainer reviews pull requests on a best-effort basis. CI must be green
before a merge. If a change is out of scope, it may be closed with an
explanation and moved to the backlog. Code ownership, the pull-request
checklist and the release checklist are in
[docs/maintainers.md](docs/maintainers.md) and
[`.github/CODEOWNERS`](.github/CODEOWNERS).

Thank you for helping.

## Legal texts and versions

The privacy policy and the terms describe only what the code processes. Their
structure is in [`src/lib/legal/data-map.ts`](src/lib/legal/data-map.ts) and is
checked by `tests/unit/legal-data-map.test.ts`. A content edit must change
`PRIVACY_VERSION` (`PRIVACY_VERSION` in `src/lib/legal/privacy.ts`) or
`TERMS_VERSION` and update the version hash in the data map in the same change;
a version bump without a content edit fails the test.
