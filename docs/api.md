---
title: "HTTP API"
description: "HTTP API, OpenAPI/Scalar docs, auth, endpoint map"
---

# HTTP API

The API is served by Next.js route handlers under `src/app/api/`. It uses JSON
over the same origin as the UI and authenticates with a signed HttpOnly cookie.

## Interactive docs

| URL | What it is |
| --- | --- |
| **`/api/docs`** | Scalar reference for the OpenAPI document. |
| **`/api/openapi.json`** | The OpenAPI 3.1 document itself. |
| **`/docs`** | Human-readable engineering documentation (the same `docs/*.md`, rendered by the app). |

The source of truth is [`src/lib/openapi/`](../src/lib/openapi/index.ts) (assembled from domain modules: `common`, `auth`, `characters`, `tables`, `scene`, `display`, `admin`, `transfer`). The Scalar
UI is served by [`src/app/api/docs/route.ts`](../src/app/api/docs/route.ts) and
builds itself in the browser from a pinned bundle vendored in
[`public/vendor/scalar/`](../public/vendor/scalar/README.md)
(`@scalar/api-reference@1.78.0`). It is served from the app's own origin because
the CSP allows scripts only from `'self'`, and the same choice keeps `/api/docs`
working in an air-gapped installation. Update instructions live in the vendor
README.

`tests/unit/openapi.test.ts` validates the document (refs, `operationId`s,
responses) and compares its paths/methods with every `src/app/api/**/route.ts`.
Adding an endpoint without documenting it fails the unit tests.

## Authentication

- `POST /api/auth` (login) and `POST /api/auth/register` set the
  session cookie: `__Host-dcs_session` in production (`dcs_session` is still
  accepted for 14 days after the transition), `<uid>.<exp>.<jti>.<hmac>`,
  `HttpOnly; SameSite=Lax`,
  `Secure` in production, 14 days. `jti` names a server-side session record, so
  logout and credential changes revoke the cookie immediately. Login also
  repeats the profile language in the `dcs_language` cookie when the account has
  one, so a new device renders the first document in that language.
- Send the cookie with every request that touches user data. The browser does
  this automatically for same-origin requests.
- The server resolves the uid from the cookie only; `userId` in a query/body is
  ignored.
- An account that is deleted or blocked has no valid session: requests answer
  `401`.
- `GET /api/auth/session` returns the current profile snapshot and is the
  canonical way for the client to refresh role/block state. The snapshot also
  carries `contactEmail`, `contactEmailVerifiedAt`, `contactEmailStatus`,
  `mailEnabled`/`mailAvailable` and, while mail is enabled, `pendingContactEmail`.

## Endpoints

### System

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | — | Liveness/readiness for Docker, reverse proxies and monitoring. `200` when the data directory is writable and free space on its filesystem is at or above `DCS_MIN_FREE_BYTES` (default 64 MiB); `503` with `status: degraded` when the data directory is missing/read-only or free space is below the threshold (`checks.disk: "low"`). A failed `statfs` is reported as `checks.disk: "error"` with `freeBytes`/`totalBytes: null` and does not fail readiness. The body carries `version`, `uptime`, `timestamp`, `checks.dataDir`, `checks.disk`, `disk.{freeBytes,totalBytes,minFreeBytes}` and process-local cache sizes (`cache.read`/`cache.lists`, entries and maxima). No paths or secrets; `Cache-Control: no-store`. |
| `GET` | `/api/version` | — | Application name, version, commit/branch/build date (from env, otherwise `null`), 7-character `commitShort`, deployment `buildId` and Node runtime. No dependency list. |

`commit`/`branch` on `/api/version` come from `DCS_GIT_COMMIT` /
`DCS_GIT_BRANCH` (or `GIT_COMMIT` / `VERCEL_GIT_COMMIT_SHA` and
`GIT_BRANCH` / `VERCEL_GIT_COMMIT_REF`). When the commit env is absent and the
application runs from a checkout, they are read from the local `.git`: `HEAD` →
`refs/heads/<branch>` (or `packed-refs`, or a detached SHA, or a
`gitdir:`-file of a worktree). `buildDate` comes from `DCS_BUILD_DATE`; without
any source the fields are `null`. `commitShort` is the first 7 characters of `commit`,
lowercased — the form the UI shows in the profile menu (`v0.3.0 · a077aef`);
it is `null` whenever `commit` is.

`buildId` is the identity of the running build, not the package version: in
production it is the Next `deploymentId` (the commit SHA), falling back to
`.next/BUILD_ID`, and in development a random id generated once per server
process. The client compares it with the id it loaded to detect a redeploy (see
[deployment.md](deployment.md)).

The label (`v0.5.1 · a077aef`) is rendered in the profile menu and on `/login`
and `/demo`; `src/components/layout/app-version.tsx` fetches `/api/version` once
per tab and renders nothing if the request fails, so a broken API never produces
a half-empty badge. The full commit, branch and build date live in the tooltip.

The application `version` comes from the root `package.json`
(`APP_VERSION` in [`src/lib/app-info.ts`](../src/lib/app-info.ts)). The OpenAPI
contract version in [`src/lib/openapi/index.ts`](../src/lib/openapi/index.ts)
(`info.version`) is a separate number.

