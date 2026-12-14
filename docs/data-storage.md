---
title: "Data storage"
description: "On-disk data layout, user schema, locks, atomic writes, backups, legacy Firebase schema"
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

## Layout

```
<data-dir>/
  users/
    <uid>/
      user.json                 profile (schema v8, source of truth)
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
      party.json                party (schema v1): members, grants, invite, settings
      party.json.bak            previous version (one copy)
      notes.json                GM-only documents, `rev` per document
      shared.json               notes/handouts with `visibility`
      journal.json              sessions; `gmNotes` is GM-only
      scenes/
        <scene-id>.json         vector scene: grid, primitives, tokens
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
  shares.json                   read-only share links (hashed tokens)
  mail/
    outbox/<id>.json            queued letter (address + rendered body)
    sending/<id>.json           claimed by the worker
    sent/<YYYY-MM>/<id>.json    delivery metadata only
    failed/<id>.json            undeliverable letters (7 days)
    keys/<sha256>               idempotency keys (30 days)
    preview/<id>.eml            dev `file` transport output
    events.jsonl                audit without address or body
    state.json                  last tick, counters, last error
  consents.jsonl                append-only proof of policy/terms acceptance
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
file would destroy the very thing it exists for — evidence of *when* and *what*
the account accepted.

```
{"uid":"…","version":"2026-11-26","termsVersion":"2026-11-26","source":"login","at":"2026-11-26T21:41:58.176Z"}
```

| Field | Meaning |
| --- | --- |
| `uid` | account id; the only link to the person, and the profile may be gone |
| `at` | ISO timestamp of the acceptance |
| `version` | accepted revision of the privacy policy (`PRIVACY_VERSION`) |
| `termsVersion` | accepted revision of the terms of use (`TERMS_VERSION`); absent for rows written before the terms existed |
| `source` | `register`, `login` or `erasure` |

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

`<uid>` is a random UUID and never changes. The login is an attribute, so
renaming an account only rewrites `user.json` and the index entry — the
directory and sheets stay where they are.

## `user.json` (schema v8)

```json
{
  "schemaVersion": 8,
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

| Field | Meaning |
| --- | --- |
| `uid` | Immutable UUID; also the directory name. |
| `username` | Normalized login (lowercase, trimmed). The login index key. |
| `displayName` | Human-readable name shown in the UI. |
| `passwordHash` | Salted `scrypt` hash (`scrypt$N$r$p$<salt>$<hash>`, see [`src/lib/security/scrypt.ts`](../src/lib/security/scrypt.ts)). Unsalted SHA-256 values written by older versions are verified once and transparently replaced on the next successful login. |
| `role` | `user`, `tester` or `admin`. Missing/invalid values are treated as `user` (fail-closed). `tester` sees `test` editions but has no access to `/admin` or admin API. |
| `isBlocked` | When true, login is refused and existing sessions stop working. |
| `blockedAt` | Timestamp set while blocked; removed on unblock. |
| `lastLoginAt` | Updated on successful login; absent before the first login. |
| `mustChangePassword` | Present only for the bootstrap admin; removed after a password change. |
| `recoveryPhrase` | Salted `scrypt` hash of the normalized phrase (`src/lib/security/phrase.ts`). The phrase itself is never stored; older plaintext values are re-hashed on the first successful verification and by the startup pass. |
| `totp` | Optional second factor: `{ secret, enabledAt?, lastStep? }`. `secret` is AES-256-GCM ciphertext (`v1.<iv>.<tag>.<cipher>`) keyed by `DCS_TOTP_KEY` with the uid as AAD; `enabledAt` is absent while enrollment is pending; `lastStep` blocks code replay. |
| `totpBackupCodes` | Keyed hashes of up to ten one-time backup codes; the codes themselves are shown once and never stored. |
| `language` | Optional chosen UI language (`en` or `ru`). Missing means "never picked": the first document then follows the `dcs_language` cookie or `Accept-Language`. Login copies it into the cookie; `PUT /api/auth/preferences` rewrites it. |
| `characterOrder` | Optional dashboard order: sheet ids in display order. Missing or empty means "most recently modified first". Unknown ids are ignored (a sheet may be deleted elsewhere), new sheets go last; `PUT /api/characters/order` rewrites it, capped at 500 ids. Sheet files and exports are not touched. |
| `contactEmail` | Optional normalized mail contact. It may be unverified or absent and never authenticates. v7 copies it once from an email-looking login (`login-migration`); a removed address is not recreated on the next read. |
| `contactEmailVerifiedAt` | Set only by a successful confirmation (or a trusted import). Without it, password reset and security/service mail are refused. |
| `contactEmailStatus` | `ok` or `bounced`. Missing means `ok`; a hard bounce stops mail until an administrator resets the status or the address changes. |
| `contactEmailSource` | `login-registration`, `login-migration`, `login-change` or `manual-add`; the UI uses it to explain where the address came from. |
| `pendingContactEmail` / `pendingContactEmailRequestedAt` | Candidate address during an email-login change; the current `contactEmail` stays the contact until confirmation. |
| `emailOtpEnabled` / `emailOtpEnabledAt` | Second factor by email is on, and when it was switched on (v8). Missing means off. The flag is not cleared automatically when the address changes or bounces: sign-in then refuses the method instead of silently falling back to the password, and the recovery phrase is the way back in. |
| `createdAt`/`updatedAt` | ISO timestamps; missing values are filled from file mtime. |
| `originalFirebaseId` | Present only on accounts imported from the old Firebase export. |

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
"includeHistory", "permissions" } } }`. The token itself is never stored, only
its SHA-256; one active record exists per `uid + characterId`, and issuing a new
link replaces the old one. `includeHistory` is `false` unless the owner opted
in. `permissions` is `{ "notes", "sheetNotes", "backstory", "quests" }`; a
missing object on an older record means all four are allowed, so upgrading does
not silently narrow links that were already handed out. `expiresAt: null` means
“until revoked”. Changing permissions uses `PATCH` and keeps the same token.
Expired records are pruned on the next write; deleting a sheet revokes its link,
and deleting an account removes all of its records.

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

Startup normalization (`src/lib/user-schema.ts`) fills missing fields up to v8
without overwriting existing values (including an existing `tester` role). The
v6→v7 step copies an email-looking `username` into `contactEmail` once and
leaves `contactEmailVerifiedAt` absent; the legacy `email` field is not treated
as a contact. A v7 profile without `contactEmail` stays without one, so deleting
the address is not undone by normalization. A profile without `passwordHash` is
reported but cannot be logged into; an administrator can set a password from
`/admin`.

## Character sheets (schema v2/v10)

One file per sheet: `users/<uid>/characters/<character-id>.json`. The content is
the `Character` object from `src/lib/types.ts` (D&D 5e, Dark Heresy 1e or Dark
Heresy 2e). The file name is the sheet `id`. `GET /api/characters` reads and
parses every `*.json` in the user's `characters/` directory; a broken file is
skipped rather than failing the whole list.

`CharacterBase.schemaVersion` is per module: `dnd5e` writes `3`, `dh1`
writes `10` and `dh2` writes `8` (`src/games/dh1/schema-version.ts`,
`src/games/dh2/schema-version.ts`) after the DH1APP, 2e-generation,
structured-conditions, canonical-gender, legacy-notes, derived-rank and
armour-weight field sets. Each plugin declares the chain in `plugin.json` and implements the steps
in `migrations.ts`, so the versions mean the same thing for the code, the
migration and the docs:

| Version | Change | Step |
| --- | --- | --- |
| 1 | DH divination phrases became stable ids; `schemaVersion` appeared | — |
| 2 | Edition discriminator: `systemId` instead of `gameSystem`/`edition` | `migrateV1toV2` |
| 3 | Edition field sets separated: DH1 drops `influence`/`fatigue2nd` (→ `notes`), DH2 gains `influence` and `fatigue2nd` | `migrateV2toV3` |
| 4 | Conditions are structured records (`conditions[]`) instead of free text | `migrateV3toV4` |
| 5 | Gender is a canonical code (`male`/`female`/`unspecified`), old text → `notes` | `migrateV4toV5` |
| 6 | DH1 legacy fields (`traits`, `eliteAdvances`, insanity degree/trauma modifier, corruption degree/test) move to the «Наследие» notes tab | `migrateDh1V5toV6` |
| 7 | DH1 freezes the divination name/effect text in both locales (`divinationText`, `divinationEffectText`); the step itself adds nothing | `migrateDh1V6toV7` |
| 8 | DH1 `rank` and `characterClass` become derived from career, spent XP and chosen paths; the step touches no data, `derive` recomputes on startup and save | `migrateDh1V7toV8` |
| 9 | DH1 path choices move to `rankChoices` (fork node id → chosen node id); `advancedPath`/`alternatePath` stay as legacy for old exports | `migrateDh1V8toV9` |
| 10 | DH1 `equipment.armorWeight` is removed: the old total is not migrated and the step warns | `migrateDh1V9toV10` |

DH2 has three more steps after the shared five: `6` freezes the divination
text (the step itself changes no data), `7` folds the old Influence
advance flags into `stats.influence` — 2e Influence has no advancement steps,
it changes through play, so the sheet edits it with a `−/+` stepper — and `8`
removes `skills[].type`: the second edition has no basic/advanced split, so
the step deletes the field and the value is not migrated.

`dnd5e` has two steps: `1 → 2` is the edition discriminator, and `2 → 3` is
additive — the optional official-sheet fields (`initiative`, `spells[].prepared`,
`attacks[].attackBonus`/`damageType`, `treasure`, `symbol`, `allies`,
`spellcastingEntries[].class`) plus the alignment canonicalisation
`True Neutral` → `Neutral` (the PHB term). The step is idempotent and leaves
every other value untouched. The steps call the same phase functions as
`normalize`, so the chain and the read-time normalization cannot drift apart.
Legacy files without the field or with `2` are migrated on startup by
`src/lib/character-schema.ts` and lazily on read/save by
`normalizeCharacterRecord` (`src/lib/character-version.ts`); the file is
rewritten once with the module version. The orchestrator
resolves the edition and calls the plugin's `normalize`
(`src/games/<id>/normalize.ts`); at startup/save it only remaps legacy fields
and coerces types, while missing structures are filled with defaults only on
import (`applyDefaults`). The migration is idempotent and writes a file only
when it changes. A rewrite caused by a migration or by a derived-value
recalculation always leaves a `.bak` next to the sheet and appends a
`migration` marker to its history, so a user can see why the numbers changed.
There is exactly one `.bak` per file: it holds the version immediately before
the last write that created it, and the next backed-up write replaces it.

### Notes tabs

`notes` is always the first notes tab. Additional tabs live in the optional
`noteTabs: [{ id, title, body }]` array (at most 10, `body` up to
`FIELD_LIMITS.long`). The field is additive: sheets without it are valid and
open without a migration, and `schemaVersion` does not change. The JSON/Excel
export writes `notes` first and then each extra tab under its title; the
read-only share page receives `noteTabs` through the normal character
sanitizer.

### Sheets without an edition

A sheet that has neither `systemId` nor a recognised legacy edition marker is
left untouched and opens read-only (`plugin_missing`), with JSON export still
available — see [ADR 0004](adr/0004-legacy-aliases.md). Nothing is guessed from
the game name alone, and the import wizard asks for the edition explicitly.

### Derived values

Derivative fields (skill and save values, proficiency bonus, spell save DC,
Dark Heresy rank, character class and movement) belong to the host, not to the
client: on every save the server runs the plugin's `derive`
(`src/lib/character-derive.ts`) before `writeJsonAtomic`, so a sheet written by
any client is self-consistent. In DH1 `rank` follows career, spent XP and
the chosen paths from `rankChoices`, and `characterClass` is the career; a
sheet without a known career keeps its stored `rank` (legacy or custom). In both
Dark Heresy editions `movement` follows the effective Agility (base + 5 per
advance): `walkHalf` is the Agility Bonus, and its zero row is ½, so the field
can be fractional. JSON and Excel recompute it from the sheet's characteristics,
so an export cannot carry a creation-time snapshot. Carrying capacity is derived too: `carry` follows the SB+TB table
(DH1 Table 7-31, DH2 Table 7-26) and `totalCarriedWeight` is the sum of the
inventory, worn armour and equipped weapons; `carry.notes` is the only
free-text part. The same recomputation runs on save
and at export. Sheets saved under an older
`schemaVersion` are recomputed on read and persist through the startup scan
(again with `.bak` and a history marker). For D&D 5e the same step derives the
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
class levels leave no level for the primary class, two entries of the same
class, `isMulticlass` without classes or with classes but the flag off, and
expertise on a skill without proficiency. More than three attuned items stay a
UI warning: the sheet must not drop the user's rows.

The creation forms use the same bounds in their react-hook-form schemas and also
set `min`/`max`/`step`/`maxLength` on the inputs, so a person sees the limit
while typing and gets a field message before the request. The inline wealth
inputs in DH1 clamp to whole non-negative thrones.

Limits are deliberately generous (long text up to 50 000 characters, arrays up
to 500 items). A legacy sheet that already exceeds a limit remains readable:
`PUT` compares the patched document with the unpatched baseline and rejects only
issues introduced by the patch, so editing an unrelated field still works. A
direct edit of the over-limit field is rejected until it is shortened.

### Gender (schema 5)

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

Normalization maps the labels written by earlier versions (`Мужчина`,
`Мужской`, `Женщина`, `Женский`, `Не указан`, `Не указано`, `Не определено`,
`Male`, `Female`, `Unspecified`, … and the `м`/`ж`/`m`/`f` shorthands) to codes
and is idempotent. An unrecognized non-empty value becomes `unspecified` and the
original text is appended to `notes` as a `[gender migration] пол: …` line, so
no player data is lost.


### Discriminant and editions

`systemId` is the machine identifier of the sheet, taken from the plugin
folders (`dnd5e`, `dh1`, `dh2`). Legacy sheets without it are resolved by the
aliases each plugin declares in `plugin.json#aliases`
(`gameSystem`/`edition`), most specific match first. The human-readable game
name is resolved from the registry/manifests and i18n and is not stored in the
sheet. For compatibility with consumers that are still being migrated,
`gameSystem` remains in v2 data as a legacy mirror; it will be removed once
everything reads the registry.

