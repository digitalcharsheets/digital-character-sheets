---
title: "ADR 0013: data baseline, export 5.0 and offline data:upgrade"
description: "ADR: the data baseline versions, export 5.0, the offline data:upgrade and preflight, and the removal of legacy tooling"
---

# ADR 0013: data baseline, export 5.0 and offline data:upgrade

- **Status:** accepted
- **Date:** 2026-12-14
- **Deciders:** project owner, implementation
- **Supersedes:** ADR 0002 (legacy migration tooling) and ADR 0004 (legacy aliases), both removed; extends [ADR 0009](0009-scene-system.md), [ADR 0010](0010-wave-3-boundaries.md) and [ADR 0011](0011-storage.md)

## Context

The data layer carried its own compatibility stack on top of the current
schemas:

- 21 sheet migration steps (five shared, plus DH and D&D steps) and read-time
  normalization for older versions, run on startup and on lazy read/save;
- aliases in `plugin.json` and a `gameSystem`/`edition` resolver that guessed a
  plugin for a sheet without `systemId`, with `gameSystem` kept in every sheet
  as a legacy mirror;
- `legacy-import` converters and `LegacyImportContext` in the plugin contract
  for a Firestore import that was no longer reachable from the runtime;
- `migratedFrom*`, `originalFirebaseId` and a separate `email` login alias in
  the profile, a scene v1 reader with a frozen geometry converter, `party.json`
  v1 with a legacy `initiative` block, old random-common invite codes and
  43-character display links accepted by hash;
- export format 4.1 with hand-written import branches for 2.0, 2.1, 3.0 and
  4.0, and an old application name accepted for pre-rename backups;
- an offline Python migration tool set in `scripts/legacy-migration/` and a
  `legal:backfill` script with its own test, both outside the normal gates and
  describing schemas that no longer existed;
- old versions could be normalized silently on startup, so the effective data
  format depended on which binary had last touched a file.

There are no external installations with old plugin versions, and the only
pre-baseline data to convert is a data directory written by 0.48. The
compatibility code was therefore a large, largely untested surface that kept
old fields, personal data and guessing rules alive.

## Decision

1. **Raise the minimum versions to a new baseline.** The runtime reads and
   writes only these versions; a file below the minimum is rejected or
   quarantined and the offline upgrade must run first.

   | Object | Version |
   | --- | --- |
   | `user.json` | 9 |
   | D&D 5e sheet | 4 |
   | Dark Heresy 1e sheet | 11 |
   | Dark Heresy 2e sheet | 9 |
   | sandbox sheet | 5 |
   | scene | 3 |
   | `party.json` | 2 |
   | export | 5.0 |
   | manifest | `manifestVersion: 3`, `pluginApi: ^2.0.0` |

   Party documents, named invites and `shares.json` stay at version 1; the
   scene v1 reader is not part of the runtime.

2. **Empty migration chains are the baseline.** A manifest declares
   `migrations: []` for a baseline version; a non-empty chain starts at
   `schemaVersion` minus its step count, steps are consecutive and the chain
   ends at `schemaVersion`. The validator and the generator enforce this rule
   instead of requiring a chain from 1. Future sheet migrations are written
   against the new baseline. Profile, scene and party minimums live in code.
3. **Remove old compatibility from the runtime.** The following are deleted:
   sheet migration chains and steps, startup and lazy migration of old sheet
   versions, old profile normalizations, aliases and the
   `gameSystem`/`edition` resolver, `legacy-import` and its SDK methods and
   context type, legacy fields in types/schemas/defaults/demo/UI/export
   (`gameSystem`, DH1 `advancedPath`/`alternatePath` after moving into
   `rankChoices`, `migratedFrom*`, `originalFirebaseId`, the old `email`),
   scene v1 in the runtime, `party.initiative`, legacy invite and display
   checks, and import of exports 2.0–4.1 and of the old application name.
   `normalizeAllCharacters` keeps a startup pass only for current versions
   (validation, repair, derived values) and never rewrites an older version
   silently. The offline upgrade deletes the profile legacy fields
   (`migratedFromUid`, `migratedFromAt`, `migratedFromEmail`, `email`,
   `originalFirebaseId`) and moves DH1 path choices into `rankChoices`.
4. **Keep only what is a deliberate compatibility promise.** Password
   verification keeps the one-time SHA-256 check with transparent rehashing on
   sign-in, and plaintext recovery phrases are still accepted and hashed.
   Optional current fields keep their defaults (`scenesRev`, `settings`,
   `permissions`, optional profile fields); `contactEmailSource: 'login-migration'`
   is no longer produced but stays in the type union because a profile 8 could
   carry it. Normal share links, named invites and the `shares.json` format
   stay as they are; `shares.json` is read only with `version: 1`.
5. **Old links are not accepted.** The common invite code is accepted only
   when re-deriving it from the party id and creation time matches the stored
   hash; an old random code stops joining. The display link is accepted only in
   the 16-character derived format; old 43-character links stop resolving. The
   upgrade removes non-derived invite and display records from `party.json`, so
   the owner reissues them; named invites and share links are untouched.