### Authentication

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth` | — | Log in; unknown login and wrong password share one `401` (no account enumeration), blocked → 403, too many attempts → 429. Password length is not checked here. A correct password for an account with a second factor creates no session: the answer is `200 {twoFactorRequired: true, methods}` plus a five-minute `dcs_2fa` challenge cookie, and the session comes from `POST /api/auth/2fa/verify`. A client that sends `totpCode` (6 digits or a backup code) inline still signs in at once, and a wrong code answers `401 totp_invalid`. |
| `POST` | `/api/auth/register` | — | Create an account with a recovery phrase and sign in; password policy 12–128 characters, recovery phrase at least 6 words or 24 characters (max 256). With a privacy policy or terms of use enabled the body must also carry `consent`, `privacyVersion` and `termsVersion`. |
| `POST` | `/api/auth/pre-consent` | — | Export (`action: "export"`) or delete (`action: "delete"`) an account that has not accepted the current policy version, using the password (and TOTP) without issuing a session. |
| `POST` | `/api/auth/exists` | — | Check whether a login is taken (rate limited: 20 / 10 minutes per IP + login). |
| `GET` | `/api/auth/session` | cookie | Current profile snapshot (role, block state, etc.). |
| `GET` | `/api/games` | optional cookie | Games/editions visible to the current role, the site-title override, and a role-independent `demo` list (published editions with the demo flag, at most three). |
| `POST` | `/api/auth/logout` | optional cookie | Revoke the current session and clear the cookie. Body `{ "all": true }` revokes every session of the account («sign out everywhere»). |
| `GET` | `/api/auth/re-auth` | cookie | Current 10-minute sudo window: `{active, expiresAt}`; `Cache-Control: no-store`. The sudo cookie is httpOnly and is not read by page scripts. |
| `POST` | `/api/auth/re-auth` | cookie | Confirm identity for protected settings actions: `{currentPassword, code?}`. Checks the password and, with TOTP, a current or backup code; sets the httpOnly sudo cookie (`__Host-dcs_sudo` in production) and writes `sudoUntil`. `403 invalid_password`/`totp_invalid`, `503 totp_unavailable`, `429` with `Retry-After`; the window is fixed at 10 minutes and is not extended by actions. |
| `DELETE` | `/api/auth/re-auth` | cookie | Lock the sudo window: clears `sudoUntil` for the current session and erases the sudo cookie; the session stays alive. |
| `PUT` | `/api/auth/profile` | cookie | Update own login, display name, password, recovery phrase. Protected changes (password, recovery phrase, an email-login change) accept an active sudo window or, transitionally, `currentPassword`; an email-login change also needs `totpCode` when TOTP is on, while password/phrase fallback keeps the pre-sudo password-only behaviour. Without either the answer is `403 sudo_required`. A new address is stored in `pendingContactEmail` until confirmed; `409 email_unavailable` when it belongs to another account. Credential changes revoke the account's other sessions and clear the sudo window. | Changing the password or the recovery phrase requires `currentPassword`; changing a login where the old or the new login is an email also requires `currentPassword` and, with TOTP enabled, `totpCode`. A new address is stored in `pendingContactEmail` until confirmed; `409 email_unavailable` when it belongs to another account. Credential changes revoke the account's other sessions. |
| `POST` | `/api/auth/profile/delete` | cookie | Delete own account and all sheets; always requires the current password and, with TOTP enabled, a current/backup code. An active sudo window does **not** replace this check. Session and sudo cookies are cleared in the same response. |
| `POST` | `/api/auth/phrase` | cookie | Set own recovery phrase; accepts an active sudo window or, transitionally, `currentPassword` (password-only, as before sudo; `403 sudo_required` without either, `403 invalid_password` for a wrong password). Revokes the account's other sessions and clears sudo. |
| `PUT` | `/api/auth/preferences` | cookie | Save own interface language (`{"language": "en"}` or `"ru"`); written to the profile and repeated in the `dcs_language` cookie. `400 invalid_language` for any other value. |
| `POST` | `/api/auth/2fa/request` | challenge cookie | Send a sign-in code by email (`{"method": "email"}`). Needs the live `dcs_2fa` challenge; answers `401 challenge_required` without it. One send per 60 seconds, five per 15 minutes and five per day per account, twenty per hour per IP (`429` with `Retry-After`); `403 method_unavailable` when email sign-in is off; `503 mail_unavailable` when the channel is down. The response names only the masked address (`a***@example.com`), the expiry and the resend delay. |
| `POST` | `/api/auth/2fa/verify` | challenge cookie | Finish the sign-in with `{"method": "totp"│"email", "code"}`. The uid comes from the challenge cookie, never from the body. Success sets the session cookie and burns the challenge; `401` for a wrong (`totp_invalid`, `email_otp_invalid`) or expired (`email_otp_expired`) code; `429 email_otp_too_many_attempts` after five wrong email codes; ten attempts per 15 minutes per account, thirty per IP. |
| `POST` | `/api/auth/email-otp` | cookie | Enable sign-in codes by email. Accepts an active sudo window or `currentPassword` (+`code` when TOTP is on); needs a verified non-bounced `contactEmail`, no pending address change and a ready mail channel. `409 already_enabled`, `503 mail_unavailable`, `400 contact_unverified`. Other sessions are revoked. |
| `DELETE` | `/api/auth/email-otp` | cookie | Disable sign-in codes by email. Accepts an active sudo window or `currentPassword` (+`code` when TOTP is on); pending codes are revoked, `409 already_disabled`. TOTP and backup codes keep working. |
| `POST` | `/api/auth/totp/setup` | cookie | Start TOTP enrollment; returns the base32 secret, `otpauth://` URI and a locally generated SVG QR (`qrDataUrl`) once. Accepts an active sudo window or, transitionally, `currentPassword` (password-only, as before sudo); `503` only if the installation cannot store a key. |
| `POST` | `/api/auth/totp/enable` | cookie | Confirm the code, enable TOTP and return ten backup codes once. Revokes other sessions. |
| `POST` | `/api/auth/totp/disable` | cookie | Disable TOTP; accepts an active sudo window or `currentPassword`, and always requires a current TOTP/backup code. Revokes other sessions and clears sudo. |
| `POST` | `/api/auth/totp/backup-codes` | cookie | Replace backup codes; accepts an active sudo window or, transitionally, `currentPassword` (password-only, as before sudo). Old codes stop working immediately and sudo is cleared. |
| `POST` | `/api/auth/recover/verify` | — | Check the whole recovery phrase; on success return a single-use token (`{token, expiresAt}`). No session cookie is set. |
| `POST` | `/api/auth/recover/update` | — | Exchange that token for a new password (and optionally a new phrase); the token is burned. |
| `POST` | `/api/auth/recover` | — | Legacy alias of `recover/update`; requires a token. The old `username` + three-words body was removed because words from sheets do not prove account ownership. |
| `POST` | `/api/auth/email/verify/request` | cookie | Send a single-use verification link to `pendingContactEmail` or `contactEmail`. One letter per 60 seconds, five per 15 minutes and five per day per account, twenty per hour per IP; a new request revokes the previous token. `503 mail_disabled` / `mail_unavailable` when the channel is off. |
| `POST` | `/api/auth/email/verify/confirm` | token | Confirm the address with the token from the fragment; burns the token, writes `contactEmailVerifiedAt` and updates the unique email index. No session is created. |
| `POST` | `/api/auth/email/add` | cookie | Add a mail contact without changing the login; accepts an active sudo window or the current password and, when enabled, a two-factor code. Sudo is cleared after success. The address waits in `pendingContactEmail` until confirmed; `409` for an existing contact or an address owned by another account. |
| `POST` | `/api/auth/email/remove` | cookie | Remove the mail contact: clears `contactEmail*`, pending fields, the index, tokens and queued letters. Accepts an active sudo window or the current password and, when enabled, a two-factor code; sudo is cleared. Works even when mail is disabled. |
| `POST` | `/api/auth/recover/email/request` | — | Request a password reset by login or confirmed email. The answer is always the same; 3 requests per hour per identifier hash, 10 per hour per IP. `503 mail_disabled` / `mail_unavailable` when the channel is off. |
| `POST` | `/api/auth/recover/email/confirm` | token | Exchange the single-use 30-minute token for a new password. Removes TOTP and backup codes, revokes every session and recovery/email token, and creates no session. |
| `GET` | `/api/auth/email/status` | — | Public `{enabled, available}` flags for the sign-in page; no addresses or secrets. |

Recovery flow:

1. `POST /api/auth/recover/verify` with `{ username, recoveryPhrase }` →
   `200 { token, expiresAt }`, or `400 { reason: "recovery_failed" }`. Failures
   are indistinguishable (same status, same text, fixed delay) so the response
   cannot be used to enumerate accounts.
2. `POST /api/auth/recover/update` with `{ token, newPassword,
   newRecoveryPhrase }` → `200`; the token is single-use and dies after
   15 minutes. `401 { reason: "invalid_token" }` for a missing, expired or
   already used token.
3. Sign in normally — recovery never creates a session.

Both endpoints are rate limited per IP + login: 5 attempts per 15 minutes, then
`429` with `Retry-After`. Recovery phrases are stored as hashes, so neither a
`user.json` copy nor the API response reveals them. A new phrase must contain at
least 6 words or 24 characters (max 256); existing shorter phrases keep working
for sign-in and recovery, because the policy applies only when a phrase is set.

Account quotas: each account may hold at most 100 character sheets and 50 MiB
under `users/<uid>/` (including `history/`). Creating a sheet or growing past
the limit answers `409 { reason: "quota_exceeded", limit: "sheets" | "bytes" }`.
Accounts already over a limit keep read/save-without-growth access.