Dark Heresy editions are separate shapes, with no `edition` field and no fields
of the other edition:

- `dh1`: nine characteristics (no `influence`), `fatigue1st`;
- `dh2`: ten characteristics including `influence`, `fatigue2nd`.

2e-only structures (additive in schema 3, rebuilt by `src/games/dh2/normalize.ts`):

- `aptitudes: { profile, chosen, extra }` — profile is derived from home
  world/background/role; `chosen` resolves background/role choices and
  duplicate replacements (book p. 79). The sheet rebuilds the profile with
  `deriveAptitudes`; legacy sheets without `chosen` keep the deterministic
  fallback.
- `startingChoices: { roleTalent?, skills: string[], talents: string[] }` —
  the player's choices from the starting package ("one of two"); the package
  remains a hint and is entered on the sheet manually. Empty strings mark an
  unchosen slot.
- `psy: { rating, disciplines: string[], powers: string[] }` — only characters
  with the Psyker elite advance have psy rating; purchases go through the
  manual XP journal (`psy-rating`, 200 × new rating, steps 1→10). The
  discipline/power lists are free text from the book.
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
also keeps `type` (`basic`/`advanced`); DH2 removed it in schema 8 because the
second edition has no such split, and its sheet shows one list. The
`characteristic` field is additive: absent on older sheets, where the
characteristic lives in the name (`Логика (Инт)`) and is resolved for display
only; a name with any other short parenthesis stays intact. The array order is
the display order.