6. **Old data is converted offline by `data:upgrade`.** A standalone Node ESM
   script (`npm run data:upgrade -- [--dry-run|--apply]`, `--data-dir` or
   `DCS_DATA_DIR`) converts a 0.48 data directory: dry-run is the default and
   prints the plan, `--apply` writes after taking a full backup of the data
   directory and refuses while `.instance.lock` is live. It walks profiles,
   sheets in active/archive/trash and `.trash` shadows, tables (record,
   documents, scenes, invites) and `shares.json`; it skips `.bak`, history,
   quarantine, mail, tokens, sessions and secrets. Input is limited to the 0.48
   versions; a sheet without `systemId` or a file below or above the supported
   version stops the run instead of being guessed or overwritten. The only
   exception is the frozen scene v1 converter that lives in the script. A
   changed profile updates `updatedAt`; a changed sheet keeps a `.bak`, bumps
   `rev` and appends a history `migration` marker; a changed scene or party
   keeps a `.bak`, bumps `rev` and `updatedAt`. Invite and display records are
   classified by re-deriving them (key from `DCS_INVITE_KEY`/`--invite-key` or
   read-only from `<data-dir>/.session-secret`); without a key `--apply`
   refuses and dry-run reports the classification problem. The run is
   idempotent; exit codes are 0 (success or nothing to do), 2 (dry-run found
   changes) and 1 (error or refusal).
7. **Startup preflight stops on old data.** After taking the instance lock and
   before maintenance or reads, the server checks the minimum versions of
   profiles, sheets, scenes and parties. Any old, newer or unknown file stops
   the start and prints the affected files and the command
   `npm run data:upgrade -- --dry-run`. `.bak`, history, quarantine, mail,
   index, settings, secrets and state directories are not checked. There is no
   root marker file; `data:upgrade --dry-run` itself is the read-only check.
8. **Export format 5.0 is the only exchange format.** Exports write 5.0 with
   the current schema versions and without legacy fields, legacy provenance or
   the old application name. Import and the right-of-access backup work only
   with 5.x; 2.0–4.1 files and files with the old application name are rejected
   with a clear "re-export" message and a machine reason. There is no converter
   for old exports: they must be re-exported before the baseline is applied.
   The export parity manifest and the Excel workbook follow 5.0 and forbid the
   removed fields. Right-of-access and pre-consent exports write 5.0.
9. **Old offline tooling and its ADRs are removed.** `scripts/legacy-migration/`
   (scripts, fixtures, README), `scripts/legal/backfill-divinations.mjs` with
   `scripts/legal/lib/divination-texts.mjs` and the `legal:backfill` npm
   script, the related tests and fixtures, and ADR 0002/0004 are deleted. The
   `divinationText`/`divinationEffectText` fields themselves are current and
   stay. The history is recorded here and in the `D50+` entries of
   [decisions.md](../decisions.md).
10. **Version policy for the baseline.** The high minimums are the new starting
    point; future changes bump from there, never by resetting to 1. Profile,
    scene and party minimums are constants in their systems; the sheet baseline
    is the plugin's `schemaVersion` with `migrations: []`; the manifest format
    is 3. A data version is not tied to the application version.

## Consequences

- A 0.49 binary cannot read a 0.48 data directory directly. The operator
  stops the old server, backs up the data directory, runs
  `npm run data:upgrade -- --dry-run`, then `--apply`, and starts the new
  build; the preflight refuses the start until that is done.
- Rollback after the upgrade is a binary rollback plus restoring the data
  backup, not an in-place downgrade; the old binary does not understand the
  new versions.
- No file is migrated silently on read or at startup: what is on disk is what
  the current version wrote, and an unexpected old file fails loudly.
- The runtime, tests and docs lose the migration tables, alias resolver,
  legacy converters and old-field plumbing; the remaining compatibility is the
  explicit short list in decision 4.
- Old exports cannot be imported by the new version. Their owners must
  re-export from 0.48 before the baseline; the error message says so.
- Old common invite codes and 43-character display links stop working; the
  upgrade clears their records and the owner reissues a link or an invite.
  Named invites and normal share links are unaffected.
- The offline script is the only place that knows pre-baseline shapes, so the
  runtime and the upgrade can be tested separately; the script is idempotent
  and dry-runs by default.
- `data:upgrade` and the preflight live outside the application bundle; an
  archive installation needs the script beside the data directory, and that is
  an operator step.

## Alternatives considered

- **Reset the version numbers to 1.** Rejected: a new v1 next to old v1 files
  is indistinguishable without a marker; high minimums make old and new files
  distinct at a glance.
- **Keep read-time migration and aliases, only remove them gradually.**
  Rejected: it hides drift, keeps legacy fields and personal data in every
  read path and makes the test matrix grow with every release.
- **Keep the old converters in the plugin runtime.** Rejected: the export/import
  path would keep legacy field branches and a second data model; one offline
  script is easier to audit and to delete after the transition.
- **Accept old exports with a warning.** Rejected: a 2.0–4.1 file carries the
  removed fields and old sheet versions; importing it would reintroduce the
  migration chain through the back door.
- **Auto-upgrade on startup.** Rejected: it would mutate a live data directory
  under the server, without a backup step and without an operator decision.
- **A root marker file for the baseline.** Rejected: it can drift from the
  actual files and does not tell which file is old; checking the files
  themselves in the preflight is exact.
- **Keep the legacy migration tooling and `legal:backfill`.** Rejected: both
  described schemas that no longer exist and were outside the gates; the
  backfill's own test was the only thing keeping the script alive, and the
  migration scripts were superseded by `data:upgrade`.
- **Reuse old ADR 0002/0004 and rewrite them.** Rejected: an ADR is a record;
  removing the tooling and aliases they described is a new decision, recorded
  here.