### Characters

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/characters` | cookie | List the current user's sheets; `?view=summary` returns cards (`id`, `name`, `systemId`, `updatedAt`, and a localized `cardSummary` from the plugin `CardSummary` slot) without the sheet body. Without the parameter each sheet carries the server-owned `rev`. The order follows `PUT /api/characters/order`, otherwise the most recently modified sheet comes first. Summary `ETag` includes the request language (`dcs_language` cookie, then `Accept-Language`) and the response carries `Vary: Cookie, Accept-Language`. |
| `POST` | `/api/characters` | cookie | Create a sheet; the server assigns `id`/`userId`, fills missing fields from the edition defaults and validates the payload by the edition schema. |
| `PUT` | `/api/characters/order` | cookie | Save the dashboard order: `{ "order": ["id", …] }` (≤500). Unknown ids are ignored, omitted sheets go last; stored in `user.json#characterOrder`. |
| `GET` | `/api/characters/{id}` | cookie | One stored sheet, including `rev` (a sheet written by the current version always carries it; a file without `rev` reads as `0`). `ETag` hashes the body without `rev`; a matching `If-None-Match` answers `304`. `Cache-Control: private, no-cache`. |
| `PUT` | `/api/characters/{id}` | cookie | Partial update; optional `__page`/`__seq` tokens drop late writes. `If-Match: "<rev>"` is **required**; a missing header answers `428 if_match_required`. It is compared with the sheet under the per-sheet lock: a mismatch answers `409 rev_mismatch` with the current `rev` and sheet and writes nothing. The response returns the stored sheet with the new `rev`. |
| `DELETE` | `/api/characters/{id}` | cookie | Move an active or archived sheet to the trash for 14 days; idempotent, permanent removal is `DELETE /api/characters/trash/{id}`. |
| `GET` | `/api/characters/{id}/share` | cookie | Status of the read-only link, without the token (`active`, `createdAt`, `expiresAt`, `includeHistory`, `permissions`). |
| `POST` | `/api/characters/{id}/share` | cookie | Create or rotate the read-only link. Body `{ "expiresInDays": 7/30/90/null, "includeHistory": false, "permissions": { "notes": true, "sheetNotes": true, "backstory": true, "quests": true } }`; the token is returned once and only its hash is stored. `includeHistory` is opt-in and defaults to `false`; omitted permission keys default to `true`. |
| `PATCH` | `/api/characters/{id}/share` | cookie | Update the active link without rotating the token: body `{ "permissions"?: {...}, "includeHistory"?: boolean }`, at least one field. Omitted permission keys keep their current values. `404 share_not_found` when no link is active. |
| `DELETE` | `/api/characters/{id}/share` | cookie | Revoke the link; idempotent. |
| `GET` | `/api/characters/{id}/history` | cookie | Change-history sessions, newest first (`limit`, `before` cursor). |
| `GET` | `/api/characters/{id}/parties` | cookie | Owner-only list of parties where the sheet has a grant (name, description, edition, role, `archivedAt`). `active`/`activeCount` are an internal marker (one active PC grant per member); `limit` is the maximum number of tables one sheet can be attached to. The GM of a party does not receive this list. |
| `DELETE` | `/api/characters/{id}/history` | cookie | Clear the change log; the sheet is untouched. |
| `POST` | `/api/characters/{id}/archive` | cookie | Move the sheet to the archive and revoke its share link; archived sheets leave the active list and do not count toward the limit. |
| `DELETE` | `/api/characters/{id}/archive` | cookie | Restore the sheet from the archive; the limit is checked again (`409 quota_exceeded`). |
| `POST` | `/api/characters/{id}/restore` | cookie | Restore a sheet from the trash within the 14-day window; an expired entry answers `404` (`409 quota_exceeded` when full). |
| `GET` | `/api/characters/archive` | cookie | Archive and trash summaries for `/archive` (`archive`, `trash`, `retentionDays`), each with `archivedAt` or `deletedAt`/`expiresAt` and a localized `cardSummary` from the plugin `CardSummary` slot for the request language; expired trash entries are cleaned lazily at most once an hour. |
| `DELETE` | `/api/characters/archive` | cookie | Move every archived sheet to the trash for 14 days, keeping histories; the trash is cleared separately. |
| `GET` | `/api/characters/trash` | cookie | Trash summaries (`trash`, `retentionDays`). |
| `DELETE` | `/api/characters/trash` | cookie | Purge the trash permanently without waiting for the retention period. |
| `DELETE` | `/api/characters/trash/{id}` | cookie | Purge one trashed sheet; `404` when it is gone or expired. |

An archived sheet leaves the active list and does not count toward the sheet
limit; restoring from the archive re-checks the limit. Deleted sheets stay in
`trash/` for 14 days (`deletedAt`/`expiresAt`), and `/archive` shows both tabs.
Account deletion keeps a shadow copy under
`data/.trash/users/<uid>-<timestamp>/` for the same 14 days. Storage details:
[data-storage.md](data-storage.md) § Archive and trash.

`{id}` must match `^[A-Za-z0-9_-]{1,64}$`; any other value (for example
`..%2Fuser`) is rejected with `400` before the file system is touched. See
[security.md](security.md) § Invariants.

`GET /api/characters` and `GET /api/characters/{id}` send an `ETag` and
`Cache-Control: private, no-cache`. A repeated GET with a matching
`If-None-Match` answers `304` without a body, so the dashboard does not
re-download an unchanged list and the sheet page does not re-download an
unchanged sheet. The full response is the default; `?view=summary` is additive
and returns one card per sheet, without the sheet body: `cardSummary` is built
by the plugin slot from the raw sheet (no normalize/heal) and depends on the
request language, so the language is part of the summary `ETag` and the
response carries `Vary: Cookie, Accept-Language`; a different language gets a
new `200`, not a `304` with the old subtitle. HTML and `/share/*` keep
`no-store`, and the sub-paths of a sheet (`/history`, `/share`, `/archive`,
`/restore`) stay `no-store` too.

`rev` is the server-owned content revision of a sheet: an integer starting at
`0` before the first write and incremented by one on every accepted write. Request
bodies may not set it (it is dropped like `id`/`userId`), it is not exported and
is ignored on import. The single-sheet `ETag` deliberately hashes the body
**without** `rev`, so a manual file edit or a restore from a backup changes the
validator even when the counter did not move.

### Write conflicts

`PUT /api/characters/{id}` requires an `If-Match` header with the revision the
patch is based on, as a quoted integer (`If-Match: "7"`); `*` means "any existing
sheet". The comparison runs under the per-sheet lock against the file on disk:

- match → the patch is applied, `rev` grows by one, history gets the diff;
- mismatch → `409 { "success": false, "reason": "rev_mismatch", "rev": <current>,
  "character": { … } }`; nothing is written and no history revision is added;
- missing header → `428 { "success": false, "reason": "if_match_required" }`;
- malformed header → `400 invalid_if_match`.

`If-Match` also accepts a comma-separated list of quoted revisions
(`If-Match: "7", "8"`): the write proceeds when the current revision is one of
the listed tags, otherwise `409 rev_mismatch`. This list rule is the same for
sheets, grants, documents (`notes`/`shared`/`journal`), scenes and the layout
`scenesRev`; `*` must stand alone, and the list is compared under the same lock
as a single tag. Missing and malformed headers keep `428 if_match_required` and
`400 invalid_if_match` on every resource that requires `If-Match`.

The conflict response carries the current sheet, so a client can re-read it and
retry its partial patch without another request. `409` is not a transient error:
it must not be retried like a `5xx`.

Request bodies for sheets are validated against the edition schema
(`src/games/<id>/schema.ts`): server-owned fields (`id`, `userId`, `systemId`)
and fields the schema does not declare are ignored, an invalid structure answers
`400 { reason: "invalid_payload", issues: [...] }`, and a body larger than
**1 MiB** answers `413 { reason: "payload_too_large" }`.

The OpenAPI document is built from those same schemas: every registered plugin
contributes `Sheet_<systemId>` (the stored document) and
`SheetInput_<systemId>` (what a request may contain), and `Character` is
`anyOf` over the editions. `CharacterInput` therefore does not pretend that
edition fields are required — `POST { "systemId": "dnd5e", "name": "…" }` is
accepted and the rest is filled from the edition defaults.
`tests/unit/openapi.test.ts` compiles the published schemas with a JSON Schema
2020-12 validator and checks that every plugin's demo sheet passes and that
`CharacterInput` accepts a partial body.