Weapons and armour keep `weight` as a free string; DH1 also keeps `price` as
integer thrones. These are separate from inventory rows: `totalCarriedWeight`
counts the inventory plus worn armour and equipped weapons, while the DH1 price
total adds every weapon and armour card to the inventory price.

Both editions also carry `conditions: ConditionEntry[]` (added in schema 4): the
structured list of disorders, defilements, mutations, rudiments, implants and
blessings (`kind`, `name`, optional `severity`/`effect`/`notes`, `source` =
`manual` | `divination` | `legacy`). `implant` and `blessing` were added without
a schema bump: the field is a string, so older sheets open unchanged, and an
unknown kind is kept as-is instead of being dropped. The list is additive and
has no automatic rules. `normalize` keeps it idempotent: DH1 migrates
`mutations[]`, `insanityDetails.disorders` and
`corruptionDetails.defilements` (newline/`;` separated lines) into entries
with `source: "legacy"`, deduplicated by `kind`+`name`; those text fields stay
in the file, while `degree`/`traumaModifier`/`test` are moved to notes by the
v6 migration below. DH2 has no text migration — it gets an empty array. The
states go to both JSON and Excel exports.

Schema 6 (DH1 only) moves the six legacy fields to a notes tab:

- `traits` and `eliteAdvances` (name lists), `insanityDetails.degree`,
  `insanityDetails.traumaModifier`, `corruptionDetails.degree`,
  `corruptionDetails.test`;
