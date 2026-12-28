---
title: "Data storage"
description: "On-disk data layout, current schema versions, the scene v12 / party v5 / export 5.11 baseline, backups and write safety"
---

# Data storage

Everything the app owns lives in a single data directory on the host you
control. There is no database: profiles, character sheets and the login index are
JSON files, written through atomic helpers in `src/lib/`; reads of unchanged
files are served from a process-local cache (see
[architecture.md](architecture.md#process-local-read-cache)).

## Overview

- Default data directory: `./data` (relative to the project root).
- Override: `DCS_DATA_DIR=/absolute/or/relative/path`.
- The directory must be writable by the server process.
- The data directory is **not** committed; `data/*` is gitignored.
- The versions below are the **current data baseline** (scene v12 / party v5 /
  export 5.11): the runtime reads and writes only these versions, and data
  directories written before it (0.48 through scene v11) are converted offline
  before the new build starts (see [Data baseline](#data-baseline) and
  [Data baseline and the offline upgrade](#data-baseline-and-the-offline-upgrade)).

## Layout

```
<data-dir>/
  users/
    <uid>/
      user.json                 profile (schema v9, source of truth)
      user.json.bak             previous profile version (one copy)
      characters/
        <character-id>.json     one file per character sheet (per-module schema)
        <character-id>.json.bak previous sheet version (one copy)
      archive/
        <character-id>.json     manually archived sheet (not in the active list)
      trash/
        <character-id>.json     deleted sheet kept for the retention period
        <character-id>.meta.json  deletedAt/expiresAt for the trash entry
      history/
        <character-id>.jsonl    append-only change log (one revision per line)
  parties/
    <party-id>/
      party.json                party (schema v5): chapters, locations with canvas cols/rows and visibleToPlayers, members, grants, invite, settings
      party.json.bak            previous version (one copy)
      notes.json                GM-only documents, `rev` per document; body stored as written (Markdown)
      shared.json               notes/handouts with `visibility`; body is Markdown; player list strips visibility
      journal.json              sessions; `gmNotes` is GM-only
      scenes/
        <scene-id>.json         vector scene (schema v11): grid, texture, primitives (arc/path/width/groupId/matrix), tokens (optional groupId), parent, portals
        <scene-id>.json.bak     previous scene version (one copy)
  settings/
    game-catalog.json           runtime visibility/statuses + site title
  index/
    logins.json                 derived: normalized login → uid
    emails.json                 derived: verified contactEmail → uid
    reservations.json           derived: logins/emails of trashed accounts
  tokens.json                   single-use recovery tokens (hashed)
  email-tokens.json             single-use verify/reset tokens (hashed)
  sessions.json                 live session records (uid per `jti`)
  security/
    email-otp.json              active sign-in codes by uid (HMAC hash only)
    two-factor-challenges.json  live sign-in challenges by `jti` (5 minutes)
  shares.json                   read-only share links (schema v1, hashed tokens)
  shares.json.bak               previous share registry (one copy, hashes only)
  mail/
    outbox/<id>.json            queued letter (address + rendered body)
    sending/<id>.json           claimed by the worker
    sent/<YYYY-MM>/<id>.json    delivery metadata only
    failed/<id>.json            undeliverable letters (7 days)
    keys/<sha256>               idempotency keys (30 days)
    preview/<id>.eml            dev `file` transport output
    events.jsonl                audit without address or body
    state.json                  last tick, counters, last error
  consents.jsonl                append-only proof of policy/terms acceptance (optional; see below)
  site-settings.json            runtime switches edited in /admin
  .session-secret               HMAC key for session cookies (0600)
  .totp-key                     TOTP encryption/backup key, if env is unset (0600)
  .lock/                        short-lived directory mutex
  .state/
    rate-limit.json             debounced auth rate-limit snapshot
  .trash/
    users/
      <uid>-<timestamp>/        shadow copy of a deleted account (14 days)
        meta.json               deletedAt/expiresAt/uid
    parties/
      <party-id>-<timestamp>/   deleted party (14 days)
        meta.json               deletedAt/expiresAt/partyId/name/ownerUid/reason
  .quarantine/
    <uid>/<id>-<timestamp>.json copy of a sheet that could not be parsed
    parties/<id>-<timestamp>.json  copy of a broken party.json, document or scene file
    report.jsonl                one line per quarantined file
  .initial-admin.txt            generated bootstrap admin (0600, optional)
```

## `consents.jsonl` — proof of acceptance

Append-only JSONL: one line per **event**, never an in-place update. Rewriting the
file would destroy the very thing it exists for — evidence of _when_ and _what_
the account accepted.

```
{"uid":"…","version":"2026-11-26","termsVersion":"2026-11-26","source":"login","at":"2026-11-26T21:41:58.176Z"}
```

| Field          | Meaning                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| `uid`          | account id; the only link to the person, and the profile may be gone                                      |
| `at`           | ISO timestamp of the acceptance                                                                           |
| `version`      | accepted revision of the privacy policy (`PRIVACY_VERSION`)                                               |
| `termsVersion` | accepted revision of the terms of use (`TERMS_VERSION`); absent for rows written before the terms existed |
| `source`       | `register`, `login` or `erasure`                                                                          |

Rules the code keeps:

- a row is written only when the accepted documents differ from the current
  ones; a normal login of an up-to-date account writes nothing, so the file does
  not grow per visit;
- revisions are compared, not dates: when either document changes, the next
  sign-in asks for acceptance once and appends a row with both versions;
- `source: "erasure"` is a tombstone written when the account is deleted. It
  carries no new data (same `uid`, `version`, `termsVersion`) and marks that the
  profile is gone;
- rows are ignored by the gate when they are tombstones, and the latest
  non-tombstone row is what the gate compares;
- after three years a deleted account's rows are removed by the daily sweep
  (`pruneErasedConsents`), so the file carries history, not memory leaks.

The file is small (about 120 bytes per acceptance) and safe to include in a
data-directory backup: it contains no passwords, no e-mail and no content.

**Private instance.** With the private preset
([`dcs.config.private.example.json`](../dcs.config.private.example.json),
`legal.privacy.enabled=false`, `legal.terms.enabled=false`) the consent gate
and the checkbox are off: registration and sign-in write no rows, and a fresh
data directory never creates `consents.jsonl` (a deleted account that never
accepted anything writes no tombstone either). The file appears on the first
acceptance event only. Hiding the documents does not remove the operator's
obligations for the personal data in the directory; see [lan.md](lan.md) and
[deployment.md](deployment.md#instance-config).

`<uid>` is a random UUID and never changes. The login is an attribute, so
renaming an account only rewrites `user.json` and the index entry — the
directory and sheets stay where they are.

## `user.json` (schema v9)

```json
{
  "schemaVersion": 9,
  "uid": "9d1f0d4e-2c0f-4b5e-9f8a-4a1b2c3d4e5f",
  "username": "hero@example.com",
  "displayName": "Hero",
  "passwordHash": "scrypt$32768$8$1$<salt>$<hash>",
  "role": "user",
  "isBlocked": false,
  "lastLoginAt": "2026-01-01T00:00:00.000Z",
  "recoveryPhrase": "scrypt$32768$8$1$<salt>$<hash>",
  "contactEmail": "hero@example.com",
  "contactEmailVerifiedAt": "2026-12-01T12:00:00.000Z",
  "contactEmailStatus": "ok",
  "contactEmailSource": "login-registration",
  "emailOtpEnabled": false,
  "emailOtpEnabledAt": "2026-12-01T12:00:00.000Z",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

| Field                                                    | Meaning                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uid`                                                    | Immutable UUID; also the directory name.                                                                                                                                                                                                                                                          |
| `username`                                               | Normalized login (lowercase, trimmed). The login index key.                                                                                                                                                                                                                                       |
| `displayName`                                            | Human-readable name shown in the UI.                                                                                                                                                                                                                                                              |
| `passwordHash`                                           | Salted `scrypt` hash (`scrypt$N$r$p$<salt>$<hash>`, see [`src/lib/security/scrypt.ts`](../src/lib/security/scrypt.ts)). Unsalted SHA-256 values written by older versions are verified once and transparently replaced on the next successful login.                                              |
| `role`                                                   | `user`, `tester` or `admin`. Missing/invalid values are treated as `user` (fail-closed). `tester` sees `test` editions but has no access to `/admin` or admin API.                                                                                                                                |
| `isBlocked`                                              | When true, login is refused and existing sessions stop working.                                                                                                                                                                                                                                   |
| `blockedAt`                                              | Timestamp set while blocked; removed on unblock.                                                                                                                                                                                                                                                  |
| `lastLoginAt`                                            | Updated on successful login; absent before the first login.                                                                                                                                                                                                                                       |
| `mustChangePassword`                                     | Present only for the bootstrap admin; removed after a password change.                                                                                                                                                                                                                            |
| `recoveryPhrase`                                         | Salted `scrypt` hash of the normalized phrase (`src/lib/security/phrase.ts`). The phrase itself is never stored; older plaintext values are re-hashed on the first successful verification and by the startup pass.                                                                               |
| `totp`                                                   | Optional second factor: `{ secret, enabledAt?, lastStep? }`. `secret` is AES-256-GCM ciphertext (`v1.<iv>.<tag>.<cipher>`) keyed by `DCS_TOTP_KEY` with the uid as AAD; `enabledAt` is absent while enrollment is pending; `lastStep` blocks code replay.                                         |
| `totpBackupCodes`                                        | Keyed hashes of up to ten one-time backup codes; the codes themselves are shown once and never stored.                                                                                                                                                                                            |
| `language`                                               | Optional chosen UI language (`en` or `ru`). Missing means "never picked": the first document then follows the `dcs_language` cookie or `Accept-Language`. Login copies it into the cookie; `PUT /api/auth/preferences` rewrites it.                                                               |
| `characterOrder`                                         | Optional dashboard order: sheet ids in display order. Missing or empty means "most recently modified first". Unknown ids are ignored (a sheet may be deleted elsewhere), new sheets go last; `PUT /api/characters/order` rewrites it, capped at 500 ids. Sheet files and exports are not touched. |
| `contactEmail`                                           | Optional normalized mail contact. It may be unverified or absent and never authenticates. Registration copies it from an email-looking login; a removed address is not recreated on the next read.                                                                                                |
| `contactEmailVerifiedAt`                                 | Set only by a successful confirmation (or a trusted import). Without it, password reset and security/service mail are refused.                                                                                                                                                                    |
| `contactEmailStatus`                                     | `ok` or `bounced`. Missing means `ok`; a hard bounce stops mail until an administrator resets the status or the address changes.                                                                                                                                                                  |
| `contactEmailSource`                                     | `login-registration`, `login-migration`, `login-change` or `manual-add`; the UI uses it to explain where the address came from. `login-migration` is no longer produced but stays in the union for profiles that already carry it.                                                                |
| `pendingContactEmail` / `pendingContactEmailRequestedAt` | Candidate address during an email-login change; the current `contactEmail` stays the contact until confirmation.                                                                                                                                                                                  |
| `emailOtpEnabled` / `emailOtpEnabledAt`                  | Second factor by email is on, and when it was switched on. Missing means off. The flag is not cleared automatically when the address changes or bounces: sign-in then refuses the method instead of silently falling back to the password, and the recovery phrase is the way back in.            |
| `createdAt`/`updatedAt`                                  | ISO timestamps; missing values are filled from file mtime.                                                                                                                                                                                                                                        |

`sessions.json` maps each live session `jti` to `{ uid, createdAt, expiresAt }`.
A record exists only while the session is valid: logout, password/phrase change,
administrator password change, recovery and account deletion delete it, so a
stolen cookie stops working immediately. Expired records are pruned on every
write. The file holds no secret — the signature lives in the cookie and is
verified with `.session-secret`.

`tokens.json` holds hashes (never the tokens) of single-use recovery tokens,
keyed by the SHA-256 of the value handed to the client: `{ "version": 1,
"tokens": { "<sha256>": { "uid", "createdAt", "expiresAt" } } }`. An entry is
deleted when exchanged and dropped after 15 minutes, so a copied data directory
cannot be used to reset a password.

`shares.json` is the read-only share registry: `{ "version": 1, "shares":
{ "<sha256>": { "uid", "characterId", "createdAt", "expiresAt",
"includeHistory", "permissions" } } }`. The reader requires `version: 1`: a
missing or other version is treated as an empty registry (fail closed), so a
future format is never read as the current one. The token itself is never
stored, only its SHA-256; one active record exists per `uid + characterId`, and
issuing a new
link replaces the old one. `includeHistory` is `false` unless the owner opted
in. `permissions` is `{ "notes", "sheetNotes", "backstory", "quests" }`; a
missing object on an older record means all four are allowed, so upgrading does
not silently narrow links that were already handed out. `expiresAt: null` means
“until revoked”. Changing permissions uses `PATCH` and keeps the same token.
Expired records are pruned on the next write; deleting a sheet revokes its link,
and deleting an account removes all of its records. The registry is written
with `{ backup: true }`: `shares.json.bak` keeps one copy of the previous
registry (hashes only, never tokens). Reissuing a link changes its token, so a
mistaken overwrite should not force every already issued guest link to be
reissued. The app never reads `.bak`; manually restoring it can revive a hash
that was just revoked until its expiry or the next revoke.

`email-tokens.json` stores only SHA-256 hashes of single-use address
verification (24 h) and password reset (30 min) tokens, together with `uid`,
`kind`, `emailHash`, expiry and an attempt counter: `{ "version": 1, "tokens":
{ "<sha256>": { "uid", "kind", "emailHash", "createdAt", "expiresAt",
"attempts" } } }`. One active token exists per `uid + kind`; issuing a new one
revokes the old. A successful exchange deletes the record, so a copied data
directory cannot confirm an address or reset a password.

`security/email-otp.json` holds the active sign-in code per account:
`{ "version": 1, "codes": { "<uid>": { "hash", "createdAt", "expiresAt",
"attempts" } } }`. `hash` is `HMAC-SHA256(secret, "email-otp:<uid>:<binding>:<code>")`
in base64url; the code itself is never written, logged or returned by an API.
`binding` is a digest of the contact address and the password hash at the moment
the code was issued, so changing either one invalidates outstanding codes
without a separate revocation step. One active code per account, 10 minutes, at
most five wrong attempts (the fifth deletes the record), and an accepted code is
deleted immediately. Expired records are pruned on every read and write.

`security/two-factor-challenges.json` holds the live second-step challenges:
`{ "version": 1, "challenges": { "<jti>": { "uid", "expiresAt" } } }`. The
cookie `dcs_2fa` carries `<uid>.<exp>.<jti>.<hmac>`, signed with the same secret
and the `2fa:` domain; the record makes the challenge single-use, and a new
challenge for the same account deletes the previous one. Records live five
minutes and are pruned on write, so a restart only invalidates pending
sign-ins — the password step is repeated.

`index/emails.json` maps a verified `contactEmail` to its owner:
`{ "version": 1, "emails": { "hero@example.com": "<uid>" } }`. It is derived
from profiles and rebuilt on startup; an address enters it only with
`contactEmailVerifiedAt`, and uniqueness is enforced under the data lock. A
`bounced` status does not remove the record — the address still belongs to the
account, it just stops receiving mail.

`mail/` is the outbox of the optional mail channel. A queued letter keeps the
recipient and rendered body only until delivery: `sent/` keeps metadata
(`uid`, `kind`, `event`, `messageId`, timestamps) without address or body;
`failed/` keeps the letter for 7 days for diagnosis; `keys/` holds idempotency
hashes for 30 days; `events.jsonl` records status changes without address or
body. With `mail.enabled=false` the worker does not run and the queue freezes —
the files stay untouched.

Startup normalization (`src/lib/user-schema.ts`) fills missing current fields
in a schema 9 profile without overwriting existing values (including an existing
`tester` role). Older profiles are not normalized: the offline `data:upgrade`
converts profile 8 to 9, removes the legacy fields (`email`,
`originalFirebaseId`, `migratedFrom*`) and keeps `contactEmail` as it is. A
profile without `contactEmail` stays without one, so deleting the address is not
undone by normalization. A profile without `passwordHash` is reported but cannot
be logged into; an administrator can set a password from `/admin`.

## Data baseline

The runtime reads and writes only the current versions:

| Object          | Version                                   |
| --------------- | ----------------------------------------- |
| `user.json`     | 9                                         |
| `dnd5e` sheet   | 4                                         |
| `dh1` sheet     | 11                                        |
| `dh2` sheet     | 9                                         |
| `sandbox` sheet | 5                                         |
| scene           | 12                                        |
| `party.json`    | 5                                         |
| export envelope | 5.11                                      |
| manifest        | `manifestVersion: 3`, `pluginApi: ^2.0.0` |

Party documents, named invites and `shares.json` stay at version 1. A file
below the minimum is not migrated on read or at startup: it is rejected or
quarantined, and the startup preflight stops the server until the data
directory is converted by the offline `data:upgrade` script
([ADR 0013](adr/0013-data-baseline.md), [deployment.md](deployment.md#upgrades)).
A file above the supported version is never rewritten; the preflight also
refuses to start with it and leaves it for a newer build. An empty migration
chain in a manifest is the baseline of its `schemaVersion`; a future chain
starts from there (D52 in [decisions.md](decisions.md)). The exact versions
are not repeated by hand: `src/lib/data-baseline/versions.ts` reads the
profile, scene and party constants and the `schemaVersion` of every registered
plugin manifest, and the preflight uses that map.

## Character sheets (schema 4/11/9/5)

One file per sheet: `users/<uid>/characters/<character-id>.json`. The content is
the `Character` object from `src/lib/types.ts` (D&D 5e, Dark Heresy 1e or Dark
Heresy 2e). The file name is the sheet `id`. `GET /api/characters` reads and
parses every `*.json` in the user's `characters/` directory; a broken file is
skipped rather than failing the whole list.

`CharacterBase.schemaVersion` is per module: `dnd5e` writes `4`, `dh1` writes
`11`, `dh2` writes `9` (`src/games/<id>/schema-version.ts`) and the sandbox
writes `5`. Each plugin declares `schemaVersion` in `plugin.json` with a
baseline `migrations: []`; the generator accepts a non-empty chain only when it
starts at `schemaVersion` minus its step count, steps consecutively by one and
ends at `schemaVersion`.

The startup normalization (`normalizeAllCharacters` in
`src/lib/character-schema.ts`, with the pure version rules in
`src/lib/character-version.ts`) validates and repairs only the current version
and recomputes stale derived values; it never rewrites an older file (the
preflight stops such a data directory before maintenance runs). A rewrite
caused by a repair or a derived-value recalculation leaves a `.bak` next to the
sheet and bumps its `rev`; it does not append a history entry. History
`migration` markers are written only by the offline `data:upgrade` (see
[Character history](#character-history-change-log)). There is exactly one
`.bak` per file: it holds the version immediately before the last write that
created it, and the next backed-up write replaces it.

### Notes tabs

`notes` is always the first notes tab. Additional tabs live in the optional
`noteTabs: [{ id, title, body }]` array (at most 10, `body` up to
`FIELD_LIMITS.long`). The field is additive: sheets without it are valid and
open unchanged, and `schemaVersion` does not change. The JSON/Excel
export writes `notes` first and then each extra tab under its title; the
read-only share page receives `noteTabs` through the normal character
sanitizer.

### Sheets without an edition

A sheet without `systemId`, or with a `systemId` that is not an installed
plugin, is left untouched and opens read-only (`plugin_missing`), with JSON
export still available. The runtime does not resolve an edition from legacy
`gameSystem`/`edition` values or aliases — that resolver and those fields are
removed ([ADR 0013](adr/0013-data-baseline.md)). Nothing is guessed from the
game name, and the import wizard asks for the edition explicitly.

### Derived values

Derivative fields (skill and save values, proficiency bonus, spell save DC,
Dark Heresy rank, character class and movement) belong to the host, not to the
client: on every save the server runs the plugin's `derive`
(`src/lib/character-derive.ts`) before `writeJsonAtomic`, so a sheet written by
any client is self-consistent. In DH1 `rank` follows career, spent XP and
the chosen paths from `rankChoices`, and `characterClass` is the career; a
sheet without a known career keeps its stored `rank` (custom). In both
Dark Heresy editions `movement` follows the effective Agility (base + 5 per
advance): `walkHalf` is the Agility Bonus, and its zero row is ½, so the field
can be fractional. JSON and Excel recompute it from the sheet's characteristics,
so an export cannot carry a creation-time snapshot. Carrying capacity is derived too: `carry` follows the SB+TB table
and `totalCarriedWeight` is the sum of the inventory, worn armour and equipped
weapons; `carry.notes` is the only free-text part — a memo for manual modifiers
(Unnatural Strength, power armour, carrying a body) that is stored, shown in
history and exported with the sheet, but is never read by calculations (D100). The same recomputation runs on save
and at export. The UI computes the same sum as a breakdown (armour / equipped
weapons / inventory) for the load bar and legend, but the breakdown is not
stored — only `totalCarriedWeight` (D99). The read path does not heal a current-version sheet: a stale
derived value is recomputed and persisted by the startup scan (with `.bak` and
a `rev` bump) and by the next save. For D&D 5e the same step derives the
level from `experiencePoints` (PHB advancement table) and the `hitDice` string
from `characterClass` and `level`, so a saved sheet cannot keep a mismatched
pair such as `experiencePoints: 355000` with `level: 5`. Recalculation only
runs on integer values inside the schema bounds: an invalid payload is still
rejected instead of being masked by `derive`. `DCS_SERVER_DERIVE=0` disables
the recalculation as an emergency brake; `npm run plugins:doctor` reports
sheets whose derivative values disagree with the rules on the current corpus.

### Field limits

Sheet payloads are untrusted input. `POST /api/characters` and `PUT
/api/characters/<id>` validate the body against the edition's zod schema before
writing: wrong types, fractional values in integer fields, negative values where
the field is a counter or money, over-long strings and oversized arrays return
`400` with `reason: invalid_payload` and an `issues` list. After the schema and
the derived values the plugin's optional `validate` hook checks cross-field game
rules and answers `400 reason: invalid_invariant`; a pre-existing violation does
not block an unrelated save. The shared bounds live
in [`src/games/shared/limits.ts`](../src/games/shared/limits.ts); each edition
adds its own context (characteristics 0–100, level 1–20, ability scores 1–30,
money and experience ranges). D&D 5e's `validate` rejects a multiclass whose
active class levels leave no level for the primary class, two entries of the
same class, classes listed while `isMulticlass` is off, and expertise on a skill
without proficiency. `isMulticlass` without a chosen class (including a branch
with `class: ''`) is valid: the toggle can be on and a branch added before the
class is picked, and a paused multiclass (all branches `isDisabled`) stays
saveable. More than three attuned items stay a UI warning: the sheet must not
drop the user's rows.

The creation forms use the same bounds in their react-hook-form schemas and also
set `min`/`max`/`step`/`maxLength` on the inputs, so a person sees the limit
while typing and gets a field message before the request. The inline wealth
inputs in DH1 clamp to whole non-negative thrones.

Limits are deliberately generous (long text up to 50 000 characters, arrays up
to 500 items). A sheet that already exceeds a limit remains readable:
`PUT` compares the patched document with the unpatched baseline and rejects only
issues introduced by the patch, so editing an unrelated field still works. A
direct edit of the over-limit field is rejected until it is shortened.

### Gender

Dark Heresy stores the character's gender as a canonical code, not as a
displayed label: `male`, `female`, `unspecified` or `''` (not chosen). DH2 keeps
it in `gender`, DH1 in `identity.gender`; the UI and the Excel export render the
localized label (`src/games/dh1/gender.ts`, `src/games/dh2/gender.ts`), so rules
such as the Adepta Sororitas elite advance can compare a code and do not depend
on the sheet language. The portable JSON export keeps the code.

A background may pin the gender with `genderLock` in the content catalog
(Adepta Sororitas → `female`): the creation form fills the code and disables
the select, and changing the background before saving releases it. After the
sheet exists the field is read-only for every filled value.

The baseline stores the canonical code and `normalize` accepts only the codes
(an empty value is `''`). The old label mapping and the `[gender migration]`
notes block belonged to versions below the baseline and are gone with the old
normalization; 0.48 sheets are already on the canonical codes.

### Discriminant and editions

`systemId` is the machine identifier of the sheet, taken from the plugin
folders (`dnd5e`, `dh1`, `dh2`). It is the only discriminant: a sheet without
it, or with an unknown id, opens read-only (`plugin_missing`) and nothing is
guessed from a game name ([ADR 0013](adr/0013-data-baseline.md)). The
human-readable game name is resolved from the registry/manifests and i18n and
is not stored in the sheet; `gameSystem` and the `aliases` resolver are
removed.

Dark Heresy editions are separate shapes, with no `edition` field and no fields
of the other edition:

- `dh1`: nine characteristics (no `influence`), `fatigue1st`;
- `dh2`: ten characteristics including `influence`, `fatigue2nd`.

2e-only structures (rebuilt by `src/games/dh2/normalize.ts`, schema 9):

- `aptitudes: { profile, chosen, extra }` — profile is derived from home
  world/background/role; `chosen` resolves background/role choices and
  duplicate replacements. The sheet rebuilds the profile with `deriveAptitudes`;
  a sheet without `chosen` keeps the deterministic fallback.
- `startingChoices: { roleTalent?, skills: string[], talents: string[] }` —
  the player's choices from the starting package ("one of two"); the package
  remains a hint and is entered on the sheet manually. Empty strings mark an
  unchosen slot.
- `psy: { rating, disciplines: string[], powers: string[] }` — only characters
  with the Psyker elite advance have psy rating; purchases go through the
  manual XP journal (`psy-rating`, 200 × new rating, steps 1→10). The
  discipline/power lists are free text entered by the player.
- `eliteAdvances: string[]` — purchased elite advances (`elite-advance`
  journal entries). Instant changes are shown as a memo and are not applied to
  the sheet automatically, except the Psyker's psy rating 1 (the Psychic block
  reads it); the Mystic role takes the Psyker advance for free. The memo
  bullets are hand-written in `elite.ts` (`eliteMemoKeys`) and keep working if
  the generated catalog is regenerated; `changeKeys` is the fallback. The
  catalog requirements (characteristic minimum, background, gender, another
  elite) are checked against the sheet and shown as red warnings; the purchase
  itself is never blocked.
- `influence` is part of `stats`; wealth is stored but hidden in the 2e UI
  (Influence is the resource). `influence.ts` computes the creation limit and
  the Requisition target from the availability/craftsmanship tables.

`skills: [{ id, name, notes, characteristic?, training }]` keeps
`skilled`/`+10`/`+20`/`+30` and the stat code the skill rolls against. DH1
also keeps `type` (`basic`/`advanced`); DH2 has no such split and its sheet shows
one list. The
`characteristic` field is additive: absent on older sheets, where the
characteristic lives in the name (`Логика (Инт)`) and is resolved for display
only; a name with any other short parenthesis stays intact. The array order is
the display order.

Weapons and armour keep `weight` as a free string; DH1 also keeps `price` as
integer thrones. These are separate from inventory rows: `totalCarriedWeight`
counts the inventory plus worn armour and equipped weapons, while the DH1 price
total adds every weapon and armour card to the inventory price.

Both editions also carry `conditions: ConditionEntry[]`: the structured list of
disorders, defilements, mutations, rudiments, implants and blessings (`kind`,
`name`, optional `severity`/`effect`/`notes`, `source` = `manual` |
`divination` | `legacy`). `implant` and `blessing` were added without a schema
bump: the field is a string, so an existing sheet opens unchanged, and an
unknown kind is kept as-is instead of being dropped. The list is additive and
has no automatic rules. `normalize` keeps it idempotent. The old conversion of
`mutations[]`, `insanityDetails.disorders` and `corruptionDetails.defilements`
text fields into entries ran before the baseline and is not part of the runtime
anymore; DH1 sheets from 0.48 already carry the structured list. The states go
to both JSON and Excel exports.

The six old DH1 fields (`traits`, `eliteAdvances`, `insanityDetails.degree`,
`insanityDetails.traumaModifier`, `corruptionDetails.degree`,
`corruptionDetails.test`) live in a `noteTabs` entry with the stable id
`dh1-legacy` and the title «Наследие», written line by line (`Черты: …`,
`Степень безумия: …`). They are not part of the baseline sheet, so the UI, the
JSON export and the Excel export do not show them. The workspace inventory
(`content/dh1/fields.json`) marks these six fields as `missing` with the same
«Наследие» note, and `psy.testedAgainst` as `partial`: one free-text line
instead of the paper sheet's nine characteristic cells.

For Dark Heresy, `divination` and `divinationEffect` store stable IDs, not
sentences:

```json
{
  "schemaVersion": 11,
  "systemId": "dh1",
  "divination": "mutationWithout",
  "divinationEffect": "minorMutation",
  "fatigue1st": { "current": 0 }
}
```

The IDs are mapped to names and effects in each edition's own copy
(`src/games/dh1/divination-i18n.ts`, `src/games/dh2/divination-i18n.ts`), which
its form and sections use, so the editions stay independent (D10). Unknown
custom values are preserved and shown as-is. The old sentence-to-ID conversion
and the legacy `gameSystem` resolution are not part of the runtime anymore;
pre-baseline files are converted offline by `data:upgrade`. A file with a newer
`schemaVersion` is not rewritten.

### Backups

Import (`POST /api/import`) writes the same per-user and per-party layout through
the regular services; ids, `partyId` and paths are generated by the server, never
taken from the file.

A backup is a copy of the whole data directory (or of the JSON export envelope,
`docs/export-format.md`). The offline `data:upgrade` takes a copy before it
writes; take an operator backup as well before upgrading a production data
directory ([deployment.md](deployment.md#upgrades)).

## Archive and trash

Two separate mechanisms keep a sheet out of the active list:

- **Archive** (`users/<uid>/archive/<id>.json`) is a user decision. It can be
  restored at any time or cleared permanently. The file is moved with
  `rename`, so `/api/characters/[id]` returns 404 while the sheet is archived
  and a previously issued share link is revoked. Archived sheets do not count
  toward the per-account sheet limit, but their bytes still count toward the
  byte limit.
- **Trash** (`users/<uid>/trash/<id>.json` plus `<id>.meta.json`) holds a
  deleted sheet for `TRASH_RETENTION_DAYS` (14 days). `DELETE
/api/characters/[id]` moves the sheet there; `POST
/api/characters/[id]/restore` puts it back and checks the sheet limit again.
  Expired entries are removed by `cleanupExpiredTrash` (`src/lib/trash.ts`):
  on startup, and lazily (at most once an hour) when the archive API is read.

Deleting an account no longer removes the directory: `moveAccountToTrash`
moves it to `.trash/users/<uid>-<timestamp>` and writes `meta.json`. Sessions,
recovery tokens and share links are revoked immediately, so the account cannot
log in while the copy exists. The copy is purged after the same 14 days.

While the copy exists, the account's login and verified `contactEmail` are
reserved in `index/reservations.json`; registration, admin creation and login
rename cannot take them. The reservation is live exactly while the trash
directory exists, so it survives a restart and disappears after purge even if
the derived file has not been rebuilt yet.

Restoration is available in `/admin` (and remains possible with the operator
script):

```bash
npm run trash -- list
npm run trash -- restore-account <uid>
npm run trash -- purge [--all] [--yes]
```

`restore-account` moves the directory back to `users/<uid>`, removes the
service `meta.json`, returns the login to `index/logins.json` and the verified
address to `index/emails.json`, and drops the reservation. Guest share links
and sessions are not restored: they were revoked on deletion. The password,
TOTP secret and sheets come back with the directory. The user-facing “delete
account” dialog describes a 14-day safety copy, not a promise of restoration;
the operator copy remains the safety net.

## Parties (game tables)

A party is a shared object read by several accounts, so it lives outside
`users/<uid>/`: one directory per party, `<data-dir>/parties/<party-id>/`.
The id is `p_` plus 10 Crockford base32 characters; member ids are `m_…`,
grant ids `g_…`, note ids `n_…`, shared documents and journal sessions `s_…`.
Every id is checked before it is turned into a path.

`party.json` (schema v5) holds:

| Field                                   | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`, `description`, `systemId` | Identity of the table. `systemId` is immutable after creation; another edition means another party.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ownerUid`                              | Owner, server-only. The owner is the single `gm` member in P1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `createdAt`, `updatedAt`, `rev`         | Revision of the whole record (`PATCH`, `If-Match`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `grantsRev`                             | Separate revision of grants and NPCs, so autosaving notes never moves it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `scenesRev`                             | Structural revision of the scene set, order, active scene, chapters/locations/placements and auto-fit layout changes. Content edits (name, texture, primitives, tokens, initiative, visibleToPlayers, grid/background without an auto-fit) move only `scene.rev` and do not write `party.json`; structural operations and auto-fit bump this counter, not `rev`/`updatedAt`, so moving a token does not reorder the table list or break an `If-Match` on renaming the table. Missing in older records and read as `0`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `activeSceneId`                         | The scene shown on the party display (one per table, `sc_…`). Absent when the display is empty; a dangling id is treated as empty by the display layer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `chapters[]`                            | `{ id: 'ch_…', name, order, createdAt, updatedAt }`: top-level containers. Up to 50; `order` is the manual library order (D12).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `locations[]`                           | `{ id: 'loc_…', chapterId, name, order, cols, rows, grid: { unit, size }, background, visibleToPlayers, scenes: [{ sceneId, x, y }], createdAt, updatedAt }`: mosaics of scenes inside a chapter on a fixed canvas. Up to 30; at most 20 scenes per location. `cols`/`rows` are the canvas size in cells (integers 8–480; defaults and presets 48×32 and 72×48); the location owns the shared cell unit/size and background (D17/D18). `x`/`y` are integer cells, every placed scene must fit the canvas (`x + scene.grid.cols <= cols`, `y + scene.grid.rows <= rows`) and rectangles must not overlap. `location.scenes` ↔ `scene.locationId` are two sides of the same link and are changed under the party lock with compensation (D24). Since party v5 `visibleToPlayers` (boolean, default `false`) opens the location to players: they see it as a composite map of all its scenes, and a scene of an open location is readable even when its own flag is false; tokens, portals, initiative and uids never reach the player payloads (D88). |
| `display`                               | `{ hash, createdAt, expiresAt }` for the read-only screen link, or absent when the link is not issued. Only the SHA-256 of the derived token is stored, so a copy of `party.json` cannot open the screen; `expiresAt: null` means "until revoked". A broken record is ignored (fail closed).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `archivedAt`, `archivedBy`              | Archive marker: the archive time and the server-only uid of the owner who archived the table (`POST /api/parties/{id}/archive`, cleared by `/restore`). An archived table keeps its directory and is read-only for everyone; `archivedBy` never leaves the server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `members[]`                             | `{ id, uid, role: gm\|player, displayName, joinedAt }`. `uid` never leaves the server; `displayName` is a snapshot refreshed from the live profile for API responses.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `grants[]`                              | `{ id, memberId, characterId, mode: sheet\|summary, permissions, kind: pc\|npc, active, visibleToPlayers, updatedAt }`. A grant is created by the sheet owner only; a GM cannot grant access to someone else's sheet. At most one `active` grant per member, at most 10 active grants per sheet across all parties.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `invite`                                | `{ hash, createdAt, expiresAt, uses, maxUses }` or `null`. `hash` is `HMAC-SHA256(secret, 'party-invite:' + code)`; the code itself is never written. The common code is derived from the party id, the issue time and the invite key, and only a code whose re-derivation matches the stored hash joins; old random codes are rejected and cleared by the offline upgrade (D52).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `settings`                              | `{ playersSeeRoster, playersSeeOtherCharacters, playersSeeHandouts, playersSeeJournal, defaultGrant: { mode, permissions } }`. Missing fields are read with defaults (`roster: true`, `other characters: false`, `handouts: true`, `journal: true`), so records from older versions stay valid.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

`notes.json` is GM-only and is never read by a player route. `shared.json`
holds notes and handouts with `visibility: 'all' | member ids`; the server
filters before sending. `journal.json` holds sessions; `gmNotes` is removed
from the player payload. Each document carries its own `rev` for `If-Match`,
and each file carries a `rev`/`updatedAt`. `If-Match` accepts one quoted
revision, `*`, or a comma-separated list of quoted revisions (`"1", "2"`):
documents, scenes and layout `scenesRev` proceed only when the current
revision is in the list, otherwise they answer `409 rev_mismatch` (the same
rule as sheets and grants).

`scenes/<scene-id>.json` is a vector scene (schema v11), not an image: the grid
(`cols`, `rows`, `unit: ft|m`, `size`), a `background`, the required `texture`
(`off | soft | strong`, default `off`; a pure scene property, independent of the
background and of the allowlist), up to 300 primitives
(geometry `rect|ellipse|polygon|polyline|arc|path` + surface `role`
`floor|wall|door|water|hazard|decor` + `opacity`, optional affine `matrix`, or
a `label` point) and up to 64 tokens (`pc|npc|enemy`, size 1/2/3 cells, optional
`memberId`/`characterId`, visibility, `showHp`, optional `manualVitals`
`{ current, max }` — integers with `current` 0–9999, `max` 1–9999 and
`current <= max`, used as the HP band for an unlinked token with `showHp` and
never over a linked sheet — and `opacity`); a linked sheet's HP is never
written into the scene file — the GM previews and GM-RUN read it live from the
roster (R-10), and the display/player payload still computes it server-side.
The scene also carries optional polygon `holes`
(up to 64 inner rings of 3–64 snapped points, rendered with evenodd; allowed on
`polygon` only) for merged/subtracted shapes. `width` (0.1–2 cells, default 0.24; a door without
`width` draws 0.2) is accepted on every shape since v11 — `rect`, `ellipse`,
`polygon`, `polyline`, open or closed `arc` and any `path`; a `label` never
stores it. The renderer uses `width` as the flat stroke and the diorama wall
thickness (`wallWidthCells`) and `dash`/`dashSpacing` as the dashed pattern
(including visible diorama wall edges, R-11); it is visible only where a stroke
is drawn (`wall`/`door`, `hazard`/`dash`, open contours), while a plain closed
fill stores it without a visual effect, and a `matrix` never scales it. Default
widths keep the previous TV/player output. Array order is the z-order. `arc`
is a parametric elliptical arc (`cx`, `cy`, `rx`, `ry`, `start`/`end` angles in
degrees, `closed`) and `path` is one or more contours of L/C/A segments with
`fillRule: "evenodd"`; both carry exact (off-grid) geometry, while the other
shapes, labels, tokens and portals snap to half a cell. Scene v8 added an
optional affine **`matrix`** on every shape and on labels (kept in v11): `[a, b, c, d, e, f]`
(2×3, SVG `matrix`): `x' = a·x + c·y + e`, `y' = b·x + d·y + f`, mapping the
primitive’s local geometry into world cells; absent means identity. The local
geometry stays in its v7 grid (a matrix does not relax the 0.5 snap for
rect/ellipse/polygon/polyline/label; `arc`/`path` remain exact). The matrix is
validated strictly: 6 finite numbers, rounded to 1e-6, `|det| >= 1e-6`, singular
values 0.01–100, `|e|,|f| <= 10000`, `det < 0` (reflection) allowed; an explicit
identity is normalized away; the limits and world-bounds checks are shared with
the editor. Tokens, portals and the scene itself never carry a matrix, and
`matrix` on them is an explicit error, not a silent drop. `visibleToPlayers`
(default `false`) gates the read-only players’ Scenes tab, and the optional
`initiative` block (`enabled`, `round`, `turnTokenId`, `entries`) is this
scene’s turn tracker with a 600-point budget that also covers `holes`
(`arc` = 1; `path` = anchors + 2×A segments, `C` control points are not
counted). A scene has at most one parent: `chapterId` (a single scene in a
chapter) or `locationId` (a scene in a location; the chapter is inherited
through the location); both absent means no parent. The old `folder` string is
gone. A shape/label may carry `groupId` (`grp_` + 10 Crockford characters; flat
groups, D70), and a location scene may carry optional `portals` (v5+, D60):
`{ id: 'po_…', targetSceneId: 'sc_…', x, y, label? }`, at most 20 per scene,
the point on the 0.5 grid inside the scene, `label` 1–80 trimmed, the target
another scene of the same location and never the scene itself. The adjacent
door helper (D78) only appends ordinary portals through the scene PATCH; it
stores no “automatic” flag, so manual and auto-created portals are
indistinguishable in the file and existing portals are never rewritten. A
portal is a GM-only object: it never enters the display payload, the player
allowlist or the scene summary. `texture` (v9+, D76) is a
scene property and is forwarded to the GM view, the scene summaries, the
players’ Scenes tab and the public display payload (and its `ETag`), never
widening the allowlist; new scenes and migrated or imported old scenes get
`off` (`DEFAULT_TEXTURE`/`MIGRATED_TEXTURE`), so no map changes appearance
without the author's choice. Scene v10 adds an optional **`groupId`** on tokens
(`grp_` + 10 Crockford, the same `SceneGroupId` as a primitive group, D84): a
flat, homogeneous token group with no `groups[]` registry; membership is the
field on each participant. The same `groupId` may not appear on both
primitives and tokens (strict parse and PATCH: `400 invalid_payload`
`groupId cannot be shared by primitives and tokens`), an invalid token group
id is `400` `token.groupId is invalid`, and a singleton token group is
syntactically valid (the editor prunes it; `data:upgrade` leaves a hand-edited
one as is). HP, initiative, `visible`/`showHp`, `manualVitals`, sheet links
and PC-sheet uniqueness stay per-token. A token `groupId` never enters the
display/player payload, the allowlist or the render model (the token mapping
is field-by-field); a primitive `groupId` is forwarded as before.
`texture` is required since v9: a record without it or with an unknown value is
invalid, and `texture` on a primitive/token/portal is an error. Strict writes
and PATCH require v12 (an explicit `v` other than 12 — including `v: 11`,
`v: 10`, `v: 9`, `v: 8` and `v: 7` — and the v6 `path` form `points`/`closed`
are rejected; `width` 0.1–2 is accepted on every shape; `wallMode` is accepted
only on a closed wall, missing on a closed wall means `area`); the
reader upgrades v11 scenes (`upgradeSceneV11`: v11 → v12 with the line/area
heuristic), v10 scenes (`upgradeSceneV10`: identity v10 → v11; a v10
record carrying `width` on `rect`/`ellipse`/`polygon`/closed `arc` is rejected,
because the field did not exist there), v9 scenes (`upgradeSceneV9`: identity v9 → v10 → v11 → v12; a v9 record carrying `token.groupId` is rejected, because the
field did not exist in v9), v8 scenes (`upgradeSceneV8`: v8 → v12 with
`texture: 'off'` and the chain, `matrix`/world rules as in v8; a v8 record carrying `texture`
or `token.groupId` is rejected, not silently changed), v7 scenes
(`upgradeSceneV7`: v7 → v8 → v9 → v10 → v11 → v12, no `matrix` appears,
`texture: 'off'`), v6 (`upgradeSceneV6`: `path` anchors to one C-contour, then
the chain) and v5 (chained v5→v6→v8→v10→v11→v12). Scene v1–v4 files are not migrated on
read; the offline `data:upgrade` converts them (v1 through a frozen converter
in the script; v3 `folder` becomes a chapter; v4 → v12 keeps the parent, bumps
`rev`/`updatedAt`, adds no portals and gets `texture: 'off'`; v5/v6 are
chained; v7 → v12 only bumps the version and validates v7 without a matrix;
v8 → v12 validates v8 including `matrix`/world bounds and adds `texture: 'off'`;
v9 → v12 is identity with `rev+1`/fresh `updatedAt`/`.bak` and rejects
`token.groupId`; v10 → v12 is identity with `rev+1`/fresh `updatedAt`/`.bak`
and rejects `width` on a new shape). A newer schema (v13) is left untouched. The file carries its own `rev` for
`If-Match`, `createdAt`/`updatedAt`, never a uid. A content-only scene write is one scene file
under `withSheetLock('party:<id>')`; a structural operation or an auto-fit also
writes the related `scenesRev`/`activeSceneId`/layout fields of `party.json`
with `keepRevision`, so it never moves the party `rev`. A broken scene file is quarantined as `parties/<party-id>-<scene-id>`;
the display layer filters hidden tokens and `showHp: false` on the server
before the payload leaves, so an editor response and a player response come
from different allowlists.

**Client-only scene data (D83).** Some scene-editor state never reaches the
data directory or the API: unsaved drafts live in `sessionStorage`
(`dcs:scene-draft:<partyId>:<sceneId>`), each scene's camera in `localStorage`
(`dcs:scene-view:<partyId>:<sceneId>`), and user templates in `localStorage`
under `dcs:scene-templates:<partyId>` (envelope `{ v: 1, templates: [...] }`,
at most 20 per table, each validated against strict v11). Templates are a
snapshot of the scene content (grid, background, texture, shapes, tokens; no
portals, initiative or sheet links; token groups are stripped by
`templateToken`, primitive groups are kept), and are only visible in that
browser on that device: they are not backed up, exported or transferred, and
clearing site data removes them. Copy/paste keeps a JSON clipboard
(`dcs-scene-clipboard`, v1) in the system clipboard and an in-memory
fallback; it carries no ids, table links, portals or initiative, and paste
remaps primitive and token groups separately (a singleton copy loses its
group). None of these keys is read by the server, preflight or `data:upgrade`.

The display link is a bearer credential derived from the instance secret:
`party.json` keeps only `display.hash` = SHA-256 of the token, plus
`createdAt`. The token itself is `HMAC-SHA256(secret, 'display:token:' +
partyId + ':' + createdAt)` — 16 Crockford base32 characters grouped by four
(80 bits), so the GM can
re-derive and show the same link after a reload, while a copy of `party.json`
does not open the screen. The trust boundary is the secret (`DCS_INVITE_KEY`,
recommended and kept outside the data directory, or the session secret).
Issue/rotate replaces the hash and `createdAt` (the previous address dies
immediately), revoke removes the record; resolution scans readable parties by
hash, and revocation, expiry, an archived table or a blocked owner all make the
public endpoint answer `404`. Old 43-character links are not accepted. If the
secret changes, stored hashes still resolve existing links, but the token
cannot be re-derived; the panel reports the link as `stale` and asks for a
reissue.

Limits are checked on the server before a write, count and bytes together:
20 parties per owner, 50 memberships per user, 50 members and 100 grants per
party, 10 active grants per sheet, 100 documents per file (200 sessions in the
journal), 50 000 characters per document body, 2 MiB per notes/shared/journal
file, 20 MiB per party directory, 8 MiB for a party request body, and for
scenes: 200 per table, 300 primitives, 64 tokens, 20 portals, 64 points per polygon/polyline, 256 segments and 32 contours per `path`, 600
points across the scene (`arc` = 1; `path` = anchors + 2×A segments), opacity 0.05–1, 80 characters per name/label, a grid up to 24×24 (default 24×16, 1 m cells; scene presets 24×16, 24×24 and 16×12)
cell grid, and 1 MiB per scene file. Layout adds 50 chapters, 30 locations and
20 scenes per location; a location canvas is `cols`×`rows` with integers 8–480
(presets 48×32 and 72×48); chapter/location names are 80 characters.

The 20 MiB party-directory limit is enforced from an in-memory per-party
counter, not from a directory walk on every write. The counter is initialized
by the first quota check, adjusted by each API write and removal, and
reconciled with the disk by a recursive scan every 60 seconds and whenever a
check comes within 90% of the limit. External files added or removed outside
the API are therefore visible no later than the next reconciliation, while a
hot write does not walk the directory. The check stays conservative (the new
file is counted on top of the current contents), and the limit itself is
unchanged.

**Layout storage and invariants.** Chapters and locations live in
`party.json`; scenes remain one file each. A scene is either a single scene in
a chapter (`chapterId`), a scene inside a location (`locationId`, chapter via
the location), or has no parent. `location.scenes` stores `{ sceneId, x, y }`
and must agree with `scene.locationId`; all references must exist, scene
rectangles in one location must not overlap, every scene of a location must
match its `grid.unit`/`grid.size` and `background`, and every placed scene must
fit the location canvas (`scene_out_of_canvas` when `x + cols` or `y + rows`
crosses `location.cols`/`location.rows`). Reads and writes validate this layout
(`validateSceneLayout`); a broken reference fails closed
(`409 broken_reference`). Resizing a location canvas is a plain PATCH and does
not rewrite scene files; shrinking it below a placed scene answers
`409 layout_conflict` with `code: scene_out_of_canvas`. Changing a scene's
`grid` while it is in a location is auto-fitted in the same PATCH (D72): the
canvas may grow to `min(480, max(150, current side))` per side and overlapping
scenes are relocated to the nearest free integer cells (the resized scene
itself when it is at the limit); the location and scene are written atomically,
and an impossible fit answers `409 layout_conflict` with `code: resize_no_space`. Structural layout mutations run under
`withSheetLock('party:<id>')`,
require `If-Match: <scenesRev>` and bump `scenesRev` (not `rev`); scene-file
changes are compensated if the party write fails. Portals are cross-file
links: a PATCH with `portals` checks that the source is in a location and every
target exists, is not the scene itself and is in the same location, answering
`409 layout_conflict` with `code` (`portal_on_non_location`,
`portal_target_self`, `portal_target_unknown`, `portal_target_mismatch`); a
corrupted stored portal fails closed with `409 broken_reference`. Leaving a
location removes the scene's own portals and incoming portals from its old
neighbours; deleting a scene removes incoming portals; deleting a location
removes the portals of all its scenes; `applyToScenes` keeps them (D60).
Deleting a location detaches its scenes into the location's chapter (D14);
deleting a chapter is allowed only when it is empty. The display payload is
unchanged: TV shows only the active scene and receives no chapters/locations
or portals; players get a flat list of visible scenes (D13).

Writes use the same rules as sheets: `writeJsonAtomic` with `.bak`, the global
`withDataLock` for create/join/delete, and `withSheetLock('party:<id>')` for a
single party or document file. Functions called from an operation that already
holds the global lock take `{ locked: true }`, otherwise they would deadlock.
A broken party or document file is copied to `.quarantine/parties/` and skipped;
a file with a newer `v` is left untouched and is not rewritten.

Deleting a party (owner only) moves the whole directory to
`.trash/parties/<party-id>-<timestamp>/` with a `meta.json` for 14 days
(`deletedAt`, `expiresAt`, `partyId`, `name`, `ownerUid`, and `reason:
"account_deleted"` when the move came from an account cascade); members lose
access immediately. Expired entries are removed by `cleanupExpiredTrash`
(`src/lib/trash.ts`) together with sheet and account trash: on startup, and
lazily at most once an hour. An entry without a valid `meta.json` is never
deleted automatically — it can be the remains of a manual recovery. The
archive (`archivedAt`) is a separate, indefinite read-only state and lives in
`data/parties`, so cleanup never touches it.

Restoration and permanent purge are available to the owner from the Trash tab
of `/archive` (`POST /api/parties/trash/{id}/restore`, `DELETE
/api/parties/trash/{id}`, `DELETE /api/parties/trash`), because the owner and
the other participants lose access together and the owner makes that call until
the entry expires. Operator tooling remains as a recovery path:

```bash
npm run trash -- list-parties
npm run trash -- restore-party <party-id|directory>
```

`restore-party` validates that the target is a direct child of
`.trash/parties` and that the party id is path-safe (`p_` plus 10 Crockford
characters), refuses to overwrite an existing `parties/<party-id>`, moves the
directory back with the same EXDEV-safe copy/rename, and removes the service
`meta.json`. `rev`, `archivedAt` and every document come back with the
directory; members regain access on their next request. The operator `purge`
still covers accounts only — party trash expires through the normal cleanup and
can be purged earlier by its owner through the API.

Deleting an account also cascades into parties (`src/lib/parties/cascade.ts`):
parties owned by the deleted uid move to `.trash/parties` with the
`account_deleted` reason, and the uid's membership and grants are removed from
other owners' parties. Grants of _other_ members that point at the deleted
account's sheets are left in place, like sheet archive/trash never destroys a
grant: the roster marks such a sheet unavailable (`available: false`) and a
sheet read answers `403`/`404`. A cascade error is logged and does not fail the
account deletion; someone else's party is never deleted by it.

## Character history (change log)

Each sheet may have an append-only JSONL log at
`users/<uid>/history/<character-id>.jsonl`. One line is one revision:

```json
{"v":1,"id":"m3k2-7f3c","at":"2026-05-12T18:04:11.000Z","source":"save","changes":[...],"summary":{"changed":1,"added":1,"removed":0,"bulk":0}}
```

- `source` is `save`, `create` or `migration`; markers have no field diff.
  `create` is written when a sheet is created, and `migration` only by the
  offline `data:upgrade` when it rewrites a sheet; startup repair and derived
  value recalculation do not add a history entry. The marker line is
  `{"v":1,"id":"…","at":"…","source":"migration","changes":[],"summary":{"changed":0,"added":0,"removed":0,"bulk":0}}`.
- `changes` are structured before/after entries produced by the core diff
  engine; keyed arrays (inventory, spells, quests) are compared by `id`/`name`.
- Long values are truncated to a preview; the full value is not stored.
- The log is best-effort: a failed history write is logged, the sheet still
  saves. A late/empty save does not create a revision.
- The default limit is **2 MiB per sheet**, overridable with
  `DCS_HISTORY_MAX_BYTES` (64 KiB … 64 MiB). When it is exceeded, the oldest
  revisions are dropped and a `{"kind":"truncated"}` marker records how many.
- Deleting the sheet deletes its log; deleting the account removes the whole
  user directory. The log is owner-only and is **not** a backup: it stores no
  full snapshots and cannot restore a sheet.

## `settings/game-catalog.json`

Runtime state of the installed plugins and the optional site title. Missing
file means "every plugin is enabled and uses `defaultStatus`".

The file is **v2** (the plugin catalog). The old v1 `statuses` map is read and
migrated automatically on the next read: every plugin becomes `enabled: true`
with `visibility` equal to its old status (§5.9 of the plugin plan).

```json
{
  "version": 2,
  "plugins": {
    "dh1": { "enabled": true, "visibility": "published" },
    "dh2": { "enabled": false, "visibility": "test", "useHostTheme": true }
  },
  "siteTitle": "My table"
}
```

| Field                      | Meaning                                                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plugins[id].visibility`   | `published` / `test` / `hidden` — who sees the plugin in creation and menus. Matrix: `published` → everyone, `test` → tester+admin, `hidden` → admin. Invalid values are ignored.     |
| `plugins[id].enabled`      | Whether the plugin is active at all. `false` disappears from creation/menus/demo; existing sheets open **read-only** with a banner, JSON export keeps working (D9). Missing → `true`. |
| `plugins[id].useHostTheme` | `true` — use the core palette and font instead of `ui.theme` on the sheet, `/share` and `/demo`. Missing → `false`.                                                                   |
| `siteTitle`                | Optional header title override (≤80 chars). Empty/absent → built-in brand.                                                                                                            |

`enabled` and `visibility` are independent (D16): a hidden plugin can still be
enabled for admins, and a disabled plugin stays hidden from everyone's creation
wizard regardless of visibility.

Written atomically under the data-dir lock by `src/lib/game-catalog.ts`
(`setModuleStatus`, `setModuleEnabled`, `setSiteTitle`). It applies to
creation/menus, not to reading or exporting existing sheets.

## Login index

`index/logins.json` is **derived**:

```json
{ "version": 1, "logins": { "hero@example.com": "<uid>" } }
```

It is safe to delete: `resolveLogin()` rebuilds it by scanning
`users/*/user.json`. Mutations happen under the data-dir lock. `user.json`
remains the source of truth if the index write fails.

## Account reservations

`index/reservations.json` is **derived** from `.trash/users`:

```json
{
  "version": 1,
  "accounts": {
    "<uid>": {
      "uid": "<uid>",
      "login": "hero",
      "email": "hero@example.com",
      "deletedAt": "2026-12-07T12:00:00.000Z",
      "expiresAt": "2026-12-21T12:00:00.000Z",
      "trashEntry": "<uid>-2026-12-07T12-00-00-000Z-a1b2c3"
    }
  }
}
```

The file keeps the login and verified mail contact of an account that is still
in the trash. A reservation is live only while its `trashEntry` directory
exists; after `cleanupExpiredTrash` removes the directory, the entry stops
blocking even before the file is rebuilt. `rebuildAccountReservations()` runs
on startup and after delete/restore; the file can be deleted at any time and is
rebuilt by scanning the trash.

## Account limits

Each account is capped at **100 character sheets** and **50 MiB** of data under
`users/<uid>/`, including `history/` (it grows on every save and would otherwise
bypass the limit). Checks live in [`src/lib/quotas.ts`](../src/lib/quotas.ts) and
run before a sheet is written; the API answers `409 quota_exceeded` with
`limit: "sheets" | "bytes"`.

`user.json.bak` and `<id>.json.bak` live inside the account directory, so their
bytes count toward the 50 MiB limit; they do not count as sheets (the 100-sheet
cap looks only at `*.json` in `characters/`). The quarantine lives outside
`users/` and is not charged to the account.

Accounts that already exceed a limit (created before the cap) are grandfathered:
reading and saving without growing the total still work, but creating a new
sheet or growing past the limit returns `409`. Deleting sheets or history frees
the quota immediately.

`.state/rate-limit.json` is ephemeral operational state, not account data: it
stores the debounced sliding-window history so a restart does not reset the
auth limiter. Restoring an old copy at worst restores old counters; losing it
only resets the windows. The file is written atomically without the global data
lock, at most about once per second.

## Write safety

- **Atomic writes** — `writeJsonAtomic()` (and `writeTextAtomic()` for text)
  writes a temp file in the same directory, fsyncs it and renames it over the target; after the rename it
  fsyncs the directory, so the replacement itself survives a power loss. The
  directory fsync is best effort: file systems that cannot open or sync a
  directory (Windows, some FUSE mounts) skip it instead of failing a write that
  already happened. Readers see either the old complete file or the new complete
  file. If `rename` fails with `EXDEV`, the helper falls back to a direct write
  (documented in `src/lib/storage/fs-atomic.ts`). `EBUSY`/`EPERM` from `rename`
  are retried up to three attempts (25 ms and 50 ms apart) for transient Windows
  locks; other errors fail immediately and the temp file is removed. The file
  is written as compact JSON
  (no indentation): the schema and fields are unchanged, old pretty-printed
  files are still read, and the user-facing export stays pretty.
- **Other write helpers** — JSONL logs are appended with `appendText()` (no
  temp/`.bak` and no data lock; the read-cache entry is dropped); one-time
  secrets use `writeSecretFile()`/`writeSecretFileSync()` (`wx` + 0600 + fsync,
  or temp+fsync+rename with `overwrite: true`) and never get a `.bak`; moving
  and copying files or directories goes through `movePath()`/`copyPath()`
  (EXDEV-safe, read-cache invalidated, no `.bak`, directories are not merged
  into an existing destination). The dev `file` transport writes
  `mail/preview/<id>.eml` through `writeTextAtomic()`.
- **Backups** — sheets, `user.json`, `index/logins.json`, table files and
  `shares.json` are written with `{ backup: true }`: the previous version is
  copied to `<file>.bak` before the rename. There is one copy per file, replaced
  by the next backed-up write; a brand-new file gets none. Sessions, tokens,
  mail, secrets, append-only logs, site settings and the rate-limit snapshot
  are not backed up. Which writer is backed up, and why, is the manifest
  [`src/lib/storage/backup-policy.ts`](../src/lib/storage/backup-policy.ts):
  a test compares it with the real call sites, so a new writer cannot skip the
  decision (26 writers, 9 of them backed up, including `shares.json`). A `.bak`
  that belongs to a sheet is removed when the sheet is archived, trashed or
  deleted — it never outlives the file it describes. A scene PATCH from the GM
  run screen may skip the previous-version copy with
  `X-DCS-Scene-Save: runtime`; the scene file itself is still atomic and
  durable, and an authoring PATCH without the header keeps the `.bak`.
- **Data lock** — `withDataLock()` creates `<data-dir>/.lock` with `mkdir`
  (atomic) for operations that touch more than one file (register, rename,
  delete, admin updates). Stale locks older than 30 seconds are removed; the
  wait is capped at 2 seconds. The `lastLoginAt` touch after a successful sign-in
  also runs under this lock: it re-reads the profile before writing, so a
  concurrent administrator edit is not overwritten by a stale login snapshot.
- **Stale-write guard** — the client sends `__page`/`__seq` with sheet updates;
  the server drops writes that arrive out of order. This state is in memory and
  is not persisted.
- **One process** — startup takes `<data-dir>/.instance.lock` with the PID and
  refuses to run when another live process holds the directory; locks and the
  read cache are correct only with one Node process per data directory. The
  guard, the stale-lock rules and the ownership table are in
  [storage.md](storage.md).
- **Baseline preflight** — after taking the instance lock and before any
  maintenance or read, the server checks that every profile, sheet, scene and
  party is on the baseline version; a below-baseline, newer or unreadable file
  stops the start. See
  [Data baseline and the offline upgrade](#data-baseline-and-the-offline-upgrade).
- **Free space** — atomic writes and fsync protect a file from a torn write, not
  from a full filesystem: once the disk is full, sheet and log writes fail with
  `ENOSPC`. `/api/health` therefore checks the data-directory filesystem with
  `statfs` and reports `checks.disk` (`ok`/`low`/`error`), `disk.freeBytes`,
  `disk.totalBytes` and `disk.minFreeBytes`; below `DCS_MIN_FREE_BYTES` (default
  64 MiB) it answers `503`/`degraded`. The external probe and alerting are in
  [deployment.md](deployment.md#monitoring-and-alerts).

## Broken sheets and quarantine

A sheet file that cannot be parsed is skipped by the list (one broken file does
not hide the others), and its content is copied to `.quarantine/<uid>/<id>-<timestamp>.json`
before anything can overwrite it. The original stays where it is: the
quarantine copies, it never moves. One line is appended to
`.quarantine/report.jsonl`:

```json
{
  "at": "2026-12-04T12:00:00.000Z",
  "uid": "…",
  "id": "m3k2-7f3c",
  "file": "users/…/characters/m3k2-7f3c.json",
  "reason": "Unexpected end of JSON input"
}
```

The copy and the report line are made once per file signature
`(path, inode, mtime, size)`; the signatures are kept in process memory, so a
restart may add one more copy for the same file. The report is diagnostic: a
failed append is logged and never turns a read into a `500`. Startup
normalization reports the same class of problems through the startup log; the
quarantine is the persistent copy an operator can inspect.

`GET /api/characters`, `GET /api/characters/<id>`, and a `PUT` whose current
file cannot be parsed all use this path. Archiving, trashing and deleting leave
the quarantined copies untouched (they live outside `users/` and do not count
toward the account quota). The daily sweep removes copies older than 90 days
(by `mtime`) and drops empty group directories; `report.jsonl` is kept as the
history and is not pruned.

## Backup and restore

The whole account state is the data directory. Tables live in `parties/`
inside it, so a backup includes them, their documents and their trash; the
archive keeps the `archivedAt` marker and `.trash/parties` entries exactly as
they were on disk. `scripts/dcs-backup.sh` (from the repository) reports the
number of tables next to users and sheets, and `scripts/dcs-restore-test.sh`
(from the repository) counts restored tables and parses every
`parties/<id>/party.json` before starting the server, so a broken table file
fails the restore check instead of surfacing at the first table open.

In the self-hosted archive the portable backup is `ops/dcs-backup.mjs`: run
`node ops/dcs-backup.mjs` with `DCS_DATA_DIR` (the archive's `RUNNING.md` lists
`--out`, `--keep`, `--dry-run` and the restore steps). The `scripts/` commands
below are repository tooling; the archive does not carry `scripts/`.

`scripts/dcs-backup.sh` archives the directory with rotation and a checksum:

```bash
bash scripts/dcs-backup.sh \
  --data-dir /opt/dcs-prod/data \
  --out-dir /var/backups/dcs \
  --keep 14
```

The archive is `dcs-backup-<UTC>.tar.gz` (mode `0600`) with a
`.sha256` sidecar; rotation removes only older `dcs-backup-*.tar.gz` files in
that directory. A lock prevents two backups at once. Hidden files such as
`.session-secret` and `.totp-key` are included, as are sheets, tables, history,
the mail queue and `consents.jsonl` when used, so treat every archive as
personal data and secrets: encrypt it, keep it out of shared folders and copy
it off the host. The tar is a point-in-time copy of files, not a transaction
across all files: stop the service (or quiesce writes) when a consistent
cross-file snapshot is required.

Copy the archive off the host (rsync/scp/object storage) and keep another copy
on a different disk. A daily cron entry:

```text
15 3 * * * cd /opt/dcs-prod && bash scripts/dcs-backup.sh \
  --data-dir /opt/dcs-prod/data --out-dir /var/backups/dcs --keep 14
```

Check the restore before relying on it:

```bash
bash scripts/dcs-restore-test.sh \
  --backup /var/backups/dcs/dcs-backup-2026-12-05T00-15-00Z.tar.gz
```

The test unpacks into a temporary directory, starts a production server on a
random port and requires `/api/health` 200/`ok`; the real data directory is not
touched. To restore manually, stop the server, extract the archive into an
empty data directory outside the application folder and start the app with that
`DCS_DATA_DIR`; `index/logins.json` can be deleted and will be rebuilt. A
stale `.instance.lock` from a crashed process does not block the next start, and
restoring over a running instance is not supported. The archive's `RUNNING.md`
covers the archive equivalent (backup and restore with `ops/dcs-backup.mjs`),
and [lan.md](lan.md#backups-and-restore) covers the LAN case.

`scripts/dcs-prod.sh deploy --backup` (from the repository) takes a backup
before an upgrade and stops if the backup fails.

Per-user JSON/Excel exports are a separate feature; see
[export-format.md](export-format.md).

### Tray and desktop-agent operations

The Windows tray (`dcs-tray.exe`) talks to the hidden desktop agent
(`launcher.mjs --desktop-agent`), which owns the same data directory and
backup directory. Its menu exposes backup, restore and (in settings) moving
the data directory; the agent performs them while the UI only sends commands
and shows phases (contract: `scripts/wintray/PROTOCOL.md`).

- **Backup.** If the server is running, the agent stops it gracefully, runs
  `ops/dcs-backup.mjs` into the effective backup directory, verifies the tar
  listing and `.sha256` sidecar, restarts the server, and updates
  `launcher.json` (`lastBackupAt`, counter and reminder reset). If the server
  was stopped, it stays stopped. A backup failure returns the server to its
  previous state and never modifies the data directory. A running server is
  never archived live: the stop is what makes the snapshot consistent.
- **Restore.** The agent stops the server (if running), calls the existing
  restore path (safe tar entries, sidecar checksum, current directory moved
  to `.before-restore-*`, rollback on error), and restarts the server if it
  was running. The `.before-restore-*` directory is kept for recovery, not
  deleted. On error the old data and server are returned; after a successful
  restore that fails to start, the restored data stays on disk and the state
  reports the start error. The first-run credentials are not printed.
- **Move data directory.** The transaction moves both the data directory and
  the backup directory (by default the sibling `backups` folder) to a new
  local fixed disk, using copies and a SHA-256 manifest: preflight (absolute
  target, empty or absent, not inside the application, not a system/root/
  home/OneDrive/Desktop directory, enough free space, source scanned for
  symlinks), mandatory pre-backup into the current backup directory, copy,
  manifest verification, atomic switch of `desktop.json` (data, backup and
  effective paths), start + `/api/health` 200 and version check on the new
  directory, and only then deletion of the old directories. On any failure
  before deletion the new server is stopped, `desktop.json` is restored,
  the old server is started again if it was running, and the new copy is
  left for diagnostics; old data is never deleted before a successful health
  check. Transient `.instance.lock`, `*.lock`, `*.partial` and `*.tmp` entries
  are not copied; hidden files and secrets are.
- **Journal and crash recovery.** The transaction is recorded in
  `data-move.json` next to `desktop.json`. On the next start, before starting
  the server, the agent reads the journal and completes or rolls back the
  interrupted move: old paths still active → `rolled_back`; new paths intact →
  finish deleting the old ones (`completed` or `cleanup_pending`); new copy
  broken while the old is intact → switch back to the old paths; both broken
  or settings cannot be restored → startup error `rollback_failed` and no
  server start. A corrupt journal is reported as `move_failed` without
  touching data. Partial deletion of the old copy is a successful move with
  `cleanupPending:true` and `remainingOldPaths`; the server keeps running on
  the new paths and the leftovers can be removed manually or by the next
  recovery. Pre-backup archives stay in the new backup directory.
- **Interface language.** `desktop.json` has an optional `language` field:
  `auto` (the default; follows the Windows UI language), `en` or `ru`. The
  tray Settings window changes it and applies the new language immediately to
  the menu, tooltip, dialogs and settings window without restarting the server
  or the tray; the agent persists it with `setLanguage` and `getSettings`
  returns it. A missing field in an older `desktop.json` means `auto`; an
  unknown value is treated as corrupt config by the agent (it renames the file
  and starts with defaults), while the tray's own direct read falls back to
  `auto` when the file is unavailable. The installer seeds `en`/`ru` only on a
  clean install when no `desktop.json` exists; updates and existing
  configurations keep the user's choice. The internal first-run/credential
  files and the server data are not affected by this UI language; the web UI
  keeps its own per-user `language` preference (see the user document above).
- **Limits.** Moving is supported only to a local fixed disk on Windows
  (UNC, network, removable, CD-ROM and unknown drive types are rejected);
  same-volume targets are allowed when the checks pass, but a second local
  disk is recommended so a disk failure does not take both copies. The
  install folder must not contain the data directory. `desktop.json` and the
  backup archives are personal data; the journal stores paths, counts and
  hashes, never file contents or credentials.

### Uninstall and final backup

The Windows uninstaller keeps the data and backup directories by default. In
the interactive uninstall it first stops the tray/server, then runs
`dcs-tray.exe --uninstall-data`: the helper `desktop-uninstall.mjs` inspects the
effective `data/` and `backups/` targets (plus a portable `app/data`) and the
user explicitly chooses whether to delete data, whether to delete backups
(separate answer, default keep) and — when deleting data — whether to write a
final backup to a chosen folder first (default `Documents\Digital Character
Sheets Backups`; rotation is off there, so old archives are never removed; a
failed backup cancels the data deletion). Declining the backup asks a separate
confirmation before deleting data without one. Deleting is allowed only for
the configured/portable targets; roots, system folders, the app folder and its
ancestors, Desktop/OneDrive sync folders and symlinks are refused; a partial
failure leaves the rest and returns `delete_failed` details without touching
the app files. After a successful decision the uninstaller removes the app,
shortcuts, Startup link, `desktop.json`, `data-move.json` and HKCU entries,
and removes the LAN firewall rule best-effort with UAC. `/S` never calls the
interactive helper: it keeps data and backups and shows no UI; old console
installations without `dcs-tray.exe`/`desktop-uninstall.mjs` also keep their
data. The installer's language choice is remembered for the uninstaller, and
the uninstaller passes that language to the data-deletion and LAN helpers
(`--lang`), so the data dialogs match the uninstaller pages; a manual
`--uninstall-data` run follows its `--lang` argument, then the tray's
`desktop.json` language, then Windows. `.before-restore-*` copies are not removed automatically — delete them
manually if they are no longer needed. The chosen final-backup folder is
personal data (the archive contains `.session-secret`/`.totp-key`), so treat
it like any other backup.

## Data baseline and the offline upgrade

Pre-baseline formats are not supported by the runtime. The old offline
migration tooling (`scripts/legacy-migration/`), the legacy-import converters
and ADR 0002/0004 were removed; the pre-baseline schemas are not described here
anymore ([ADR 0013](adr/0013-data-baseline.md), D52–D55 and D59 in
[decisions.md](decisions.md)). The only place that still knows them is the
offline upgrade script, which converts data directories written by 0.48
through 0.54 to the current baseline before the new build starts. The v10
scene / v4 party baseline converts scenes 10 → 11 by the identity step (v10 is
validated strictly, `width` on a new shape is rejected; `v: 11`, `rev + 1`,
fresh `updatedAt`, `.bak`); the v9 baseline converts 9 → 11 by the identity
chain (`token.groupId` is rejected) and the v8 baseline adds `texture: 'off'`
on the way to v11; the v7 baseline validates scenes without a `matrix` and
writes v11 with no new fields, and the v6 baseline chains 6 → 7 → 8 → 9 → 10 →
11 (`path` anchors become C-contours); a 0.52 directory (scene 4, party 3) goes
through the 4 → 5 scene step and the 3 → 4 party step (each location gets its
canvas by the bbox of its placed scenes); a 0.51 directory (scene 3, party 2)
is converted in place: `folder` becomes chapters and scenes move through v4 to
v11; 0.48 data goes through the old chain first.

### `data:upgrade` command and flags

```bash
# launch points use --auto: apply only when the data is old, back up first
node ops/data-upgrade.mjs --auto

# archive installation (the script ships as ops/data-upgrade.mjs)
node ops/data-upgrade.mjs --dry-run
node ops/data-upgrade.mjs --apply

# repository checkout (from the repository)
# dry-run (default): read, check and print the plan; writes nothing
npm run data:upgrade -- --dry-run

# apply: take a full tar backup outside the data directory, then convert
npm run data:upgrade -- --apply
```

The script is `scripts/data-upgrade.mjs`, a standalone Node ESM file that
imports only `node:*` (no project dependencies, no build step); the archive
ships the same file as `ops/data-upgrade.mjs` and its `RUNNING.md` covers the
archive steps. `--apply` needs `tar` on `PATH` in both forms. The launch points
(`predev`, `scripts/start.mjs`, the archive `start.js` and the launcher) call
`--auto` before the server starts; `DCS_AUTO_UPGRADE=0` disables that mode.
The runtime still never converts on read or at startup.

| Flag                 | Meaning                                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--dry-run`          | Default; report only. Mutually exclusive with `--apply` and `--auto`.                                                                                                                                   |
| `--apply`            | Back up the data directory, then write the converted files.                                                                                                                                             |
| `--auto`             | Launch-point mode: scan once; current data is a quiet no-op (exit 0), old data follows `--apply`; errors, newer/unknown files and a live lock refuse without writing. `DCS_AUTO_UPGRADE=0` disables it. |
| `--data-dir DIR`     | Data directory to convert; defaults to `DCS_DATA_DIR` or `./data`.                                                                                                                                      |
| `--invite-key VALUE` | Base64 32-byte invite key for re-deriving invite/display records; otherwise `DCS_INVITE_KEY`, `DCS_SESSION_SECRET` or `<data-dir>/.session-secret` (read-only).                                         |
| `--backup-dir DIR`   | Where to write the tar backup; defaults to `DCS_BACKUP_DIR` or the parent directory of the data directory. Must be outside the data directory.                                                          |
| `--json`             | Print the machine-readable report to stdout instead of the human report.                                                                                                                                |
| `-h`, `--help`       | Print usage.                                                                                                                                                                                            |

Environment: `DCS_DATA_DIR`, `DCS_INVITE_KEY`, `DCS_SESSION_SECRET`,
`DCS_BACKUP_DIR`, `DCS_AUTO_UPGRADE=0`.

Exit codes:

| Code | Meaning                                                                                                                                                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0`  | Success, or the data directory is already on the baseline (no changes); `--auto` also exits 0 after applying changes or skipping a missing/disabled data directory.                                                            |
| `2`  | Dry-run found changes (nothing was written).                                                                                                                                                                                   |
| `1`  | Error or refusal: live `.instance.lock` on `--apply`/`--auto` with changes, unsupported or unknown versions, a sheet without `systemId`, backup or write failure, invite/display records that need a key, or unreadable files. |

### What it reads and skips

The script walks the data directory tree:

- every `users/<uid>/user.json`;
- sheets in `characters/`, `archive/` and `trash/` (the sheet file itself, not
  `*.meta.json`), and the same tree in `.trash/users/<shadow>/`;
- every `parties/<id>/party.json`, its `scenes/<sceneId>.json`, `notes.json`,
  `shared.json`, `journal.json` and `invites.json`, and the same tree in
  `.trash/parties/<shadow>/`;
- `shares.json` (checked only; version 1 stays as it is).

Skipped and listed with a reason in the report: `*.bak`, `history/` (only a
`migration` marker is appended to a changed sheet), `.quarantine/`, `mail/`,
`sessions.json`, `email-tokens.json`, `tokens.json`, `security/`, `index/`,
`consents.jsonl`, `settings/`, `.state/`, `.initial-admin.txt`,
`.session-secret`, `.totp-key`, `.instance.lock`, `.lock/`, `*.meta.json`,
`*.tmp` and anything outside the data schema. `docs/`, named invites and
`shares.json` are verified as version 1 and never rewritten.

Input accepts the 0.48 versions (profile 8, sheets 3/10/8/4, scene 2 or 1,
party 1), the 0.51 versions (scene 3, party 2), the 0.52 versions (scene 4,
party 3), the 0.53+ versions (scene 5, party 3 or 4), v6 scenes (the
location-canvas + scene-v6 baseline, party 4), v7 scenes (the scene-v7
baseline, party 4), v8 scenes (the scene-v8 baseline, party 4), v9 scenes (the
scene-v9 baseline, party 4), v10 scenes (the scene-v10 baseline, party 4) and
v11 scenes (the scene-v11 baseline, party 4 or 5), v12 scenes (the scene-v12
baseline, party 5), plus documents/named invites/shares 1; the target is
scene 12 / party 5. A file on the baseline is a no-op; a lower version, a
newer version (scene v13, party v6), a missing or non-numeric version, a sheet without
`systemId` or an unreadable file is reported as an error and nothing is
written (exit `1`). The only exception is scene v1: its small frozen converter
(`migratePrimitiveV1`) lives in the script, so the runtime never reads v1. Files are only written when at least one change is planned; a second
run on the baseline reports no changes and exits `0`.

### Conversions

- **Profile 8 → 9:** copies `email` to `username` when no login exists, removes
  `email`, `originalFirebaseId`, `migratedFromUid`, `migratedFromAt` and
  `migratedFromEmail`, hashes a plaintext recovery phrase with scrypt, keeps
  `passwordHash` and already hashed recovery phrases, updates `updatedAt`.
- **Sheets 3/10/8/4 → 4/11/9/5:** removes the legacy top-level fields
  (`gameSystem`, `edition`, `migratedFrom*`, `originalFirebaseId`,
  `Document ID`, `_key`), moves DH1 `advancedPath`/`alternatePath` into
  `rankChoices` when the map is absent, keeps plugin fields, bumps `rev`, writes
  a `.bak` and appends a `migration` marker to `history/<id>.jsonl`.
- **Scenes 1/2/3/4/5/6/7/8/9/10/11 → 12:** scene v1 primitives go through the frozen
  converter; scenes v1/v2 become v3 and then v11, while a v3 scene keeps its
  content and gets `chapterId` from its `folder` (unique trimmed folders in
  scene order, then `createdAt`/id); `folder` is removed. A v4 scene keeps its
  parent (`chapterId`/`locationId`), bumps `rev` and gets a fresh `updatedAt`
  with no portals added. A v5 scene moves through v6, v7, v8, v9, v10 and v11 to v12
  (`rev + 1`, fresh `updatedAt`; fields, portals, initiative and parent
  preserved; no `path`/`groupId`/`matrix` invented; `texture: 'off'`). A v6
  scene is converted to v7, then v8/v9/v10/v11/v12: each `path`
  (`points`/`closed`/`width`) becomes one C-contour with the same Catmull-Rom
  formula the runtime uses, `fillRule: 'evenodd'`, open `width` kept, other
  primitives copied; `rev + 1`, fresh `updatedAt`, a `.bak`, `texture: 'off'`.
  A v7 scene is validated strictly as v7 (including `arc`, `path`, `groupId`;
  any `matrix`, `texture` or `token.groupId` in a v7 record is an error), then
  written as v12 with no new geometry fields, `texture: 'off'`, `rev + 1`/fresh
  `updatedAt`/`.bak`; a second run is a no-op. A v8 scene is validated strictly
  as v8 — including the matrix rules (6 finite numbers, `|det| >= 1e-6`, σ
  0.01–100, `|e|,|f| <= 10000`, rounding 1e-6, identity accepted) and the world
  canvas bounds (the world AABB of a shape — for a `label`, only its anchor —
  stays in `[0, cols] × [0, rows]` within `1e-4`; the script carries an
  autonomous copy of the SVD/world-bounds formulas and imports only `node:*`) —
  and is then written as v12 with `texture: 'off'`, `matrix` as is, `rev + 1`,
  fresh `updatedAt` and a `.bak`. A v8 record containing any `texture` (on the
  scene, primitives, tokens or portals) or any `token.groupId` is rejected
  rather than losing the choice silently. A v9 scene is validated strictly as
  v9 (`texture` `off | soft | strong`, matrix rules and world bounds, primitive
  groups/`groupId`; `token.groupId` in v9 is an error) and written as v12 by
  the identity chain: only `v` changes, `rev + 1`, a fresh `updatedAt` and a
  `.bak`; the fields (including an explicit identity matrix) stay as they are.
  A v10 scene is validated strictly as v10 (`texture` `off | soft | strong`, the
  matrix rules and world bounds, portals and homogeneous flat groups; `width` on
  `rect`/`ellipse`/`polygon`/closed `arc` is an error) and written as v12 by the
  identity step: only `v` changes, `rev + 1`, a fresh `updatedAt` and a `.bak`.
  A v12 scene is a no-op validated as v12, including `texture`
  (`off | soft | strong`), `wallMode` (`line | area` on closed walls), the matrix rules and world bounds, portals,
  homogeneous flat groups (`groupId` valid on primitives or tokens, never both;
  a singleton token group is accepted and not rewritten) and `width` 0.1–2 on
  any shape; it is not rewritten, so an explicit identity stays in the file (the
  strict parser omits it on read), and the report gains `strokeWidths` and
  `wallAreas`/`wallLines` (the number of closed walls with an explicit mode). `matrix` on tokens, portals
  or the scene is an error, as is `texture` on primitives/tokens/portals, a
  `groupId` shared by primitives and tokens or a `width` outside 0.1–2; a v7
  record containing any `matrix` is rejected (v7 had no such field), and a
  v7→v8 step adds no matrix and therefore does not run the world check. The
  result of every step is validated as a v12 scene before writing (local portal
  invariants included), with a `.bak`. A scene without a folder stays without a
  parent. Portals of every migrated or target scene are checked against the
  table (the location exists, the target scene exists and is in the same
  location, not the scene itself), and an invalid or inconsistent scene stops
  the run fail-closed. A scene of an older version that carries `portals`,
  `chapterId` or `locationId` is an inconsistent state; v4 + `folder` is an
  error. A v13+ scene is a newer-version error and is left untouched.

- **Parties 1/2 → 4:** a v1 record first loses `initiative` and gets its
  invite/display records re-derived (a derived record is kept; an old random
  invite or a 43-character display link is removed so the owner reissues it),
  then chapters are built from the scenes' folders; a v2 record keeps its
  invite/display and gets the same chapters. `locations` is empty after the
  upgrade, `rev` is bumped, `updatedAt` is set, with a `.bak`. The party is
  written before its scenes: a retry sees v4 and migrates only the remaining
  v3 scenes by matching the folder to an existing chapter; a missing or
  ambiguous chapter is fail-closed. Chapter ids are deterministic
  (`ch_` + Crockford from `SHA-256(partyId + '\0' + folder)`) so dry-run and
  retry agree. Changed tables/scenes preserve scene ids, `activeSceneId` and
  `sceneOrder`.
- **Parties 3 → 4:** a 0.52 table keeps its chapters and locations; every
  location gets `cols = max(48, bboxCols)` and `rows = max(32, bboxRows)` over
  its placed scenes (an empty location gets 48×32). The scenes must already be
  v4–v11 with a valid grid, otherwise the bbox cannot be computed and the run
  stops fail-closed; a bbox above the 480 canvas limit is also an error instead
  of a clamp, because scene positions are never moved by the upgrade. `rev` is
  bumped, `updatedAt` is set, with a `.bak`; scene files are not rewritten by
  the party step. A v4 placement that leaves the canvas or points to a missing
  scene is reported as an error. The report prints `локаций N, холст добавлен M`.
- **Parties 4 → 5:** every location receives `visibleToPlayers: false` (a
  location opened to players would expose its scenes, so the upgrade never
  opens one by itself); `rev` is bumped, `updatedAt` is set, with a `.bak`;
  scene files and placements are not rewritten. The report prints
  `локаций N, видимость добавлена M`. A party already at v5 is a no-op
  validated for the boolean flag on every location (a missing or non-boolean
  value is an error, not a silent fix); v1/v2/v3 parties chain through the
  earlier party steps and receive the flag on the way. The party target is
  **5**; the scene target stays **11**.
- **`.trash` shadows** follow the same rules as the live data; `meta.json` is
  never touched. A history marker in a user shadow is written only when the
  shadow already has a `history/` directory; otherwise it is reported as
  skipped.

**Known limitation of the frozen scene converter.** The geometry snap checks
`isSnappedCoordinate`/`isExtent` in `scripts/data-upgrade.mjs` test
`Number.isInteger(Math.round(value * 2))`, which is true for every finite
value. Fractional legacy coordinates (for example `0.26`, `0.24`, `0.74`)
therefore pass as “snapped” and are copied into the v11 file unchanged: the
converter neither rounds nor rejects them, so its promise is best effort. The
runtime reads such a migrated file leniently (`normalizeSceneRecord` with
`lenientGeometry`); a strict `parseSceneValue` rejects off-grid geometry, and a
PATCH preserves unchanged legacy values through the allowance while rejecting
new ones. The converter is frozen for compatibility and is not changed;
`tests/unit/data-upgrade-scenes-v5-rounding.test.ts` characterises this
behaviour.

A changed profile keeps a `.bak` and updates `updatedAt`; a changed sheet keeps
a `.bak`, bumps `rev` and appends the `migration` history marker; a changed
scene or party keeps a `.bak`, bumps `rev` and `updatedAt`. Every `.bak` is one
copy of the file just before the conversion.

### Backup, lock and failure behaviour

- Before `--apply` writes anything, it creates a full tar backup of the data
  directory **outside** that directory: default target is the parent directory,
  or `--backup-dir DIR`; the directory is created `0700` when missing, the
  archive is `0600` and named `<data-dir-name>.upgrade-backup-<UTC>.tar.gz`
  (hidden files included, `.partial` while being written). Integrity is checked
  with `tar -tzf`; an empty or failing archive stops the run before any write.
  The backup is taken only when there are changes; `--apply` on a baseline
  directory writes nothing and takes no backup.
- A **live** `.instance.lock` makes `--apply` refuse with exit `1` and leaves
  the lock untouched; dry-run continues read-only with a warning. A dead,
  broken or unreadable lock does not block and is not modified.
- Changes are written only for files that differ: temp file in the target
  directory, fsync, original mode, `.bak`, rename and best-effort directory
  fsync. On a write or history-marker failure the run stops, reports the error
  and exits `1`; already written files keep their `.bak`.
- Invite/display classification needs a key. The key comes from `--invite-key`,
  then `DCS_INVITE_KEY`, then `DCS_SESSION_SECRET`, then
  `<data-dir>/.session-secret` (read-only; the script never creates or changes
  it). The display key is derived from the invite key the same way the runtime
  does. If a party has a valid invite or display record and no key is
  available, the run fails with exit `1` in both dry-run and apply, before any
  write. If a key is present but none of the stored records matches its
  re-derivation, the records are cleared and a warning tells the operator to
  check the key (it may have changed, or all links may be old).

### Order of operations

The launch points call `data-upgrade --auto` before the server starts
(`predev`, `scripts/start.mjs`, the archive `start.js` and the launcher), so a
normal start is: stop the old server → operator backup → start the new build;
`--auto` performs steps 3–4 below itself. The explicit order remains for a
reviewed conversion, recovery and `DCS_AUTO_UPGRADE=0`.

1. Stop the server that uses the data directory.
2. Back up the data directory with operator tooling as well
   ([deployment.md](deployment.md#upgrades)) — `node ops/dcs-backup.mjs` in the
   archive, `bash scripts/dcs-backup.sh` in a checkout (both contain personal
   data and the instance secrets; see [lan.md](lan.md#backups-and-restore)).
3. Run `node ops/data-upgrade.mjs --dry-run` in the archive (or
   `npm run data:upgrade -- --dry-run` from a checkout), review the report
   (changes, skips, warnings, errors).
4. Run `--apply` in the same form (it takes its own full tar backup outside the
   data directory).
5. Start the new build; the preflight below confirms the data directory is on
   the baseline.

### Startup preflight

`src/lib/data-baseline/` (`versions.ts`, `preflight.ts`) holds the baseline map
and the startup check. `runStartupMaintenance` in `src/lib/startup.ts` calls
`assertDataBaseline` **after** `holdInstanceLock` and **before** any
maintenance, normalization, quarantine or read. The check is read-only and
fail-closed:

- it walks profiles, sheets in `characters/`/`archive/`/`trash/`, scenes and
  `party.json` in the live tree and in `.trash/users`/`.trash/parties`;
- a file below or above the baseline, a missing or invalid version, a sheet
  without `systemId` or with an unknown one, or an unreadable JSON file is a
  violation: the server does not start;
- the error message lists every affected file with its kind, version and
  expected version and prints both commands
  (`npm run data:upgrade -- --dry-run` and `-- --apply`; in the archive use
  `node ops/data-upgrade.mjs`);
- the instance lock is released before the error is thrown;
  `src/instrumentation.ts` calls `process.exit(1)`, so no request is served and
  old scenes/parties never reach the quarantine;
- `.bak`, `history/`, `.quarantine/`, `mail/`, `shares.json`, `index/`,
  `settings/`, `security/`, `.state/`, secrets, `*.meta.json`, `*.tmp`,
  documents and named invites are not checked. An empty or new data directory
  passes; there is no root baseline marker file.

The preflight and the script are separate on purpose: the preflight only detects
and reports, and the script is the one component that knows how to convert.
The launch points run that offline script with `--auto` before the server
process starts; the preflight stays the in-process guard for direct starts and
for `DCS_AUTO_UPGRADE=0`. Use `npm run data:upgrade -- --dry-run` as a read-only
check at any time.

## Related

- [architecture.md](architecture.md) — auth/session and startup checks
- [deployment.md](deployment.md#upgrades) — the upgrade and rollback procedure
- [lan.md](lan.md) — LAN mode: private preset, backups and upgrades in the archive
- [storage.md](storage.md) — write protocol, locks and backup policy
- [ADR 0013](adr/0013-data-baseline.md) — the baseline decision and its
  alternatives
- [`src/lib/data-baseline/`](../src/lib/data-baseline),
  [`scripts/data-upgrade.mjs`](../scripts/data-upgrade.mjs),
  [`src/lib/startup.ts`](../src/lib/startup.ts),
  [`src/lib/storage/data-dir.ts`](../src/lib/storage/data-dir.ts),
  [`src/lib/characters/store/`](../src/lib/characters/store),
  [`src/lib/user-schema.ts`](../src/lib/user-schema.ts)