A share link is a bearer token for read-only viewing: anyone with
`/share/<token>` can open the sheet without a session, so treat the URL as
sensitive. The token is 16 Crockford characters in four groups (19 characters with
hyphens, 80 bits), shown once by
`POST`; `GET` cannot recover it. One active link exists per sheet, the default
lifetime is 30 days, and revocation, expiry, a blocked/deleted owner or a deleted
sheet make it invalid. The base sheet is always visible; the owner can switch
off notes, inline sheet notes, backstory and the quest journal per link, and
`PATCH` changes those settings without invalidating an already sent URL. A
denied section is removed from the guest payload, not merely hidden in CSS.
`includeHistory` is opt-in per link and defaults to `false`; when set, the guest
page shows the bounded, sanitized history filtered by the same permissions.
Link management always uses the owner's session; the public page itself is not
part of the JSON API.

### Parties

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/parties` | cookie | My parties (active by default, `?archived=1` for archived). Each entry carries the caller's role, counts and `lastSessionAt` (latest journal date, or `null`), never uid. |
| `POST` | `/api/parties` | cookie | Create a party (name, `systemId`, optional description/settings) and return a fresh invite code once. The edition is checked against module access; limits are 20 owned parties and 50 memberships. |
| `GET` | `/api/parties/{id}` | cookie | Party card, member list, grants (`self` marks the caller) and `settings`. Members only (no membership → `404`); a player sees the roster only with `playersSeeRoster` and only their own grants. |
| `PATCH` | `/api/parties/{id}` | cookie | GM only: name, description or `settings` (`playersSeeRoster`, `playersSeeOtherCharacters`, `playersSeeHandouts`, `playersSeeJournal`, `defaultGrant`). Missing settings fields keep their defaults, so older clients stay valid; unknown or non-boolean values answer `400 invalid_settings`. `systemId` is immutable (`400 system_immutable`); archived parties are read-only. |
| `DELETE` | `/api/parties/{id}` | cookie | Owner only: move the whole party to `.trash/parties` for 14 days; members lose access immediately. |
| `POST` | `/api/parties/{id}/archive` | cookie | Owner-GM only: archive the party (`archivedAt`). Members keep read access; writes answer `403 party_archived`. Already archived → `409 party_already_archived`. |
| `POST` | `/api/parties/{id}/restore` | cookie | Owner-GM only: clear `archivedAt`/`archivedBy`; grants, notes and invites stay intact. Active party → `409 party_not_archived`. |
| `GET` | `/api/parties/trash` | cookie | Owner only: deleted parties from `.trash/parties` (up to 14 days), with `deletedAt`/`expiresAt`, plus `systemId`, `memberCount` and `grantCount` read from the trashed `party.json` for the reused `PartyCard`. Other owners' entries are not returned. |
| `DELETE` | `/api/parties/trash` | cookie | Owner only: purge every trashed party of the caller permanently, without waiting for the retention period; foreign entries stay untouched. |
| `DELETE` | `/api/parties/trash/{id}` | cookie | Owner only: purge one trashed party immediately; a foreign, expired or already removed id answers `404`. |
| `POST` | `/api/parties/trash/{id}/restore` | cookie | Owner only: move the trashed party back to `data/parties/{id}` and remove its trash metadata. `409 party_exists` if the id is taken; expired/foreign → `404`. |
| `DELETE` | `/api/parties/archive` | cookie | Move every archived party owned by the caller to the 14-day trash; active parties, foreign parties and archived parties where the caller is only a player stay in place. |
| `POST` | `/api/parties/{id}/invite` | cookie | GM only: issue or rotate the common invite code. Optional `{days, maxUses}`; empty body uses 7 days / 50 uses. Archived → `403 party_archived`. |
| `GET` | `/api/parties/{id}/invite` | cookie | GM only: invite status (`active`, `expiresAt`, `uses`, `maxUses`). The common code is derived from the party id, issue time and invite key, so an active code comes back as `{displayable: true, code}`; when the stored hash does not match the re-derived code (for example the invite key changed), the status answers `displayable: false` without `code` and the GM reissues it. A non-derived old random code does not join. Still readable while archived. |
| `POST` | `/api/parties/{id}/invites` | cookie | GM only: create a named one-time invite `{label, days?, maxUses?}`. Defaults: 1 use, 7 days; label 1–40 characters; at most 20 active named invites (`409 invite_limit`). The code is returned once; the file stores only its HMAC. Archived → `403 party_archived`. |
| `GET` | `/api/parties/{id}/invites` | cookie | GM only: named invites with `status: pending\|accepted\|expired\|revoked`, `uses`, `maxUses` and timestamps; never the code. |
| `DELETE` | `/api/parties/{id}/invites/{inviteId}` | cookie | GM only: revoke a named invite; already joined members keep access. Archived → `403 party_archived`. |
| `DELETE` | `/api/parties/{id}/invite` | cookie | GM only: revoke the code; members keep access. Archived → `403 party_archived` (the status read stays allowed). |
| `PUT` | `/api/parties/{id}/grants` | cookie | Player only: replace own PC grants with a full list. Requires `If-Match: <grantsRev>` (`428` without it, `409 grants_conflict` on a mismatch). A sheet can be attached to at most 10 tables (`409 grant_limit`); which grant is marked active is internal and not shown in the UI. |
| `PUT` | `/api/parties/{id}/npcs` | cookie | Owner-GM only: replace own NPC grants with a full list (`kind: npc`). Each entry may set `mode`, `permissions` and `visibleToPlayers` (default `true`); hidden NPCs stay in the GM roster and disappear for players. Same `If-Match`/`409` contract as `/grants`; player grants are not touched. |
| `GET` | `/api/parties/{id}/notes` | cookie | GM only: notes from `notes.json`; `body` is Markdown stored as written (rendered by the client). Players never receive them (`403 gm_required`). |
| `POST` | `/api/parties/{id}/notes` | cookie | GM only: create a note. Limits: 100 documents, 50 000 characters per body, 2 MiB per file. |
| `PUT` | `/api/parties/{id}/notes/{docId}` | cookie | GM only: update a note; requires `If-Match: <doc.rev>` (`409 rev_mismatch` on mismatch). |
| `DELETE` | `/api/parties/{id}/notes/{docId}` | cookie | GM only: delete a note. |
| `GET` | `/api/parties/{id}/shared` | cookie | Members: shared notes/handouts filtered by `visibility` (`all` or the caller's member id); `body` is Markdown. The player response omits `visibility` entirely (it only receives documents it may read), while the GM response keeps the audience. A player gets `403 handouts_disabled` when `settings.playersSeeHandouts` is off. |
| `POST` | `/api/parties/{id}/shared` | cookie | GM only: create a shared note/handout; `visibility` lists existing member ids. |
| `PUT` | `/api/parties/{id}/shared/{docId}` | cookie | GM only: update a shared document (`If-Match` with its `rev`); visibility can change without rotating the id. |
| `DELETE` | `/api/parties/{id}/shared/{docId}` | cookie | GM only: delete a shared document. |
| `GET` | `/api/parties/{id}/journal` | cookie | Members: sessions; the GM gets `gmNotes`, a player gets the same session without that key. A player gets `403 journal_disabled` when `settings.playersSeeJournal` is off. |
| `POST` | `/api/parties/{id}/journal` | cookie | GM only: create a session (200 per file, 2 MiB, 50 000 characters per text field). |
| `PUT` | `/api/parties/{id}/journal/{sessionId}` | cookie | GM only: update a session; requires `If-Match: <session.rev>`. |
| `DELETE` | `/api/parties/{id}/journal/{sessionId}` | cookie | GM only: delete a session. |
| `GET` | `/api/parties/{id}/scenes` | cookie | GM only: scene summaries in the saved `sceneOrder` (creation time for the rest), including `visibleToPlayers`, `texture` and their `chapterId`/`locationId`, plus the `chapters`/`locations` tree (each location carries its `cols`/`rows` canvas), `activeSceneId` and `scenesRev`. A broken layout reference fails closed (`409 broken_reference`); a broken scene file is quarantined and skipped, a newer schema is left untouched. Readable on an archived table. |
| `POST` | `/api/parties/{id}/scenes` | cookie | GM only: create a vector scene (`name`, optional `grid`, `background`, `texture`). Defaults are a 24×16 grid of 1 m cells with the `stone-dark` background and `texture: "off"`; an explicit `texture` must be `off | soft | strong` (otherwise `400 invalid_payload`); `grid` accepts any valid size 4–24 per side (presets 24×16, 24×24, 16×12) and is checked against the location canvas only when the scene is placed. The first scene becomes active. Portals are not accepted here (`400 invalid_payload`): place the scene in a location and set them with PATCH. Limits: 200 scenes, 300 primitives, 64 tokens, 20 portals, 64 points per polygon/polyline, 256 segments and 32 contours per `path`, 600 points per scene (`arc` = 1; `path` = anchors + 2×A segments, `C` control points are not counted), 1 MiB per file. |
| `PUT` | `/api/parties/{id}/scenes/order` | cookie | GM only: save the drag-and-drop order. `ids` must list every scene exactly once (`409 rev_mismatch` for a stale set); bumps `scenesRev`. |
| `GET` | `/api/parties/{id}/scenes/{sceneId}` | cookie | GM only: the full scene (schema v12: `arc`, `path` contours L/C/A and `fillRule`, optional `groupId` on primitives and — since v10 — tokens, optional affine `matrix` on shapes and labels, optional `width` 0.1–2 on every shape since v11, explicit `wallMode` on a closed wall since v12, and the required `texture` `off | soft | strong`) for the editor and GM run screen, including hidden tokens and `portals` (GM-only; the display payload is a separate server-side allowlist and never reuses this response; it never carries a token `groupId`, while a primitive `groupId` is forwarded as before). A token `groupId` (`grp_` + 10 Crockford, shared with `SceneGroupId`) marks a flat, homogeneous token group: it affects selection and common move only, while HP, initiative, `visible`/`showHp`, `manualVitals`, sheet links and PC-sheet uniqueness stay per-token; the same `groupId` may not appear on both primitives and tokens (`400 invalid_payload`), and an invalid token group id is `400` (`token.groupId is invalid`). Tokens may carry `manualVitals` `{ current, max }` — integers with `current` 0–9999, `max` 1–9999 and `current <= max`; it is the manual HP band of a token without a linked sheet (`showHp: true`, no `characterId`; sheet vitals win). Primitives: `polygon` may carry `holes` (up to 64 inner rings of 3–64 snapped points, rendered evenodd; the outer ring needs at least 3 points) and non-polygons reject `holes` (`400 invalid_payload`). Since v11 `width` 0.1–2 (default 0.24; a door without `width` draws 0.2) is accepted on every shape — `rect`, `ellipse`, `polygon`, `polyline`, open or closed `arc` and any `path`; a `label` never stores it, and out-of-range or wrong-type values answer `400 invalid_payload` (`…width must be 0.1…2`). Since v12 a closed `role: 'wall'` also carries `wallMode: 'line' | 'area'`; missing on a closed wall means `area`, open walls and non-walls reject it, and the same value is preserved through the renderers, templates, export and import. |
| `PATCH` | `/api/parties/{id}/scenes/{sceneId}` | cookie | GM only: partial scene update; requires `If-Match: <scene.rev>` (`409 rev_mismatch` with the current revision). Omitted fields keep their values, `primitives`/`tokens`/`portals` replace the whole list (a `polygon` has at least 3 points and may carry `holes`; every shape may carry `width` 0.1–2 since v11 and a closed wall a `wallMode` since v12; tokens may carry `manualVitals` `{ current, max }` — integers, `current <= max`), `visibleToPlayers` toggles the players’ tab, `texture` (`off | soft | strong`, an unknown value answers `400 invalid_payload`) sets the surface texture and bumps `rev`/`ETag`, `initiative` replaces this scene’s turn tracker (`enabled`, `round`, `turnTokenId`, `entries`), and the merged scene is validated as a whole (strict v12 geometry, `width` and `wallMode`, 600-point budget; closed paths as boolean operands; an explicit `v` other than 12 — including `v: 11`, `v: 10`, `v: 9`, `v: 8` and `v: 7` — answers `400`, as does the v6 `path` form `points`/`closed`; `arc` and `path` geometry is exact/off-grid, other shapes stay on the 0.5 grid even under a matrix; token `x`/`y` use a 0.25 grid — quarter-cell values are accepted since D94 and legacy 0.5 values remain valid, while wall clearance is an editor/GM-RUN placement rule, not a schema error, so existing on-wall tokens load and save and are covered by the wall in cinematic views). `tokens` may carry an optional `groupId` (`grp_` + 10 Crockford): flat, homogeneous token groups, selected and moved together while HP, initiative, `visible`/`showHp`, PC-sheet uniqueness and the token stack stay per-token; a `groupId` shared by primitives and tokens, an invalid primitive/token group id, or a `matrix` on a token answers `400 invalid_payload`. A singleton token group is syntactically valid (the editor prunes it). `primitives` may carry an optional affine `matrix` on shapes and labels: 6 finite numbers, `|det| >= 1e-6`, singular values 0.01–100, `|e|,|f| <= 10000`, `det < 0` allowed; an explicit identity is normalized away. The world image of a shape with an active matrix (its world AABB; for a `label`, only the anchor point) must stay inside `[0, cols] × [0, rows]` within `1e-4`; an image outside the canvas answers `400 invalid_payload`, and `lenientGeometry` does not relax this check or the matrix rules. `matrix` on a token, portal, the scene itself or the PATCH body answers `400 invalid_payload`; `texture` is a scene field only, so `texture` on a primitive, token or portal also answers `400 invalid_payload`. If `grid` changes on a scene placed in a location, the server auto-fits the layout atomically (D72): it may grow the location canvas up to 150 (or its current legacy side) and relocate overlapping scenes; when no room exists it answers `409 layout_conflict` with `code: resize_no_space` (other layout codes: `scene_out_of_canvas`, `placement_overlap`). `portals` are allowed only on a location scene and each `targetSceneId` must exist, differ from the scene and be in the same location — otherwise `409 layout_conflict` with `code` (`portal_on_non_location`, `portal_target_self`, `portal_target_unknown`, `portal_target_mismatch`). Parent (`chapterId`/`locationId`) changes only through `PUT /scenes/{sceneId}/placement`. |
| `DELETE` | `/api/parties/{id}/scenes/{sceneId}` | cookie | GM only: delete a scene; incoming portals from the other scenes of its location are removed in the same operation. Removing the active one moves the display to the oldest remaining scene, or clears it. |
| `GET` | `/api/parties/{id}/display/visible` | cookie | Any member: the shared screen path while the GM keeps the link active (revoked/expired/archived/blocked owner → `active: false`). Used by the players’ Scenes tab; managing the link stays GM-only. |
| `GET` | `/api/parties/{id}/scenes/visible` | cookie | Any member: the players’ read-only Scenes gallery — a flat list of scenes with `visibleToPlayers: true` (no chapters, D13), with shape counts and `activeSceneId` when the on-screen scene is opened to players (`null` otherwise), plus `locations` — locations with `visibleToPlayers: true` (party v5; composite maps of all their scenes). Player views never show tokens and never count them. This is not the GM list. |
| `GET` | `/api/parties/{id}/scenes/visible/{sceneId}` | cookie | Any member: the public allowlist view of one opened scene with an empty `tokens` list (player views never show tokens; no uids/notes/full sheets; primitive `groupId` is forwarded as before). A scene of an open location is available even when its own `visibleToPlayers` is false, so a click on the composite map opens it. Unopened, unknown or foreign scenes answer the same `404`. |
| `GET` | `/api/parties/{id}/locations/visible/{locationId}` | cookie | Any member: composite map of a location with `visibleToPlayers: true` — all its scenes (including scenes hidden individually) as primitives and placements on the location canvas; tokens, portals, initiative and uids are never included. Hidden, unknown or foreign locations answer the same `404`. |
| `PUT` | `/api/parties/{id}/active-scene` | cookie | GM only: set `{sceneId}` (or `null`) and bump `scenesRev`; the party `rev`/`updatedAt` do not move, so scene switching does not reorder the table list or break an unrelated `If-Match`. |
| `POST` | `/api/parties/{id}/chapters` | cookie | GM only: create a chapter (`name`, optional `order`); requires `If-Match: <scenesRev>`, bumps `scenesRev`. Limit 50 chapters. |
| `PUT` | `/api/parties/{id}/chapters/order` | cookie | GM only: reorder chapters; `ids` lists every chapter once; requires `If-Match: <scenesRev>`, bumps `scenesRev`. |
| `PATCH` | `/api/parties/{id}/chapters/{chapterId}` | cookie | GM only: rename a chapter; requires `If-Match: <scenesRev>`, bumps `scenesRev`. |
| `DELETE` | `/api/parties/{id}/chapters/{chapterId}` | cookie | GM only: delete an empty chapter (no locations and no single scenes); requires `If-Match: <scenesRev>`; otherwise `409 chapter_not_empty`. |
| `POST` | `/api/parties/{id}/locations` | cookie | GM only: create a location in a chapter (`chapterId`, `name`, optional `cols`/`rows` canvas, shared `grid.unit`/`grid.size`, `background` and `visibleToPlayers` (boolean, default false; party v5); defaults 1 m, `stone-dark` and a 48×32 canvas; presets 48×32, 72×48; `cols`/`rows` are integers 8–480, an invalid value answers `400 invalid_payload` (the editor offers custom 8–150 per side; 8–480 remains the API/import limit, D71)); requires `If-Match: <scenesRev>`, bumps `scenesRev`. Limit 30 locations. |
| `PUT` | `/api/parties/{id}/locations/order` | cookie | GM only: reorder locations; `ids` lists every location once; requires `If-Match: <scenesRev>`, bumps `scenesRev`. |
| `PATCH` | `/api/parties/{id}/locations/{locationId}` | cookie | GM only: rename a location and/or change its canvas (`cols`/`rows`), shared grid, background and `visibleToPlayers` (party v5; default false); requires `If-Match: <scenesRev>`. Changing grid/background while scenes are placed requires `applyToScenes: true` (otherwise `409 layout_conflict`); the scenes are rewritten synchronously and their portals are preserved. Resizing the canvas never rewrites scenes and needs no `applyToScenes`; shrinking it below a placed scene answers `409 layout_conflict` with `code: scene_out_of_canvas`. Bumps `scenesRev`. |
| `DELETE` | `/api/parties/{id}/locations/{locationId}` | cookie | GM only: delete a location; its scenes become single scenes in its chapter (`chapterId` set, `locationId` cleared; D14) and lose their portals; requires `If-Match: <scenesRev>`. Bumps `scenesRev` and returns `detachedSceneIds`. |
| `PUT` | `/api/parties/{id}/scenes/{sceneId}/placement` | cookie | GM only: `{kind: 'chapter', chapterId}`, `{kind: 'location', locationId, x, y}` or `{kind: 'none'}`; requires `If-Match: <scenesRev>`, bumps `scenesRev`. A location placement checks the shared grid/background, that the scene fits the canvas (`x + scene.grid.cols <= location.cols`, `y + scene.grid.rows <= location.rows`; otherwise `409 layout_conflict` with `code: scene_out_of_canvas`) and that scene rectangles do not overlap (`placement_overlap`). Leaving a location removes the scene's own portals and incoming portals from its old location neighbours; moving within the same location keeps them. |
| `GET` | `/api/parties/{id}/display` | cookie | GM only: link status (`active`, `state`, `createdAt`, `expiresAt`) plus `displayable`, `token` and `path` when the instance secret can re-derive the link. `state` names why the screen is down: `none`, `expired`, `archived`, `blocked`, or `stale` (the stored hash no longer matches the re-derived token: the existing link still resolves by hash, but the address cannot be re-derived and the GM reissues). `active` is true only for `active`/`stale`. The token is HMAC-derived from the party id and issue time; only its SHA-256 is stored. Readable on an archived table: `active: false`, `state: "archived"`, the hash is kept for restore. |
| `POST` | `/api/parties/{id}/display` | cookie | GM only: issue or rotate the display link. A new issue time changes the derived token and replaces the previous hash, so the old address stops working immediately (one link per table); the token and `path` are returned. Optional `{days: 1…365 \| null}`, default `null` = until revoked. Archived → `403 party_archived`. |
| `DELETE` | `/api/parties/{id}/display` | cookie | GM only: revoke the link (idempotent); the screen answers `404` from the next request. Archived → `403 party_archived`. |
| `GET` | `/api/parties/{id}/display-view` | cookie | GM only: current in-memory TV-view override for the run session (`flat`, `skew`, `diorama` or `null` when the TV decides). Archived → `403 party_archived`. |
| `PUT` | `/api/parties/{id}/display-view` | cookie | GM only: push a TV view for the run session (`{view: "flat" \| "skew" \| "diorama" \| null}`; `null` = As on TV). The value is in-memory only (TTL 12 h, cleared by restart), never written to table data; it reaches the TV in the display payload `view` and its ETag on the next poll. Invalid value → `400 invalid_payload`; archived → `403 party_archived`. |
| `GET` | `/api/display/{token}` | none | Public bearer endpoint for the TV screen. Allowlist payload: party name/edition/last session, active scene without hidden tokens, PC cards for every PC grant of the table (not only the active sheet; one card per `memberId`+`characterId`) with `partySummary` vitals (the vital declared as `healthVitalId` is marked `isHealth` and feeds the HP bar/ring); linked PC tokens with `showHp: true` use the same summary, visible NPC/enemy summaries only with `showHp: true` and a players-visible grant, condition badges with the plugin’s free-text `title`, initiative rows of visible tokens of the active scene when its per-scene tracker is enabled, and `view` (the GM override for the TV view or `null`). Scene `texture` and primitives are forwarded as stored, so the required `texture`, an optional `matrix` on a shape or label, a per-shape `width` (v11) and `wallMode` (v12) reach the TV/player payload and its `ETag` automatically (changing `texture` or a `width` changes the payload and the `ETag`); the allowlist itself is not extended, and default widths keep the previous TV/player output. Token `groupId` (v10) is GM-only and is not part of the allowlist: the payload builds each token field-by-field and never includes it, hidden tokens are filtered individually, and a primitive `groupId` is forwarded as before; a token group never alters the forwarded token fields, and the `ETag` is a hash of the body. `ETag` is computed over the body, so polling answers `304` while nothing changed; unknown/revoked/expired/archived/blocked all answer the same `404`. Rate limited per IP; `no-store`, `noindex`, `no-referrer`. |
| `GET` | `/api/display/{token}/events` | none | Public bearer SSE invalidation stream for the TV screen. `text/event-stream` with `retry: 3000`; events `ready`, `changed`, `ping` and `gone` carry `data: {}` and never a payload. The token is checked at open and rechecked on heartbeat and `party` events; unknown/revoked/expired/archived/blocked links answer the same `404` as the payload endpoint. Opening is rate limited per IP (30/minute) and concurrent streams are capped at 4 per token, 16 per IP and 200 per process; an over-limit open answers `429`, after which the screen stays on its GET polling fallback. |
| `GET` | `/api/parties/{id}/characters` | cookie | Roster cards without full sheets; players see their own grants and visible NPCs, plus other players' cards as `summary` when `playersSeeRoster` and `playersSeeOtherCharacters` are both on. |
| `GET` | `/api/parties/{id}/characters/{memberId}/{characterId}` | cookie | Read-only sheet through a grant, sanitized by its permissions; `mode: summary` answers `403 summary_only`. A player opens only their own sheet: any other grant (another player’s PC or a players-visible NPC) answers `403 summary_only` and stays a card in the roster; the GM reads grantees’ sheets by grant. |
| `POST` | `/api/parties/{id}/leave` | cookie | Player only: leave the party; membership and that member's grants are removed, sheets stay with their owner (`403 owner_cannot_leave` for the GM). Works on an archived table. |
| `DELETE` | `/api/parties/{id}/members/{memberId}` | cookie | Owner-GM only: remove a player with the same effect; the GM cannot be removed (`403 cannot_remove_gm`), a foreign member or a non-member answers `404`. |
| `GET` | `/api/parties/join` | cookie | Read-only preview for `/join/<code>` (`?code=`): name, description (when non-empty), edition, join-time default access and `alreadyMember`; the code is not consumed and no membership is created. Unknown/expired/exhausted codes share one `404 not_found`. Rate limited (10/minute per IP + uid). |
| `POST` | `/api/parties/join` | cookie | Join a party by an invite code (`{code}`), common or named. Case, dashes and O/I/L are normalized. Unknown, expired and exhausted codes share one `404 not_found`; an existing member gets `200 {alreadyMember: true}` without consuming the code again. Rate limited (10/minute per IP + uid). |

Common invite codes are stored only as `HMAC-SHA256(secret, 'party-invite:' + code)`
and are recovered from the party id and issue time, so the active code can be
shown again without storing the secret; named invites keep only the HMAC and
show the code once. The secret is `DCS_INVITE_KEY` or a derivative of the
session secret. The code is sent in the body, never in a URL, and only `POST`
mutates membership.

Archive is a marker on the party record, not the trash. `POST
/api/parties/{id}/archive` (owner-GM) sets `archivedAt` and the server-only
`archivedBy`; `POST /api/parties/{id}/restore` clears both. A repeated archive
answers `409 party_already_archived`, a restore of an active party answers
`409 party_not_archived`. Members keep reading an archived party (list with
`?archived=1`, card, roster and the read-only sheet through a grant), while
every write answers `403 party_archived`: card `PATCH`, invitation issuance and
revocation, `PUT /grants`, and the notes/handouts/journal mutations; joining by
invite code is refused too, and the invite becomes usable again after restore.
`archivedBy` holds the owner uid and never leaves the server: `PartyView` has no
such field and payloads carry no uid. The display link is archived too: status
stays readable for the GM (`active: false`, `state: "archived"`), issue/revoke
answer `403 party_archived`, and the public `/api/display/{token}` answers `404`
while the table is archived (the hash is kept, so restore brings the same link
back). Deleting is a separate
action: `DELETE` moves the directory to
`.trash/parties/<id>-<timestamp>` with metadata for 14 days. The owner restores
it from the Trash tab of `/archive` until the entry expires, purges one entry or
the whole trash with the `DELETE` endpoints above, and can move the whole owned
archive to trash with `DELETE /api/parties/archive`; the lazy 14-day cleanup and
operator tooling remain the safety net.

### Export

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/export` | cookie | Portable JSON of one sheet (`?characterId=…`) or all sheets. With `?tableId=…` — one owner-GM table (settings, owner grants, GM notes, handouts, journal) without uids, members, invite hash or display tokens; a member gets `403 gm_required`, a non-member `404`. With `?tables=1` — the array of all tables owned by the caller (empty for a player); the client combines sheets and tables into the 5.11 backup. Locations carry their `cols`/`rows` canvas and `visibleToPlayers` (party v5); a table export includes scene portals as `targetSceneIndex`, scene v12 data as written (`arc`, `path` L/C/A with `fillRule`, `groupId` on primitives and tokens, the affine `matrix`, `width` on every shape and the required `texture`), and a broken portal refuses the export with `broken_portal`. |
| `POST` | `/api/import` | cookie | Import a 5.x envelope (`kind`: `character`, `table` or `backup`; 5.11, 5.10, 5.9, 5.8, 5.7, 5.6, 5.5, 5.4, 5.3, 5.2, 5.1 and legacy 5.0; a 5.11 or 5.10 file is party v5 and must carry the boolean `visibleToPlayers` on every location (otherwise `invalid_table`), while locations from 5.9 and older are imported hidden; 5.11 writes scene v12 strictly and keeps `arc`/`path` geometry, `width`, `wallMode`, `matrix`, `texture` and token `groupId` as written; 5.10 writes scene v11 and is upgraded to v12 by the v11 → v12 heuristic; 5.9/5.10 write scene v11 and keep `arc`/`path` geometry, `width` on every shape, `matrix`, `texture` and token `groupId` as written without snapping or clamping the local geometry of a matrix primitive, and is validated strictly as v11, while a 5.9 scene without `texture` or with an unknown value or an invalid `width` is `invalid_table`; a `width` on `rect`/`ellipse`/`polygon`/closed `arc` in a 5.0–5.8 file is `invalid_table`; a token `groupId` in a 5.0–5.7 file is `invalid_table`; a 5.8 scene (v10) keeps `matrix`, `texture` and token groups and is upgraded through v11 to v12 by the identity `upgradeSceneV10` and the v11 heuristic; a 5.12+ minor is `unsupported_version`; 5.7 scenes (v9) are upgraded to v12 by the identity chain with `matrix` and `texture`, 5.6 scenes (v8) to v12 with `texture: "off"`, 5.5 scenes (v7) to v12 without a matrix, 5.4 scenes (v6) and older 5.x scenes (v5) too; an invalid matrix, off-grid local geometry, world image outside the canvas, invalid `width` (5.9), invalid token group id or a `groupId` shared by primitives and tokens is refused by the strict scene PATCH and reported as a `scene_restore_failed` warning without losing the rest of the table): creates new copies, characters first, then owner tables with mapped grants; 5.3 location `cols`/`rows` are restored as written, a 5.0–5.2 location without them gets the legacy canvas `max(48, bbox)` × `max(32, bbox)` by its placed scenes (a 5.3+ location without the fields or a scene outside the canvas is `invalid_table`); 5.2 scene portals are restored after the scenes are created with new ids (a conflict becomes a `portal_restore_failed` warning without losing scenes). Exports 2.0–4.1 are rejected with `reason: unsupported_version`, the old application name with `legacy_app`, another application with `foreign_app`, and a 5.x envelope carrying a non-baseline sheet with `invalid_character`; there is no converter. A table file is limited to 8 MiB and a backup to 20 MiB (`413 payload_too_large`); the response lists created characters/tables and `warnings`. Invites, display tokens and other members are not restored. |