- the values are written line by line (`Черты: …`, `Степень безумия: …`) into a
  `noteTabs` entry with the stable id `dh1-legacy` and the title «Наследие»;
- the fields are then removed from the sheet, so the UI, the JSON export and
  the Excel export no longer show them, while the import still accepts old
  files. A second run is a no-op; if the sheet already has ten note tabs, the
  text goes to `notes` so nothing is lost. The workspace inventory
  (`content/dh1/fields.json`) marks these six fields as `missing` with the same
  «Наследие» note, and `psy.testedAgainst` as `partial`: one free-text line
  instead of the paper sheet's nine characteristic cells.

Migration rules (`v0/v1 → v2`):

- `gameSystem: "Dungeons & Dragons"` → `dnd5e`;
- `gameSystem: "Dark Heresy"` + `edition: "2nd"` → `dh2`;
- `"1st"`, `"hybrid"` or no edition → `dh1` (legacy default);
- `edition` is removed;
- a meaningful value of the other edition is not dropped silently: it is
  appended to `notes` as a `[migration v2] …` block and reported by the
  startup scan. Default `influence: 30` and empty `fatigue` values are ignored
  to avoid noise on every legacy sheet.

For Dark Heresy, `divination` and `divinationEffect` store stable IDs, not
sentences:

