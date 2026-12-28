---
title: "Maintainers and releases"
description: "Who owns which area, the pull-request checklist and the maintainer's release checklist"
---

# Maintainers and releases

This page is for the maintainer and for contributors who want to know who
reviews what. Code ownership is declared in
[`.github/CODEOWNERS`](../.github/CODEOWNERS); the release rules themselves
(version axes, channels and changelog format) are in
[development.md](development.md#versions-and-changelog).

The project currently has **one active maintainer**: Ruslan Komlev
(`@thfree`), who reviews pull requests, makes release commits, tags and
publishes. The bus-factor risk is accepted for now; a second maintainer is an
organisational step, not a code change. `@OtherSelf` is the project author and
co-copyright holder — legal, licensing and content-boundary changes concern
both authors — but review ownership stays with the active maintainer until a
second maintainer is added to CODEOWNERS and this page.

## Ownership

CODEOWNERS is the source of truth for review requests; this table explains the
areas behind it.

| Area                              | Paths                                                                                                          | Owner                                  | Notes                                                      |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------- |
| Everything else                   | `*`                                                                                                            | `@thfree`                              | Default owner for any path not listed below                |
| Release pipeline, keys, deploy    | `.github/`, `keys/`, `scripts/release/`, `scripts/release.mjs`, `scripts/deploy/`, `deploy/`                   | `@thfree`                              | Tags, signing, release archives, nginx units               |
| Legal, licensing, content         | `LICENSE`, `NOTICE`, `CONTENT-POLICY.md`, `SECURITY.md`, `src/lib/legal/`, `docs/legal/`, `docs/operator-kit/` | `@thfree` (with `@OtherSelf` informed) | Authorship and content boundaries; see [NOTICE](../NOTICE) |
| Documentation, changelog, process | `README.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `docs/`, `scripts/changelog.mjs`                               | `@thfree`                              | Documentation gates run in `npm run verify`                |
| Game plugins                      | `src/games/`                                                                                                   | `@thfree`                              | A plugin's own README and CHANGELOG travel with it         |
| Core, API, storage, UI, tests     | `src/`, `tests/`                                                                                               | `@thfree`                              | The remaining systems                                      |

If you open a pull request that touches several areas, the maintainer is the
single reviewer for all of them; CODEOWNERS only makes the responsibility
visible. A contributor who wants to become a maintainer should first send a
few reviewed pull requests and then agree the scope with the maintainer.

## Pull-request checklist

For the reviewer; contributors can use the same list before opening a PR.

- [ ] The change has one topic and an issue or agreed scope; unrelated
      cleanup is a separate pull request.
- [ ] No new runtime dependency without a decision; a dev-dependency update
      keeps `npm audit` at 0.
- [ ] Core stays game-agnostic; a plugin only imports the allowed host
      entries; user-facing strings are in both dictionaries.
- [ ] No schema, export-format, public-API or Plugin SDK change without the
      matching version-axis bump, docs and ADR/changelog entry.
- [ ] No rulebook prose, copied tables, publisher artwork or new page/table
      citations in comments, tests or docs; names and tags match the content
      policy ([CONTENT-POLICY.md](../CONTENT-POLICY.md), [NOTICE](../NOTICE)).
- [ ] No secrets, real user data, `data/`, `.env` or local `dcs.config.json`
      in the diff.
- [ ] CI is green: `npm run verify` (and visual tests for UI changes, the
      `@perf` PR subset for bundle or sheet-input changes, plugin checks for
      `src/games/` changes).
- [ ] A core/API/SDK change has its changelog material ready for the next
      release; a plugin change has its own plugin changelog entry.
- [ ] Visual baselines are updated only deliberately, in a separate commit
      with an explanation.

Merge only fast-forward: `main`, `dev` and `thfree-dev` move together, and
`stable` moves only to a checked stable release. No merge commits or
force-pushes.

## Release checklist

The full technical procedure lives in the release playbook outside this
repository; the short version for the maintainer is below. Everything here
assumes the branch rules above and the version rules in
[development.md](development.md#versions-and-changelog).

### Prepare the release commit

1. Decide the channel with the owner: `vX.Y.Z-rc.N` (pre-release, unsigned
   tag, no build assets, never deployed to production) or `vX.Y.Z` (stable,
   signed tag, full assets, production). PATCH is the default; MINOR and MAJOR
   only on the owner's instruction.
2. Make sure `main`, `dev` and `thfree-dev` point at the same verified commit.
3. Draft the root changelog section from the commits since the previous tag:

   ```bash
   node scripts/changelog.mjs --from HEAD \
     --version X.Y.Z-rc.N --date YYYY-MM-DD < previous-tag > --to
   ```

   Edit the draft: English prose, player/operator-facing, links and context
   that a commit subject does not carry; game-specific details stay in the
   plugin changelog. Insert it into `CHANGELOG.md` above `## [Unreleased]`.

4. Bump the app version with `npm version X.Y.Z-rc.N --no-git-tag-version`
   (updates `package.json` and `package-lock.json`). If a plugin changed, bump
   its `plugin.json#version` and add its dated plugin changelog section in the
   same release batch.
5. Run `node scripts/changelog.mjs --check`, then `npm run verify` and record
   the real numbers. For UI changes run the visual suite (or the affected
   specs); for content changes run the legal scan when markers are available;
   for bundle/sheet-input changes run `@perf` (and `test:load` when the release
   changes the server hot path).
6. Commit only the release files: `package.json`, `package-lock.json`,
   `CHANGELOG.md`, plus `plugin.json`/plugin changelogs when a plugin is part
   of the release. Subject `chore(release): выпустить X.Y.Z-rc.N`.
7. Run `npm run verify` on the release commit — the recorded exit code is the
   evidence, not a promise.

### Publish a pre-release (`vX.Y.Z-rc.N`)

1. Push `main`, `dev` and `thfree-dev` fast-forward.
2. Create an annotated unsigned tag `vX.Y.Z-rc.N` and push it. The release
   workflow checks that the tag matches `package.json` and that `CHANGELOG.md`
   has the section; it publishes a GitHub **pre-release** with the changelog
   section as notes, no assets and not Latest.
3. Check the Release workflow run and the pre-release page. Do **not** deploy a
   pre-release to production, and do not move `stable`.
4. Publish pre-release notes as notes only; the assets are built only for the
   stable tag.

### Publish a stable release (`vX.Y.Z`)

1. After the release candidate passed the manual checks, prepare the stable
   release commit: drop the `-rc.N` suffix in `package.json`/lockfile and rename
   the changelog section to a dated `X.Y.Z`; the code is unchanged.
2. Push the branches; the **owner** signs the `vX.Y.Z` tag with the
   `release@digitalcharsheets` SSH key (see [keys/README.md](../keys/README.md))
   and pushes it.
3. The release workflow builds the archives, portable kits and (0.57.0+) the
   Windows installer `dcs-<version>-win-x64-setup.exe` (NSIS, per-user;
   `DCS_SIGN_CMD` optionally signs it, otherwise SmartScreen asks once), signs
   `SHA256SUMS`, publishes the GitHub Release and marks it Latest. Verify the
   run, all eight assets (seven base assets plus the installer), `sha256sum -c
SHA256SUMS` and the signature as described in
   [deployment.md](deployment.md#release-archive). On Windows, check the
   installer smoke job `smoke-installer` in the portable workflow or run the
   manual checks in [lan.md](lan.md#windows-installer-l2-0570).
4. Fast-forward `stable` to the release commit. Deploy production only from
   `stable`, with a verified backup first, following the
   [go-live checklist](go-live.md) and [deployment.md](deployment.md).
5. After the deploy check `/api/version`, `/api/health`, the startup log, a
   real sign-in and a fresh backup. Keep the rollback path in
   [go-live.md](go-live.md#rollback) at hand; after a data-baseline change an
   older binary cannot read the new data, so restore the backup first.
6. Announce the release; record the numbers and any residual risk in the
   release notes.

## Related

- [Development: versions and changelog](development.md#versions-and-changelog)
- [Testing](testing.md) — the gates and what runs where
- [Go-live checklist](go-live.md) — the operator's last gate before production
- [Deployment](deployment.md) — release archive, signing, reverse proxy, backups
- [Security policy](../SECURITY.md) and [Security](security.md)
- [Content policy](../CONTENT-POLICY.md) and [NOTICE](../NOTICE)
- [Release signing keys](../keys/README.md)
- [CHANGELOG](../CHANGELOG.md) and [`scripts/changelog.mjs`](../scripts/changelog.mjs)