The import is authenticated and takes the owner from the session; there is no
unauthenticated `GET /api/import` (a `GET` answers `405`). Old exports must be
re-exported before the baseline, and old data directories are converted offline
by `data:upgrade` ([deployment.md](deployment.md#upgrades)). Export format:
[export-format.md](export-format.md).

### Admin

All admin endpoints go through `requireAdmin()`: no session → `401`, non-admin
role → `403` (`tester` is not an administrator). Every mutation additionally
requires an active 10-minute sudo window (`requireAdminSudo`); without it the
answer is `403 reason: sudo_required`. `GET` never requires sudo.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/admin/users` | Users page: filters (`q`, `role`, `status`), sorting (`sort`, `order`), pagination (`page`, `pageSize`), roles, block/deleted state, last login, sheet counts and active-only stats. |
| `POST` | `/api/admin/users` | Create a user with role, password and recovery phrase; works even when public registration is closed. |
| `GET` | `/api/admin/settings` | Site modes: registration, sign-in for staff only, maintenance. |
| `PUT` | `/api/admin/settings` | Replace the whole site-modes object; a partial body is rejected. |
| `GET` | `/api/admin/games` | Game catalog with default/current visibility and site title. |
| `PUT` | `/api/admin/games` | Set one edition status (`published`/`test`/`hidden`), its `useHostTheme`/`showOnDemo` flags and/or the site title. |
| `PATCH` | `/api/admin/users/{uid}` | Update fields / password / role / block state / `mustChangePassword`. |
| `DELETE` | `/api/admin/users/{uid}` | Move the account and its sheets to the 14-day trash; sessions and share links are revoked; login/e-mail stay reserved. |
| `POST` | `/api/admin/users/{uid}/restore` | Restore the newest non-expired trash copy; rejects login/e-mail conflicts. |
| `GET` | `/api/admin/stats` | Overview aggregates: counts, sign-ins 24 h/7 d, live sessions, server load. No per-user data. |
| `GET` | `/api/admin/mail/status` | Enabled/available/paused flags, queue counters, audience size, last worker error. |
| `POST` | `/api/admin/mail/test` | Queue a test letter to the administrator's own verified address; `400 no_verified_email` otherwise. |
| `POST` | `/api/admin/mail/clear` | Manual cleanup: `queue` drops unsent letters, `failed` drops the failed list, `stats` deletes the `sent/` metadata, resets counters and the last error; idempotency keys are kept. |
| `POST` | `/api/admin/mail/pause` | Pause or resume the queue (`{ "paused": true|false }`), stored in the runtime site settings. |
| `POST` | `/api/admin/mail/campaigns` | Queue a bilingual service campaign to confirmed, non-blocked, healthy addresses; returns audience and queued counts. |
| `POST` | `/api/admin/users/{uid}/email/reset-bounce` | Clear a `bounced` status after the address was fixed or changed. |
| `POST` | `/api/admin/users/{uid}/email/resend` | Resend address verification to the user's address; only when mail is enabled and configured. |
| `GET` | `/api/admin/users/{uid}/characters` | Read-only sheet summaries for one user: active, archived and trashed rows with status and trash dates. |

Rules and invariants: [admin.md](admin.md).

## Response conventions

- Success responses are JSON; most use `{ "success": true, ... }`.
- Errors are JSON with one envelope:
  `{ "success": false, "error": "...", "reason": "..." }` (plus `issues` for a
  rejected sheet). A machine `reason` is always present on new responses;
  character and export routes use the same shape as session/profile ones.
- Admin mutations use `403 reason: sudo_required` when the 10-minute window
  is missing; the client opens the shared re-auth dialog and retries once.
- Common status codes: `400` invalid input, `401` no/expired/blocked session,
  `403` wrong role or wrong password, `404` not found, `409` conflict (taken
  login, last administrator, `rev_mismatch` on a stale sheet write),
  `429` rate limited (with `Retry-After`), `500` unexpected server error.
- Every `/api/*` response carries `X-API-Version` with the contract version
  (the same number as `info.version` in the OpenAPI document; currently
  `1.20.0` — scene v12 with explicit `wallMode`, the v11→v12 data upgrade
  and portable 5.11; `1.19.0` — the public display SSE invalidation endpoint
  `/api/display/{token}/events` (`text/event-stream`, no payload, same
  404/429 contract, open and active connection limits); `1.18.0` — the
  sheet-to-tables list includes the table description; `1.17.0`
  added party v5 with the location `visibleToPlayers` flag (create/update/OpenAPI), player locations (composite map without tokens/portals, `/api/parties/{id}/locations/visible/{locationId}`, `locations` in the player scenes list), player scenes without token counts/tokens, player `/shared` without `visibility`, portable 5.10 (location `visibleToPlayers`; 5.9 and older read as false) and the 4→5 party upgrade; `1.16.0` added scene v11 (`width` 0.1–2 on every shape including `rect`/`ellipse`/`polygon`/closed `arc` in SceneView/create/patch, `v: 11` in SceneView/PATCH; an explicit `v: 10` in PATCH answers `400`), portable 5.9 (5.9 without `texture` or with an invalid `width` is `invalid_table`; a `width` on a new shape in a 5.0–5.8 file is `invalid_table`), the 10→11 data upgrade and OpenAPI v11; `1.15.0` added scene v10 (`SceneGroupId` and the optional `groupId` on primitives and tokens in SceneView/create/patch, `v: 10` in SceneView/PATCH; an explicit `v: 9` in PATCH answers `400`; a `groupId` shared by primitives and tokens is `400`), portable 5.8 (5.8 without `texture` or with a token `groupId` in a 5.0–5.7 file is `invalid_table`), the 9→10 data upgrade and OpenAPI v10 (token `groupId` is never in the display/player payload); `1.14.0` added scene v9 (`texture` `off | soft | strong` in SceneView/summaries/display/create/patch, `v: 9` in SceneView/PATCH; an explicit `v: 8` in PATCH answers `400`), portable 5.7 (5.7 without `texture` is `invalid_table`) and the 8→9 data upgrade; `1.13.0` added scene v8 (`SceneMatrix`, optional `matrix` on shapes and labels, `v: 8` in SceneView/PATCH) and portable 5.6; `1.12.0` added scene v7 (`arc`, `path` contours L/C/A, `fillRule`) and portable 5.5; `1.11.0` added scene v6 (`path`, `groupId`) and portable 5.4; `1.10.0` added the location canvas `cols`/`rows`, scene-grid presets and portable 5.3). It changes when the public contract does,
  not with the package version.
- Character bodies (`POST`/`PUT /api/characters`) are validated against the
  edition schema: wrong types, fractional integers, negative counters/money,
  over-long strings and oversized arrays return `400` with
  `reason: "invalid_payload"` and an `issues` list (`path`, `message`). A sheet
  that passes the schema but breaks a game rule (the plugin's `validate` hook,
  for example two identical skills) returns `400 reason: "invalid_invariant"`
  with the same `issues` shape; a sheet that already broke the rule before the
  patch is still saveable when the patch does not make it worse. The shared
  limits are in [`src/games/shared/limits.ts`](../src/games/shared/limits.ts); a
  body over 1 MiB returns `413 reason: "payload_too_large"`.
- `reason` codes used by the contract (the list is not closed):

  | `reason` | Where |
  | --- | --- |
  | `unauthorized` | no, expired or revoked session |
  | `invalid_id` | a sheet id that does not match `^[A-Za-z0-9_-]{1,64}$` |
  | `not_found` | no such sheet, profile, share link or trash entry |
  | `invalid_payload` | body does not match the edition schema |
  | `invalid_invariant` | body passes the schema but breaks a game rule (`validate`) |
  | `payload_too_large` | body over 1 MiB |
  | `if_match_required` | a required `If-Match` is missing (sheet `PUT`, document/scene/layout updates, grants); the write could overwrite a newer revision |
  | `invalid_if_match` | `If-Match` is not a quoted revision, a comma-separated list of them, or `*` |
  | `rev_mismatch` | the current revision is not in `If-Match` (a single tag or a list); nothing is written |
  | `quota_exceeded` | 100 sheets or 50 MiB per account (`limit: sheets \| bytes`) |
  | `rate_limited` | too many attempts (`429`, `Retry-After`) |
  | `invalid_credentials` | login failed (same answer for unknown login and wrong password) |
  | `party_archived` | write to an archived party: settings, invite issue/revoke, grants, documents, journal |
  | `party_already_archived` | archive request for a party that is already archived (`409`) |
  | `party_not_archived` | restore request for an active party (`409`) |

- Passwords: stored as salted `scrypt`; the policy is **12–128 characters** and
  applies when a password is set (registration, recovery, profile, admin).
  Login accepts any non-empty password and only checks the credential, so
  accounts created before the policy keep working.
- The exact schemas live in `/api/openapi.json`.

## Related

- [architecture.md](architecture.md) — auth/session implementation
- [admin.md](admin.md) — admin endpoints and invariants
- [export-format.md](export-format.md) — portable JSON/Excel envelope
- [`src/lib/openapi/`](../src/lib/openapi/index.ts) — spec source, split by domain