```json
{
  "schemaVersion": 2,
  "systemId": "dh1",
  "gameSystem": "Dark Heresy",
  "divination": "mutationWithout",
  "divinationEffect": "minorMutation",
  "fatigue1st": { "current": 0 }
}
```

Old files and 2.0 exports contain sentences (`"Mutation without..."`); each
edition maps them to IDs in its own copy (`src/games/dh1/divination-i18n.ts`,
`src/games/dh2/divination-i18n.ts`), which its `normalize.ts`, form and sections
use, so the editions stay independent (D10). Unknown custom values are preserved
and shown as-is. Files with a newer `schemaVersion` are
reported but not rewritten.

### Backups

Import (`POST /api/import`) writes the same per-user and per-party layout through
the regular services; ids, `partyId` and paths are generated by the server, never
taken from the file.

A backup is a copy of the whole data directory (or of the JSON export envelope,
`docs/export-format.md`). Because migrations rewrite files in place, take a copy
before upgrading a production data directory.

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

`party.json` (schema v1) holds:

| Field | Meaning |
| --- | --- |
| `id`, `name`, `description`, `systemId` | Identity of the table. `systemId` is immutable after creation; another edition means another party. |
| `ownerUid` | Owner, server-only. The owner is the single `gm` member in P1. |
| `createdAt`, `updatedAt`, `rev` | Revision of the whole record (`PATCH`, `If-Match`). |
| `grantsRev` | Separate revision of grants and NPCs, so autosaving notes never moves it. |
| `scenesRev` | Revision of scenes and the active scene. Scene writes bump this counter, not `rev`/`updatedAt`: dragging a token must not reorder the table list or break an `If-Match` on renaming the table. Missing in older records and read as `0`. |
| `activeSceneId` | The scene shown on the party display (one per table, `sc_…`). Absent when the display is empty; a dangling id is treated as empty by the display layer. |
| `display` | `{ hash, createdAt, expiresAt }` for the read-only screen link, or absent when the link is not issued. Only the SHA-256 of the 32-byte token is stored, so a copy of `party.json` cannot open the screen; `expiresAt: null` means "until revoked". A broken record is ignored (fail closed). |
| `initiative` | Legacy 0.40 location for the turn tracker; new initiative lives in each scene (`scenes/<id>.json`, D43) and the public payload no longer reads this party field. Kept so old records stay readable; the editor writes the scene copy. |

| `archivedAt`, `archivedBy` | Archive marker: the archive time and the server-only uid of the owner who archived the table (`POST /api/parties/{id}/archive`, cleared by `/restore`). An archived table keeps its directory and is read-only for everyone; `archivedBy` never leaves the server. |
| `members[]` | `{ id, uid, role: gm\|player, displayName, joinedAt }`. `uid` never leaves the server; `displayName` is a snapshot refreshed from the live profile for API responses. |
| `grants[]` | `{ id, memberId, characterId, mode: sheet\|summary, permissions, kind: pc\|npc, active, visibleToPlayers, updatedAt }`. A grant is created by the sheet owner only; a GM cannot grant access to someone else's sheet. At most one `active` grant per member, at most 10 active grants per sheet across all parties. |
| `invite` | `{ hash, createdAt, expiresAt, uses, maxUses }` or `null`. `hash` is `HMAC-SHA256(secret, 'party-invite:' + code)`; the code itself is never written. |
| `settings` | `{ playersSeeRoster, playersSeeOtherCharacters, playersSeeHandouts, playersSeeJournal, defaultGrant: { mode, permissions } }`. Missing fields are read with defaults (`roster: true`, `other characters: false`, `handouts: true`, `journal: true`), so records from older versions stay valid. |

`notes.json` is GM-only and is never read by a player route. `shared.json`
holds notes and handouts with `visibility: 'all' | member ids`; the server
filters before sending. `journal.json` holds sessions; `gmNotes` is removed
from the player payload. Each document carries its own `rev` for `If-Match`,
and each file carries a `rev`/`updatedAt`.

`scenes/<scene-id>.json` is a vector scene (schema v2), not an image: the grid
(`cols`, `rows`, `unit: ft|m`, `size`), a `background`, up to 300 primitives
(geometry `rect|ellipse|polygon|polyline` + surface `role`
`floor|wall|door|water|hazard|decor` + `opacity`, or a `label` point) and up to
64 tokens (`pc|npc|enemy`, size 1/2/3 cells, optional `memberId`/`characterId`,
visibility, `showHp`, `opacity`), plus optional polygon `holes` for merged/
subtracted shapes. Array order is the z-order. Coordinates snap
to half a cell; `visibleToPlayers` (default `false`) gates the read-only
players’ Scenes tab, and the optional `initiative` block (`enabled`, `round`,
`turnTokenId`, `entries`) is this scene’s turn tracker with a 600-point budget
that also covers `holes`. Schema v1 files are migrated on read (floor/water/hazard
contours become polygons, wall/door become polylines) and written back as v2;
a newer schema is left untouched. The file carries its own `rev` for
`If-Match`, `createdAt`/`updatedAt`, never a uid. A scene write is one file
plus the `scenesRev`/`activeSceneId` fields of `party.json`, performed under
`withSheetLock('party:<id>')` with `keepRevision`, so it does not move the
party `rev`. A broken scene file is quarantined as `parties/<party-id>-<scene-id>`;
the display layer filters hidden tokens and `showHp: false` on the server
before the payload leaves, so an editor response and a player response come
from different allowlists.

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
public endpoint answer `404`. If the secret changes, stored hashes still
resolve old links but the token cannot be re-derived; the panel asks for a
reissue.

Limits are checked on the server before a write, count and bytes together:
20 parties per owner, 50 memberships per user, 50 members and 100 grants per
party, 10 active grants per sheet, 100 documents per file (200 sessions in the
journal), 50 000 characters per document body, 2 MiB per notes/shared/journal
file, 20 MiB per party directory, 8 MiB for a party request body, and for
scenes: 50 per table, 300 primitives, 64 tokens, 64 points per contour, 600
points across the scene, opacity 0.05–1, 80 characters per name/label, a grid up to 24×24 (default 24×16, 1 m cells)
cell grid, and 1 MiB per scene file.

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

Restoration is operator tooling, because a party is shared and the deleted
owner cannot decide for the remaining members:

```bash
npm run trash -- list-parties
npm run trash -- restore-party <party-id|directory>
```

`restore-party` validates that the target is a direct child of
`.trash/parties` and that the party id is path-safe (`p_` plus 10 Crockford
characters), refuses to overwrite an existing `parties/<party-id>`, moves the
directory back with the same EXDEV-safe copy/rename, and removes the service
`meta.json`. `rev`, `archivedAt` and every document come back with the
directory; members regain access on their next request. `purge` still covers
accounts only — party trash expires through the normal cleanup.

Deleting an account also cascades into parties (`src/lib/parties/cascade.ts`):
parties owned by the deleted uid move to `.trash/parties` with the
`account_deleted` reason, and the uid's membership and grants are removed from
other owners' parties. Grants of *other* members that point at the deleted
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

| Field | Meaning |
| --- | --- |
| `plugins[id].visibility` | `published` / `test` / `hidden` — who sees the plugin in creation and menus. Matrix: `published` → everyone, `test` → tester+admin, `hidden` → admin. Invalid values are ignored. |
| `plugins[id].enabled` | Whether the plugin is active at all. `false` disappears from creation/menus/demo; existing sheets open **read-only** with a banner, JSON export keeps working (D9). Missing → `true`. |
| `plugins[id].useHostTheme` | `true` — use the core palette and font instead of `ui.theme` on the sheet, `/share` and `/demo`. Missing → `false`. |
| `siteTitle` | Optional header title override (≤80 chars). Empty/absent → built-in brand. |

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
  (documented in `src/lib/storage/fs-atomic.ts`). The file is written as compact JSON
  (no indentation): the schema and fields are unchanged, old pretty-printed
  files are still read, and the user-facing export stays pretty.
- **Backups** — sheets, `user.json`, `index/logins.json` and table files are
  written with `{ backup: true }`: the previous version is copied to
  `<file>.bak` before the rename. There is one copy per file, replaced by the
  next backed-up write; a brand-new file gets none. Sessions, tokens, mail, site settings and the
  rate-limit snapshot are not backed up. Which writer is backed up, and why, is
  the manifest [`src/lib/storage/backup-policy.ts`](../src/lib/storage/backup-policy.ts):
  a test compares it with the real call sites, so a new writer cannot skip the
  decision. A `.bak` that belongs to a sheet is
  removed when the sheet is archived, trashed or deleted — it never outlives the
  file it describes.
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

## Broken sheets and quarantine

A sheet file that cannot be parsed is skipped by the list (one broken file does
not hide the others), and its content is copied to `.quarantine/<uid>/<id>-<timestamp>.json`
before anything can overwrite it. The original stays where it is: the
quarantine copies, it never moves. One line is appended to
`.quarantine/report.jsonl`:

```json
{"at":"2026-12-04T12:00:00.000Z","uid":"…","id":"m3k2-7f3c","file":"users/…/characters/m3k2-7f3c.json","reason":"Unexpected end of JSON input"}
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
toward the account quota).

## Backup and restore

The whole account state is the data directory. Tables live in `parties/`
inside it, so a backup includes them, their documents and their trash; the
archive keeps the `archivedAt` marker and `.trash/parties` entries exactly as
they were on disk. `scripts/dcs-backup.sh` reports the number of tables next
to users and sheets, and `scripts/dcs-restore-test.sh` counts restored tables
and parses every `parties/<id>/party.json` before starting the server, so a
broken table file fails the restore check instead of surfacing at the first
table open.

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
`.session-secret` and `.totp-key` are included, so treat every archive as a
secret. The tar is a point-in-time copy of files, not a transaction across all
files: stop the service (or quiesce writes) when a consistent cross-file
snapshot is required.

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
touched. To restore manually, extract the archive into an empty data directory
and start the app with that `DCS_DATA_DIR`; `index/logins.json` can be deleted
and will be rebuilt.

`scripts/dcs-prod.sh deploy --backup` takes a backup before an upgrade and
stops if the backup fails.

Per-user JSON/Excel exports are a separate feature; see
[export-format.md](export-format.md).

## Legacy data

The project started as a Firebase Studio app. Firebase itself is gone — no SDK,
no `firebase/` directory. Migrating a Firestore export is an **offline**
operation: the former unauthenticated `GET /api/import` endpoint was removed
because it created accounts with a shared default password. Plugins still carry
the converters (`matchesLegacyImport` / `convertLegacyImport`), so the
migration can be re-run as a script — the published one lives in
[`scripts/legacy-migration/`](../scripts/legacy-migration/README.md)
(`dcs-migrate.py` converts a dump, `dcs-migrate-check.py` verifies the result
against `src/lib/types.ts`). It is operator tooling, not part of the running
application; dumps and credentials are never committed
([ADR 0002](adr/0002-legacy-migration-tooling.md)). The original entity schema
is reproduced here for reference.

Firestore paths:

```text
/users/{userId}
/users/{userId}/characterSheets/{characterSheetId}
```

| Entity | Fields |
| --- | --- |
| `UserProfile` | `id`, `username`, `createdAt`, `updatedAt` |
| `CharacterSheet` | `id`, `userId`, `name`, `gameSystem`, `concept`, `notes`, `questLog`, `data` (JSON string with the system-specific sheet), `createdAt`, `updatedAt` |

The prototype used the `google.com` and `password` auth providers and keyed
everything by the Firebase UID. The importer groups rows by the `Document ID`
(`/users/<uid>/characterSheets/<sheetId>`), creates local accounts and converts
each sheet through the owning plugin. It is a legacy path, not part of the
regular user flow; see [api.md](api.md) for its current status.

## Related

- [architecture.md](architecture.md) — auth/session and startup checks
- [admin.md](admin.md) — profile normalization and admin operations
- [`src/lib/storage/data-dir.ts`](../src/lib/storage/data-dir.ts),
  [`src/lib/storage/`](../src/lib/storage),
  [`src/lib/characters/store/`](../src/lib/characters/store),
  [`src/lib/user-schema.ts`](../src/lib/user-schema.ts)
