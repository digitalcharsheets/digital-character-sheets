---
title: "Security model"
description: "Threat model, trust boundaries, session/recovery/path invariants, limits, runbook"
---

# Security model

Threat model, trust boundaries and the invariants every change must preserve.
Read it before touching authentication, sessions, storage paths or the public
HTTP surface.

## Overview

The application is a single-process Next.js server with no database and no
external identity provider. Everything that decides «who is this user» lives in
the process: an httpOnly session cookie, the profiles under `<data-dir>/users/`
and a few files in the data directory root. Consequently the whole security
model rests on three things:

- **identity comes from the session, never from the request payload** — uid is
  read from the signed cookie, only `requireAdmin` decides roles;
- **the data directory is the only store** — every path built from a
  request-supplied value must be validated and confined to it;
- **secrets live outside the repository** — the session signing key and user
  files are data, not code.

Rules below are normative. Each rule links the module that enforces it; a rule
without a link is a requirement of the model rather than a guarantee of the
current code.

## Assets

| Asset                                                  | Where                                                | Why it matters                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Account credentials (`passwordHash`, `recoveryPhrase`) | `users/<uid>/user.json`                              | Account takeover                                                                                     |
| Session signing key                                    | `DCS_SESSION_SECRET` or `<data-dir>/.session-secret` | Forgery of any session                                                                               |
| Character sheets                                       | `users/<uid>/characters/<id>.json`                   | Private game data of every player                                                                    |
| Character history                                      | `users/<uid>/history/<id>.jsonl`                     | Old values can include notes/backstory that were later deleted from the sheet                        |
| Read-only share links                                  | `<data-dir>/shares.json` (SHA-256 only)              | Bearer access to one sheet without a session; the raw tokens live only in the owner's dialog/browser |
| Login index                                            | `index/logins.json`                                  | Maps a login to a uid (the uid is the file path)                                                     |
| Party memberships and grants                           | `parties/<id>/party.json`                            | Which account plays which sheet, with which sections visible to the GM                               |
| Party invite hashes                                    | `parties/<id>/party.json#invite.hash`                | Offline brute force of a short invite code                                                           |
| Party documents                                        | `parties/<id>/{notes,shared,journal}.json`           | GM secrets, handouts and recaps; `gmNotes` must not reach players                                    |
| Ability to sign in as another user                     | `/api/auth*`                                         | Everything else follows                                                                              |

## Trust boundaries

```
browser / curl
   │  untrusted: every header, cookie, query value, JSON field
   ▼
nginx (TLS, reverse proxy)          ← x-forwarded-for is trusted only here
   ▼
Next route handlers (src/app/api)   ← the only authorization point
   ▼
src/lib (session, storage, auth)    ← path and format validation
   ▼
<data-dir> on disk                  ← trusted, owned by the service account
```

In LAN mode the proxy and TLS step disappear; the trust boundary moves to the
socket:

```
browser on the LAN
   │  untrusted headers, cookie, body; plain HTTP, no TLS
   ▼
Next route handlers (src/app/api)   ← DCS_EDGE=local: x-real-ip from the socket,
   │                                   X-Forwarded-For removed
   ▼
src/lib (session, storage, auth) → <data-dir>
```

- The client is **always** untrusted. Nothing in the React tree is a security
  control: a hidden «Админка» item is UX, `requireAdmin` is the control.
- In LAN mode (`DCS_LAN=1`) there is no reverse proxy: the app is reached
  directly over plain HTTP, cookies lose `Secure`/`__Host-`, and `DCS_EDGE=local`
  (the default for LAN) takes the client IP from the socket via
  `scripts/lan-edge-shim.cjs` and ignores `X-Forwarded-For`. This is an explicit
  opt-in for a trusted local network, not a public deployment mode; the nginx
  boundary above remains mandatory for public instances. The perimeter is the
  LAN itself: every device on it can reach `/login` and `/admin`, and the app
  does not validate `Host`; see [lan.md](lan.md) and
  [LAN mode and residual risks](#lan-mode-and-residual-risks).
- `src/lib` trusts its callers only for values that already passed validation
  (uid from `getSessionUid`, ids checked by `assertSafeId`).
- The data directory is trusted for integrity but every external id used to
  build a path in it is validated first.
- The public git repository is **untrusted output**: no profile, phrase or
  password may ever be committed, and history counts as output.

## Threat catalogue

| Threat                                                                                    | Control                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reset another account's password without any proof                                        | Recovery must prove possession of the phrase and hand out a single-use token; `recover/update` accepts only that token ([`src/lib/security/tokens.ts`](../src/lib/security/tokens.ts))                                                                                                                                                                                                    |
| Guess the recovery phrase word by word                                                    | Whole-phrase comparison after normalization; ownership words from sheets are not a factor                                                                                                                                                                                                                                                                                                 |
| Read or overwrite files outside `users/<uid>/characters` (`../user`, absolute ids)        | One validator for request ids and one containment check ([`src/lib/storage/path-safety.ts`](../src/lib/storage/path-safety.ts))                                                                                                                                                                                                                                                           |
| Offline cracking of a leaked password hash                                                | Salted `scrypt` with a versioned format and `timingSafeEqual`                                                                                                                                                                                                                                                                                                                             |
| Online password guessing                                                                  | Shared limiter per IP + login, `429` with `Retry-After` ([`src/lib/security/rate-limit.ts`](../src/lib/security/rate-limit.ts))                                                                                                                                                                                                                                                           |
| Account enumeration (login / `exists`)                                                    | Identical status and text for «no account» and «wrong password»; existence checks are rate limited                                                                                                                                                                                                                                                                                        |
| Stolen session cookie replayed after logout or password change                            | Sessions carry a `jti` that is stored (and revocable) server-side                                                                                                                                                                                                                                                                                                                         |
| Guessed or leaked share link replayed after revoke, expiry, block or account deletion     | The link is a 256-bit token stored only as SHA-256; every open re-checks expiry, the owner profile and the block state; deleting a sheet/account revokes the record ([`src/lib/shares.ts`](../src/lib/shares.ts))                                                                                                                                                                         |
| Share page leaking the owner, a denied section or becoming editable                       | The public page derives the owner from the token, strips denied content, `userId`/`__*`, has no public write API, and renders through a no-op read-only context                                                                                                                                                                                                                           |
| Cross-site scripting and framing                                                          | CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, no third-party image optimizer                                                                                                                                                                                                                                                                                                |
| Import route abused to create accounts or take over another account's data                | The import is authenticated (`GET /api/import` answers `405`), takes the owner from the session, accepts only 5.x exports (older formats and the old application name are refused with a machine `reason`; the old offline importer and `scripts/legacy-migration` are removed), creates only the caller's data with new ids, and never writes an id or path from the file (invariant 18) |
| An oversized import exhausting memory                                                     | The request body is capped at 20 MiB and a table file at 8 MiB before parsing; larger files get `413 payload_too_large`, no truncation                                                                                                                                                                                                                                                    |
| Oversized or malformed JSON breaking a sheet                                              | Module schema validation on write, request body limit                                                                                                                                                                                                                                                                                                                                     |
| Read or modify a party/sheet by guessing `partyId`/`memberId`                             | Every party route starts with the session, then membership (`404`, not `403`), then role/grant; responses carry member ids, never uid                                                                                                                                                                                                                                                     |
| A GM grants themselves a player's sheet                                                   | `PUT /grants` reads the sheet with the caller's uid and refuses the gm role; NPC grants are a separate P2 endpoint                                                                                                                                                                                                                                                                        |
| Guessing an invite code or joining by opening a link                                      | 8 Crockford characters, HMAC on disk, 10 attempts/minute per IP+uid, one `404` for wrong/expired/exhausted, and only `POST` mutates membership                                                                                                                                                                                                                                            |
| A player reads GM notes, hidden handouts or `gmNotes`                                     | Separate files and routes; the player payload is an allowlist and never contains those keys                                                                                                                                                                                                                                                                                               |
| A party sheet leaks `userId` or closed sections                                           | `mode: summary` refuses the full sheet; `sanitizeCharacterForShare` applies the grant permissions before sending                                                                                                                                                                                                                                                                          |
| A player archives or restores a table, or edits an archived one                           | Archive state is owner-GM only (`POST /api/parties/{id}/archive` and `/restore`; a player gets `403 gm_required`, a non-member `404`), a repeated call is `409`, and an archived party answers `403 party_archived` on every mutation ([`manage.ts`](../src/lib/parties/manage.ts))                                                                                                       |
| The archiving owner's uid reaches a player through the archive marker                     | `PartyView` exposes only `archivedAt`; `archivedBy` stays server-side and no party response carries a uid ([`views.ts`](../src/lib/parties/views.ts), [`record.ts`](../src/lib/parties/record.ts))                                                                                                                                                                                        |
| Deleting an account leaves parties ownerless or memberships pointing at a missing profile | Account deletion cascades: parties owned by the deleted uid move to `.trash/parties` with a marker, the uid's membership and grants are removed from other owners' parties, and cascade failures are logged without rolling back the deletion ([`cascade.ts`](../src/lib/parties/cascade.ts))                                                                                             |
| Operator restore overwrites a live party or escapes the data directory                    | `restore-party` accepts only a direct child of `.trash/parties`, validates the `p_…` id, and refuses to overwrite `parties/<id>` ([`scripts/trash.mjs`](../scripts/trash.mjs))                                                                                                                                                                                                            |
| A slow client holding request headers or body open (slowloris)                            | The reverse proxy closes slow reads (`client_header_timeout`/`client_body_timeout` in nginx; `read_header`/`read_body` in Caddy); the application has no separate transport timeout and relies on that boundary, while the event loop keeps serving other requests                                                                                                                        |

## Invariants

🔒 Breaking one of these is a security regression, not a refactor.

1. **uid is never taken from a request.** `?userId=`, `body.userId` and
   `body.username`-derived uids are ignored; the only source is
   [`getSessionUid`](../src/lib/session.ts). Profiles are only reachable through
   a UUID-shaped uid (`isUid` in [`src/lib/ids.ts`](../src/lib/ids.ts)). The one
   exception is the public share page: it derives the uid from a hashed bearer
   token, never from a request field.
2. **Roles are checked on the server.** `requireAdmin`
   ([`src/lib/admin-auth.ts`](../src/lib/admin-auth.ts)) guards every `/api/admin`
   route and the admin page.
3. **Recovery never mints a session.** `POST /api/auth/recover/verify` answers
   with a single-use token; only `POST /api/auth` and `POST /api/auth/register`
   set the cookie.
4. **Recovery phrase is a full-match secret.** Comparison is
   `normalize → compare all words`, never «any single word», and the stored
   value is a hash. Setting or changing it from a live session requires the
   current password, so a stolen cookie alone cannot turn into a permanent
   takeover through the recovery flow. New phrases need at least 6 words or 24
   characters (max 256); the policy applies when a phrase is set, so existing
   shorter phrases keep opening their accounts.
5. **Paths derived from request data stay inside the data directory.** Every
   id matches `^[A-Za-z0-9_-]{1,64}$` and the resolved path is checked against
   its base directory.
6. **Secrets are never in the repository** and never in an API response:
   `passwordHash`, `recoveryPhrase`, `DCS_SESSION_SECRET` and the generated
   session secret are data-dir/server-only. A share token is shown once by
   `POST`; `GET` and the data directory expose only its hash.
7. **Writes are atomic and profile mutations are locked.**
   [`writeJsonAtomic`](../src/lib/storage/fs-atomic.ts) and `withDataLock`
   ([`src/lib/storage/data-lock.ts`](../src/lib/storage/data-lock.ts)) keep truncated JSON and
   lost index entries out of the data directory.
8. **A share link is read-only and revocable.** It never grants writes, never
   exposes `userId`, and stops working on revoke, expiry, blocked/deleted owner,
   deleted sheet or deleted account. The public page is `noindex`, `no-store`
   and `no-referrer`.

9. **Email is a contact, not an identity.** `contactEmail` never
   authenticates: uid still comes from the signed session, and an email login
   is only a username. A verified address is unique — the
   [`email-index.ts`](../src/lib/mail/email-index.ts) map is derived from
   profiles and updated under `withDataLock`.
10. **Email tokens are hashes.** Verification (24 h) and reset (30 min) tokens
    are stored as SHA-256 plus an `emailHash`, one active token per
    `uid + kind`; a successful exchange deletes the record. The link carries the
    token in the fragment, `GET` never consumes it, only `POST` does.
11. **Email changes are a strong action.** Adding a contact in the profile or
    changing a login where the old or the new login is an email requires the
    current password and, with TOTP enabled, a current code/backup code. An
    added address waits in `pendingContactEmail`, never authenticates, and
    becomes usable only after confirmation; the current contact stays active
    during a login change, the old address is notified, and confirming the new
    one revokes the other sessions. Without the password a stolen session cannot
    move the channel.
12. **Disabling mail is not disabling the account.** With `mail.enabled=false`
    sign-in, registration and sheets work; `contactEmail`, verification flags
    and the index are kept, while verify/reset/worker do not run. `email/remove`
    still works — it is a data-deletion right, not a mail operation.
13. **A party is reachable only through membership and a grant.** There is no
    access by `partyId` alone: no membership answers `404`, a sheet without a
    grant answers `404`, and a grant is created by the sheet owner. A GM cannot
    grant themselves another player's sheet
    ([`grants.ts`](../src/lib/parties/grants.ts)).
14. **A party invite is a hashed bearer code and only `POST` joins.** The file
    stores `HMAC-SHA256`, the code travels in the request body (never a URL),
    and `GET` never mutates membership. Wrong, expired and exhausted codes share
    one `404` ([`invites.ts`](../src/lib/parties/invites.ts)).
15. **A party sheet is read-only and sanitized before sending.** The grant's
    `mode` and `permissions` decide what leaves the server; `summary` refuses
    the full sheet, a blocked owner answers `403`, and `userId`/`__*` are
    removed ([`party-character.ts`](../src/lib/parties/party-character.ts),
    [`shared-character.ts`](../src/lib/shared-character.ts)).
16. **Account deletion is destructive only for that account.** Inside the same
    `withDataLock` that moves `users/<uid>` to `.trash/users`, the deletion
    cascade moves parties owned by the uid to `.trash/parties` (with a
    `meta.json`) and removes the uid's member record and grants from parties
    owned by someone else; other owners' parties are never deleted. Each
    per-party failure is logged and does not abort the deletion. A party is
    restored by its owner from the Trash tab
    (`POST /api/parties/trash/{id}/restore`) or by the operator script; both
    refuse paths outside `.trash/parties`, unsafe party ids and an existing
    `parties/<id>`, and the owner restore also enforces the 20/50 quotas
    ([`cascade.ts`](../src/lib/parties/cascade.ts),
    [`trash.ts`](../src/lib/parties/trash.ts),
    [`scripts/trash.mjs`](../scripts/trash.mjs)). Automatic trash cleanup
    deletes a party shadow copy only when it carries a valid `meta.json` with
    an elapsed `expiresAt`; an archive (`archivedAt`) lives in `data/parties`
    and is never auto-deleted.
17. **An archived party is read-only, and only its owner changes the archive
    state.** `POST /api/parties/{id}/archive` and `/restore` require the
    owner-GM, and an already archived / already active party answers `409`
    instead of a silent success. The directory stays in `data/parties`, so
    members keep reading the card, the roster, the journal and the read-only
    sheet through a grant, while settings, invite issue and revoke, grants and
    the notes/handouts/journal writes all answer `403 party_archived`
    ([`manage.ts`](../src/lib/parties/manage.ts),
    [`invites.ts`](../src/lib/parties/invites.ts),
    [`docs.ts`](../src/lib/parties/docs.ts)). The public display link
    (`/display/<token>`) answers the same `404` for an archived table, so the
    archive cannot leak the screen by a missed flag.

18. **An import creates only the importer's own data, with new ids.** The
    authenticated `POST /api/import` takes the owner from the session, never
    from the file; it accepts only 5.x exports whose sheets are on the baseline
    version, and it regenerates sheet ids, `partyId`, document ids and `rev`
    counters, so a file cannot address another account's sheet or party.
    Grants are restored only through the old→new character map built by the same
    import; unresolved refs become warnings, and invite hashes, display tokens
    and other members are not imported at all
    ([`import-service.ts`](../src/lib/transfer/import-service.ts),
    [`portable-table.ts`](../src/lib/portable-table.ts)).

## Authentication

`POST /api/auth` verifies the password and sets `<uid>.<exp>.<jti>.<hmac>`
([`src/lib/session.ts`](../src/lib/session.ts)). Blocking is enforced on every
request: `getSessionUid` rejects a blocked or deleted profile even when the
signature is still valid.

Password hashing rules
([`src/lib/security/password.ts`](../src/lib/security/password.ts)):

- new passwords and password changes are stored as salted `scrypt` with an
  explicit format version, compared with `timingSafeEqual`;
- legacy unsalted `sha256` values are verified once and re-hashed on the same
  successful login — nobody has to change a password because of the migration;
- the policy (12–128 characters) is enforced wherever a password is **set**:
  registration, recovery, profile update, admin edit, service-admin bootstrap.
  Login deliberately does not check the length, otherwise accounts created
  before the policy could not sign in; guessing is bounded by the limiter. The
  minimum is a length rule only — no composition requirements.

## Sessions

- The cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` by default in
  production (`DCS_COOKIE_INSECURE=1` is a deliberate, documented opt-out for
  local development). The expiry is covered by the HMAC. In LAN mode
  (`DCS_LAN=1`) `Secure` and the `__Host-` prefix are deliberately dropped so
  the cookie works over HTTP; the same flag governs the 2fa, sudo and language
  cookies, and `DCS_COOKIE_SECURE=1` conflicts with it at startup.
  [`src/lib/security/cookie-flags.ts`](../src/lib/security/cookie-flags.ts) is
  the single module deciding flags and names (`dcs_session`/`dcs_2fa`/`dcs_sudo`
  and `dcs_language` without `Secure` in LAN); public production keeps
  `__Host-` and `Secure`. See [lan.md](lan.md).
- Every login creates a `jti` record in `<data-dir>/sessions.json`
  ([`src/lib/security/sessions.ts`](../src/lib/security/sessions.ts)), and
  `getSessionUid` accepts a cookie only while that record is alive.
- Revocation is immediate and covers logout, password change, phrase change,
  recovery (all sessions) and an administrator setting a new password. Password
  and recovery-phrase changes require the current password — one live session is
  not enough to take an unlocked device's account away.
- Session lifetime is 14 days. «Sign out everywhere» on `/settings` calls
  `POST /api/auth/logout` with `{ "all": true }` and revokes every session of the
  account.
- A protected settings action (email add/remove, password/phrase change,
  TOTP/email-OTP setup, login change) accepts a **10-minute sudo window**:
  `POST /api/auth/re-auth` checks the password and, with TOTP, a current or
  backup code, writes `sudoUntil` to the session record and sets the httpOnly
  `__Host-dcs_sudo` cookie (dev `dcs_sudo`). The cookie is bound to the session
  `jti`; `revokeSession` kills it, `DELETE /api/auth/re-auth` clears it, and
  the window is not extended by actions. No sudo is issued automatically after
  login. Self-service account deletion deliberately does **not** accept sudo:
  it always requires the password and, with TOTP, a current code.
  During the transition the password fallback preserves the pre-sudo rule per
  route: email add/remove, an email-login change and email-OTP still require a
  TOTP/backup code when TOTP is on, while password/phrase/backup-code/setup
  routes historically accepted the password alone. A password-only fallback
  does **not** open a sudo window when TOTP is enabled: otherwise the password
  without a code would unlock every protected action for 10 minutes. The new
  UI always uses the sudo window, which checks TOTP at `re-auth`.
- **Admin panel.** `requireAdmin` guards reads; every `POST`/`PATCH`/`DELETE`/
  `PUT` under `/api/admin/*` uses `requireAdminSudo`, which adds the same
  10-minute window. The admin request body is never used as proof of
  re-authentication: `sudoFetch` gets `403 reason: sudo_required`, shows the
  shared dialog and repeats the request once with the httpOnly cookie. This
  covers user creation/edit/block/delete/restore, site modes, games/title and
  all mail actions (test, pause, clear, campaign).
- Upgrading from a version without `jti` invalidates old cookies once: users
  sign in again, which is expected after a session-format change.

## Recovery

`recover/verify` proves possession of the phrase, then returns a token whose
hash is stored for a short time; `recover/update` accepts **only** the token,
burns it and changes the password and phrase. Recovery never returns a session,
so the user signs in normally afterwards. Failed attempts share one response and
one delay, and are rate limited.

The phrase itself is stored as a salted `scrypt` hash
([`src/lib/security/phrase.ts`](../src/lib/security/phrase.ts)) and compared as
a whole: case and extra spaces are normalized away, the set and order of words
are not. Plaintext values written by older versions are re-hashed on the first
successful verification and by the startup pass, so a copied `user.json` no
longer reveals the phrase.

### Email password reset: residual risk

A verified mailbox is a recovery channel: `POST /api/auth/recover/email/confirm`
sets a new password **and removes TOTP and backup codes**, matching the
recovery-phrase flow. The deliberate trade-off is that a compromised mailbox
means full account takeover, including disabling the second factor; a lost
phone must not lock the owner out forever. Mitigations: the address must be
verified, the token is single-use, hashed on disk and expires in 30 minutes,
responses are neutral and rate limited, and the account receives a
`recovery_used` notice. The letter itself explains that the link is one-time.
The operator should treat mailbox security as part of account security.

## Rate limiting and anti-enumeration

[`src/lib/security/rate-limit.ts`](../src/lib/security/rate-limit.ts) is a
sliding-window limiter. Storage is an interface: the default is in-process
memory, which is correct for the single-process deployment and can be swapped
for a file-backed store when several instances share a data directory.

The key is `action:IP:login` where an account is involved, `action:IP:uid` for
authenticated mutations, and `action:IP` for anonymous IP-only endpoints. Login
and recovery also keep a second counter per account without the IP. A
successful attempt clears the window only for login (including the second step,
`2fa/verify`) and `recover/verify`; the other windows count every attempt.

| Endpoint                                                                                                    | Limit                                                                                                                                                                                                                                        | On excess            |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `POST /api/auth`                                                                                            | 10 failures / 10 min per IP+login **and** per account                                                                                                                                                                                        | `429`, `Retry-After` |
| `POST /api/auth/register`                                                                                   | 10 / 10 min per IP+login                                                                                                                                                                                                                     | `429`, `Retry-After` |
| `POST /api/auth/exists`                                                                                     | 20 / 10 min per IP+login                                                                                                                                                                                                                     | `429`, `Retry-After` |
| `POST /api/auth/recover/verify`                                                                             | 5 failures / 15 min per IP+login **and** per account                                                                                                                                                                                         | `429`, `Retry-After` |
| `POST /api/auth/recover/update`                                                                             | 5 / 15 min per IP                                                                                                                                                                                                                            | `429`, `Retry-After` |
| `PUT /api/auth/profile`, `POST /api/auth/phrase`, `POST /api/auth/re-auth`, `POST /api/auth/profile/delete` | 10 / 10 min per IP+uid                                                                                                                                                                                                                       | `429`, `Retry-After` |
| `POST /api/parties/join`, `POST /api/parties`                                                               | 10 / 1 min per IP+uid                                                                                                                                                                                                                        | `429`, `Retry-After` |
| `POST /api/parties/{id}/invite`                                                                             | 20 / 1 min per IP+uid                                                                                                                                                                                                                        | `429`, `Retry-After` |
| `POST /api/import`                                                                                          | 5 / 1 min per IP+uid                                                                                                                                                                                                                         | `429`, `Retry-After` |
| `GET /api/search`                                                                                           | 30 / 1 min per IP                                                                                                                                                                                                                            | `429`, `Retry-After` |
| `GET /display/{token}`                                                                                      | 30 / 1 min per IP (in [`proxy.ts`](../src/proxy.ts))                                                                                                                                                                                         | `429`, `Retry-After` |
| `GET /api/display/{token}`                                                                                  | 120 / 1 min per IP                                                                                                                                                                                                                           | `429`, `Retry-After` |
| `POST /api/auth/2fa/verify` (TOTP and email codes)                                                          | 10 / 15 min per account **and** 30 / 15 min per IP                                                                                                                                                                                           | `429`, `Retry-After` |
| `POST /api/auth/2fa/request` (email sign-in code)                                                           | 1 / 60 s, 5 / 15 min and 5 / 24 h per account; 20 / h per IP                                                                                                                                                                                 | `429`, `Retry-After` |
| Email verification and reset                                                                                | request 5 / 15 min + 5 / 24 h per account and 20 / h per IP (plus 1 / 60 s cooldown); confirm 10 / 15 min per IP; add/remove 10 / 10 min per account; reset request 3 / h per identifier and 10 / h per IP; reset confirm 10 / 15 min per IP | `429`, `Retry-After` |

The limiter keeps a debounced snapshot in `<data-dir>/.state/rate-limit.json`
(written at most once a second; entries older than the 60-minute TTL are
dropped), so a restart does not reset the windows. The per-account counter
cannot be rotated by changing the IP. When the in-memory map is full, new keys
share an overflow bucket instead of evicting active ones (fail-closed). Every
`429` carries `Retry-After`; login, register, exists and recovery also answer
`reason: "rate_limited"`.

The client IP is the **last** `x-forwarded-for` hop: the reverse proxy
overwrites the header with `$remote_addr`, so the value written by the proxy is
the only trusted one and client-supplied entries cannot rotate the bucket.
`x-real-ip` is trusted at the same boundary. Without the headers the key is
`unknown` (one shared bucket, fail-closed). The application listens on loopback
only; a direct exposure of the port makes the headers forgeable.

How the boundary is checked and kept from regressing: unit tests cover the
last-hop rule, the per-account counter and the snapshot
([`security-client-ip.test.ts`](../tests/unit/security-client-ip.test.ts),
[`auth-rate-limit.test.ts`](../tests/unit/api/auth-rate-limit.test.ts),
[`rate-limit-snapshot.test.ts`](../tests/unit/rate-limit-snapshot.test.ts)).
On the test stand the same login is sent through a reverse proxy that
overwrites `X-Forwarded-For` and directly to the loopback port: through the
proxy, rotating the client-supplied header still produces one bucket (`401`
until the limit, then `429` with `Retry-After`); directly, the header can rotate
the IP bucket, while the per-account counter still stops the login after the
same number of failures. IP-only endpoints (`/display/{token}`,
`/api/display/{token}`, search) show the same split. The display page and API
limits are also exercised until the first `429`.

In LAN mode (`DCS_EDGE=local`, the default with `DCS_LAN=1`) the trust boundary
moves to the socket: `scripts/lan-edge-shim.cjs` overwrites `x-real-ip` with
`req.socket.remoteAddress`, deletes `x-forwarded-for`, and the limiter reads only
`x-real-ip`. A forged `X-Forwarded-For` therefore cannot choose a bucket. The
shim is loaded by `start.js` (archive) and `scripts/start.mjs` (source checkout);
`next dev` has no shim, so limits fall back to `unknown` there. An explicit
`DCS_EDGE=proxy` restores the proxy rules for a LAN behind a local TLS proxy;
leave `DCS_LAN` unset for any internet-facing instance. See [lan.md](lan.md).

## LAN mode and residual risks

LAN mode (`DCS_LAN=1`) is an explicit trade-off: plain HTTP on a network the
operator trusts. The operator guide is [lan.md](lan.md); the public mode, its
HTTPS requirement and the checklist in [go-live.md](go-live.md) are unchanged by
it.

- **Plain HTTP.** Passwords, recovery phrases, invites, invite/display tokens,
  session/2fa/sudo cookies and sheet data travel in clear text inside the LAN.
  Acceptable only on a trusted WPA2/WPA3 network (or a private VPN); never
  port-forward, never use guest or public Wi-Fi, and never expose the port
  through a public proxy or a public DNS name. TLS for a LAN is a local
  reverse-proxy/Tailscale setup with `DCS_EDGE=proxy`; `DCS_LAN=1` still drops
  `Secure`, so an internet-facing instance should use the standard HTTPS
  deployment with `DCS_LAN` unset. LAN mode does not become a public deployment.
- **Any device on the LAN can reach `/login` and `/admin`.** The perimeter is
  the network, not the application. Rate limits, role checks, blocking, the
  sudo window and account quotas remain, but an administrator must change the
  bootstrap password immediately and delete `<data-dir>/.initial-admin.txt`.
  Registration is open by default; close it or restrict sign-in to staff in
  `/admin` when the network is not fully trusted.
- **DNS rebinding and `Host`.** The app serves whatever `Host` header it
  receives; there is no host allowlist in this release. Do not publish a public
  DNS A record for the LAN address and do not use random public hostnames; open
  the app by its LAN IP. A host allowlist is a separate decision.
- **Invite, display and share links use a server-provided origin.** In
  LAN/private mode the origin is `DCS_CONNECT_URL`, the serving address, or the
  first LAN address when the admin tab is on `localhost`; in public HTTPS it is
  `instance.publicUrl`/`DCS_PUBLIC_URL` or the request host. A wrong
  `DCS_CONNECT_URL`/`publicUrl`, a multi-interface host or a changed DHCP
  address can still put the wrong host into a link; set `DCS_CONNECT_URL` to
  pin the address phones should use, open the admin panel by the LAN IP, and
  reissue links after a DHCP change.
- **Mail is unavailable with an empty `publicUrl`.** Mail requires an HTTPS
  canonical URL (`instance.publicUrl` or `DCS_PUBLIC_URL`); the private preset
  keeps `mail.enabled=false` and `publicUrl` empty, so email verification,
  email reset and email sign-in codes are off. TOTP, backup codes and the
  recovery phrase remain. An account whose only second factor is email codes
  cannot sign in while mail is off; recovery or an administrator reset disables
  the method.
- **Backups are personal data and secrets.** A data-directory backup contains
  `.session-secret`, `.totp-key`, profile and recovery hashes, sheets, tables,
  history, the mail queue and `consents.jsonl` when used. Keep it encrypted,
  off the host and out of shared folders; the archive's `ops/dcs-backup.mjs`
  and the repository's `scripts/dcs-backup.sh` copy the whole directory. A
  leaked `.session-secret` allows session forgery; a leaked `.totp-key` exposes
  TOTP secrets.
- **Cookies live without `Secure`.** A session cookie is valid for 14 days and
  is replayable by anyone who obtains it; HTTPS removes network interception,
  not theft from the device. Logout / «sign out everywhere», password or phrase
  changes and an administrator reset revoke sessions.
- **The dev server is not LAN acceptance.** `next dev` has no edge shim, so
  limits fall back to `unknown`; use `node start.js` or `npm start` for LAN.
- **The private preset is not a legal exemption.** `legal.privacy.enabled=false`
  hides `/privacy` and the consent gate and a fresh data directory then has no
  `consents.jsonl`; the operator still processes the personal data in the data
  directory and backups. The policy pages are not rewritten for HTTP, which is
  why the preset switches them off instead of promising HTTPS. See
  [data-storage.md](data-storage.md) and [deployment.md](deployment.md#instance-config).

## Browser-side boundaries

Every response carries the headers from `next.config.ts`:

| Header                          | Value                                                                                                                                                                     | Why                                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `Content-Security-Policy`       | `default-src 'self'`, `script-src 'self' 'unsafe-inline'`, inline styles for Next, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'` | No third-party script host, no plugin objects, no form posts elsewhere. `'unsafe-inline'` remains a documented residual risk (see below) |
| `X-Frame-Options`               | `DENY`                                                                                                                                                                    | Clickjacking: the app cannot be embedded in someone else's page                                                                          |
| `X-Content-Type-Options`        | `nosniff`                                                                                                                                                                 | No MIME sniffing of uploads/responses                                                                                                    |
| `Referrer-Policy`               | `strict-origin-when-cross-origin`                                                                                                                                         | No full URL (and no sheet ids) leaks to external hosts                                                                                   |
| `Permissions-Policy`            | camera/microphone/geolocation/payment/usb disabled                                                                                                                        | The app needs none of them                                                                                                               |
| `X-Robots-Tag` on `/login`      | `noindex, nofollow`                                                                                                                                                       | The sign-in page is useless in search results                                                                                            |
| `X-Robots-Tag` on `/share/*`    | `noindex, nofollow, noarchive`                                                                                                                                            | The share token is in the URL; it must not enter search indexes                                                                          |
| `Cache-Control` on `/share/*`   | `no-store`                                                                                                                                                                | Revocation takes effect immediately; no CDN/proxy copy of a sheet                                                                        |
| `Referrer-Policy` on `/share/*` | `no-referrer`                                                                                                                                                             | The token must not leak to an external host through a referer                                                                            |

### CSP: measured decision

A strict nonce policy was prototyped in `proxy.ts` with `connection()` in the
root layout (Next can only inject a per-request nonce into dynamically rendered
pages). On the reference machine it made **every** page dynamic: p95 for `/` and
`/login` grew from **6–10 ms to 21–22 ms** (about 2–3x), while the project has a
performance budget. The nonce prototype was therefore not adopted:
`script-src` keeps `'unsafe-inline'`.

Residual risk: CSP does not contain inline script injection. Mitigations: React
escapes all rendered values, there is no `dangerouslySetInnerHTML` in `src/`,
the app has no third-party script hosts, and the session cookie is HttpOnly.
`buildContentSecurityPolicy()` already supports a nonce; the decision is
revisited if the rendering cost changes or the app starts rendering raw HTML.

### Two-factor authentication

TOTP (RFC 6238) is optional per account and implemented on `node:crypto`:
30-second steps, 6 digits, a ±1 step window, and an anti-replay `lastStep`.
The secret is encrypted with AES-256-GCM under `DCS_TOTP_KEY` (or the generated
`<data-dir>/.totp-key` when the variable is unset); ten one-time
backup codes are stored only as keyed hashes and shown once. The setup response
includes a locally generated SVG QR code (no external QR service receives the
secret). Enrollment,
disabling and backup-code regeneration require the current password, and a
successful code (or backup code) is required after the password at sign-in.
Recovery and an administrator password reset disable TOTP, so a lost device
cannot lock the owner out permanently; losing or changing
`DCS_TOTP_KEY`/`.totp-key` makes existing TOTP secrets unreadable and
invalidates the backup-code hashes (they are keyed with the same key), so a
second-factor sign-in fails closed until the user recovers the account by
phrase or an administrator resets the password (both disable TOTP). Keeping the
key in the data directory is the default trade-off for an out-of-the-box
feature; set the environment variable to keep it outside the backup, and back
up the key separately if TOTP must survive a data-directory restore.

### Email sign-in codes (second factor by mail)

A verified contact address can be a second factor: after the password the user
asks for a six-digit code and finishes the sign-in with it. The code is
generated with `crypto.randomInt`, lives ten minutes, is accepted once, and only
its keyed hash is written (`security/email-otp.json`); the plaintext exists in
the letter and in memory for one request. Five wrong attempts delete the code,
so a six-digit space cannot be walked; the request and the check are rate
limited separately (60 s / 5 per 15 min / 5 per day per account, 20 per hour per
IP for sending; 10 per 15 min per account, 30 per IP for checking).

The code hash includes a `binding` digest of the contact address and the
password hash at issue time. Changing the password or the address therefore
invalidates outstanding codes without a separate revocation step; disabling the
method, a recovery reset, an administrator password reset and blocking an
account also revoke them explicitly.

Sign-in is two-step and the session is created only on the second step:

1. `POST /api/auth` with a correct password answers
   `200 { twoFactorRequired: true, methods }` and sets a five-minute `dcs_2fa`
   challenge cookie (`<uid>.<exp>.<jti>.<hmac>`, `HttpOnly`, `SameSite=Lax`,
   `Secure` and the `__Host-` prefix in production).
2. `POST /api/auth/2fa/verify` takes the uid from that signed cookie — never from
   the body — checks the code, burns the challenge and only then sets the
   session cookie.

The challenge is single-use through `security/two-factor-challenges.json`; a new
challenge for the same account deletes the previous one. The client that sends
`totpCode` together with the password still signs in at once, which keeps old
clients working.

**No enumeration before the password.** The methods list, the presence of a
contact address and any `two_factor_required` answer exist only after a correct
password; a wrong password keeps the single `401 invalid_credentials`. The
request endpoint names only a masked address (`a***@domain`) and the expiry.

**Fail closed, never silently weaker.** If a second factor is configured but
cannot be used right now — mail disabled on the instance, address unverified or
bounced, `DCS_TOTP_KEY` missing, a pending address change — the password alone
does not open the account: the answer is `503 totp_unavailable` or
`403 method_unavailable`.

**Residual risk: the mailbox becomes a factor.** With email codes enabled and no
TOTP, access to the mailbox is enough to complete a stolen-password sign-in;
whoever controls the domain of the address could also complete it. Enabling the
method without TOTP is allowed by an explicit product decision and the settings
card warns that losing the mailbox leaves only the recovery phrase. Recovery by
phrase (and an administrator password reset) disable every second factor, which
is the way back in; keep the phrase somewhere that is not the mailbox.

### CSRF and session cookie

Mutations under `/api/*` pass through `src/proxy.ts` (`Origin` + `Sec-Fetch-Site`
check); a foreign origin answers `403 csrf_origin`. Requests without those
headers (curl, smoke, API clients) are allowed — they are not CSRF targets.
`SameSite=Lax` stays as the second layer.

The session cookie is `__Host-dcs_session` in production (`Secure`, `Path=/`, no
`Domain`), the legacy `dcs_session` name is accepted for 14 days after the
transition and cleared together with the new one.

`X-Powered-By` is disabled (`poweredByHeader: false`) and the image optimizer is
off (`images: { unoptimized: true }`): with no `next/image` in the app the
`/_next/image` endpoint was an unused way to make the server fetch third-party
URLs.

`/share/*` gets stricter values on top of the global headers (`noindex`,
`no-store`, `no-referrer`), because the bearer token is part of the URL. See
[sharing.md](sharing.md) and [`next.config.ts`](../next.config.ts).

## Public display links and scene data

A table can expose a read-only screen for a TV or a tablet: `/display/<token>`
plus `GET /api/display/<token>`. The link is a bearer credential, so:

- the token is an HMAC-SHA256 derivation of the instance secret, the party id
  and the issue time (`display:token:<id>:<createdAt>`), rendered as 16
  Crockford base32 characters in four groups (`ABCD-EFGH-JKMN-PQRS`, 80 bits)
  so the code can be typed on a TV remote; old 43-character base64url links
  are rejected and their records are cleared by the offline upgrade, so only
  this format resolves. `party.json` keeps only the token's SHA-256, so a copy
  of the data directory without the secret cannot open the screen, and the
  owner-GM can show the link again at any time by re-deriving it. The trust
  boundary is the secret: `DCS_INVITE_KEY` (recommended, keep it outside the
  data directory) or the session secret. If the secret changes, existing links
  keep working by their stored hash but cannot be reproduced — the panel asks
  the GM to reissue;
- one link per table: reissuing replaces the hash (the previous address stops
  working immediately), revoking removes it. Both are owner-GM-only, and an
  archived table is read-only for them too;
- every refusal is the same `404`: unknown, revoked or expired token, archived
  table, blocked owner. The screen never confirms that a token existed;
- the payload is an allowlist, not a filtered copy of the party: no uid, email,
  `ownerUid`, GM notes, handouts, journal, documents, full sheets or the token
  hash. Hidden scene tokens and `showHp: false` vitals are removed on the
  server before the response is built, so CSS cannot leak them. Scene portals
  (v5+) are GM-only and never enter the display payload or the player allowlist:
  the public scene view is built from explicit fields, so `portals`, `po_…` and
  the target scene id stay on the GM side (D60);
- NPC/enemy vitals additionally need a players-visible grant: a visible token
  linked to a hidden NPC shows the label but no HP. PC cards and linked PC
  tokens (`showHp`) use the plugin's `partySummary` only — the visit card is the
  maximum a player receives for another person's sheet; a full sheet answers
  `403 summary_only`;
- headers are `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow,
noarchive` and `Referrer-Policy: no-referrer`. The public payload endpoint is
  rate limited per IP (120 requests/minute), and its `ETag` is computed over
  the response body, so polling gets `304` without a body;
- the invalidation stream `GET /api/display/<token>/events` uses the same
  bearer token and the same `404` for every refusal. Its events carry only
  `{}` — no payload, names, vitals or token — and the token is rechecked on
  heartbeat, on `party` changes and on the owner's profile, so revoke, expiry,
  archive, deletion or a blocked owner close it with `gone`. `character` and
  member `profile` events are matched server-side against the table's members
  and grants; unrelated streams receive nothing. Opening is limited to 30
  streams/minute per IP, and concurrent streams are capped at 4 per token, 64
  per IP and 1000 per process; over-limit opens answer `429` and the screen
  keeps its 2.5 s GET fallback. While the stream is healthy the only background
  traffic is the 20 s `ping` and a 60 s visible safety GET; the stream never
  carries payload data and is closed by the server on invalidity;
- the authenticated table invalidation stream
  `GET /api/parties/<id>/events` checks the session and account, then
  membership, at open (`401`/`404`); its frames carry only topics and optional
  revisions, never sheets, scenes, roster, documents or profile data. Each
  connection receives only topics its viewer could read: `party.notes` is
  GM-only, handouts and journal follow the settings, `scene:<id>` is filtered by
  the player-visible scene rule (including scenes in visible locations), and
  hidden NPC or invisible character/profile changes are not delivered. The
  viewer-visible meta/roster signature prevents hidden grants from waking
  players; membership loss, table deletion and blocked/deleted accounts close
  the stream with `gone`. Opening is limited to 30 streams/minute per IP+user
  and concurrent streams default to 1000 per process, 64 per IP, 8 per account
  and 24 per table (`DCS_LIVE_MAX_*`); over-limit opens answer `429` with
  `Retry-After`. On the browser side the table tab keeps one EventSource for all
  its resources, carries no data in the event stream, closes it when the tab is
  hidden, reopens it on return with a snapshot GET, and falls back to the former
  4 s/10 s polls on an error; a 429 pauses both the stream and the GET fallback
  for `Retry-After`. The TV and table transports share the `/api/health` counters
  and limits but not credentials;
- the page `/display/<token>` is rate limited per IP as well (30 loads/minute):
  resolving a token walks the table directory, and an anonymous flood of junk
  links would be disk work on every request. The proxy answers `429` with
  `Retry-After` and the same `noindex`/`no-referrer` headers; metadata and the
  page share one resolution per request. The payload API keeps its own
  120/minute limit. While the stream is healthy the client does not poll on a
  timer; it falls back to the 2.5 s GET only when the stream is unavailable,
  pauses on `429` with `Retry-After`, stops on `404`/`gone`, closes the stream
  and timers while the tab is hidden and reopens them on return. The footer says
  which transport is active, and “reconnecting” appears only while a GET is
  failing;
- the screen is read-only: no mutation endpoint accepts the display token, the
  page sends no credentials, and theme/language switches are device-local;
- identity colours are precomputed server-side from the login and exposed as
  hex in member/roster/display views; the login and uid themselves are never
  returned to other members;
- scene JSON is validated server-side before every write (grid up to 24×24, at most
  300 primitives, 64 tokens, 64 points per primitive, coordinates snapped to
  0.5 of a cell). The editor saves with a per-scene `If-Match`, so one browser
  cannot silently overwrite another.

## Secret rotation and incident response

Secrets and where they live:

| Secret              | Location                                             | Rotate by                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Session signing key | `DCS_SESSION_SECRET` or `<data-dir>/.session-secret` | Replace the value/file and restart: every cookie and every `sessions.json` record becomes unusable (users sign in again)                                                                               |
| TOTP key            | `DCS_TOTP_KEY` or `<data-dir>/.totp-key`             | Restore the same key from its backup to keep TOTP; replacing it makes existing TOTP secrets and backup codes unusable (affected users recover by phrase or an administrator reset, which disable TOTP) |
| Account passwords   | `users/<uid>/user.json` (`passwordHash`)             | `PUT /api/auth/profile` (current password required), recovery flow, or the administrator                                                                                                               |
| Recovery phrases    | `users/<uid>/user.json` (`recoveryPhrase`)           | Profile/phrase endpoints (current password required) or the recovery flow (both rotate the hash and revoke other sessions)                                                                             |
| Recovery tokens     | `<data-dir>/tokens.json`                             | `recover/update` burns the used token; `revokeRecoveryTokensForUser` / password reset kills the rest; deleting the file is always safe                                                                 |
| Sessions            | `<data-dir>/sessions.json`                           | Logout (`{ "all": true }`), password/phrase change, admin password change; deleting the file logs everyone out                                                                                         |
| Share links         | `<data-dir>/shares.json` (hashes only)               | `DELETE /api/characters/{id}/share` (owner), deleting the sheet/account, or deleting the file revokes every link                                                                                       |

If an account may be compromised:

1. Sign in and use «Sign out everywhere» on `/settings` (or change the
   password — both revoke every session of the account).
2. Change the recovery phrase.
3. Check `/admin` for unexpected role/block changes; `lastLoginAt` shows the
   latest successful login.
4. If the sign-in key itself leaked, rotate `DCS_SESSION_SECRET` (all sessions
   are invalidated) and restart.
5. A leaked `data/` copy contains profile fields and password/phrase hashes:
   rotate both kinds of credentials; the hashes are salted `scrypt`, so they
   cannot be used directly, but user e-mails are exposed.

Startup logs report the data baseline preflight, recovery-phrase hashing and
any repair of a current-version sheet; password hashes are re-hashed on
successful sign-in, not at startup, and the offline `data:upgrade` prints its
own report. Anything unexpected in those logs is worth reading after an
upgrade.

## Data directory privacy

- Commit only code. `<data-dir>` — profiles, sheets, history logs, indexes,
  secrets — is runtime state and is never versioned.
- Party files (`parties/`) are shared by several accounts: they hold member
  uids, grants and GM documents. A `data/` copy therefore reveals the table
  graph; it contains no passwords, but treat it like the rest of the data
  directory. The invite code itself is not stored, only its HMAC.
- History files keep old values even after the owner removes them from the
  current sheet; the owner-only history screen has an explicit “clear history”
  action, and deleting the sheet/account removes the log. A share link with
  `includeHistory` exposes those old values (bounded, sanitized and filtered by
  the link's content permissions) to anyone holding the link; it is off by
  default.
- Destruction acts and the destruction journal (`<data-dir>/destruction/`) hold
  the subject/object identifiers, data categories, reason and date of a
  completed deletion — never logins, display names, e-mail addresses or
  sheet/table content. They are written after a real trash purge or expiry,
  kept for three years (Roskomnadzor order No. 179) and follow the same access
  and backup rules as the rest of the data directory; the daily cleanup removes
  records after three years. See
  [deployment.md](deployment.md#retention-the-policy-promises).
- Backups copy `<data-dir>` as a whole and are stored with the same care as
  credentials. A backup contains `.session-secret` and `.totp-key`, the
  destruction acts/journal, and personal data, so keep it encrypted, off the
  host and out of shared folders; the archive's `ops/dcs-backup.mjs` and the
  repository's `scripts/dcs-backup.sh` copy the whole directory. See
  [lan.md](lan.md) for the LAN backup procedure and the warnings.
- The Windows tray/desktop agent (`dcs-tray.exe`, `launcher.mjs
--desktop-agent`) stops the server before a backup, keeps the archive in the
  backup folder, and updates only `launcher.json` (port, version, backup
  timestamps — no credentials). Restore moves the current data directory to
  `.before-restore-*` and keeps it; the first-run password is read from
  `.initial-admin.txt` only on request and is held in UI memory, never written
  to logs, `desktop.json` or protocol events.
- Moving the data directory (`moveData`) is copy-then-switch: the old data and
  backup directories are deleted only after the manifest matches and the
  server answers health 200 on the new path; the transaction journal
  `data-move.json` next to `desktop.json` holds paths, counts and SHA-256
  hashes, not file contents or secrets. On failure the new copy stays for
  diagnostics and the old paths remain active. `.before-restore-*` copies are
  not deleted automatically by a move or by the uninstaller — remove them
  manually if they are no longer needed.
- Uninstalling keeps the data and backup directories by default. Deleting
  them requires an explicit interactive choice in `dcs-tray.exe
--uninstall-data`; a final backup can be written to a user-chosen folder
  (default `Documents\Digital Character Sheets Backups`, rotation off) before
  the deletion, and a failed backup cancels the data deletion. `/S` never
  deletes data or backups. The helper removes only the configured data/backup
  targets (and portable `app/data`), refuses roots, system folders, the app
  folder and its ancestors, and never follows symlinks. The LAN firewall rule
  is removed best-effort with UAC.
- Rotating `.session-secret` (or `DCS_SESSION_SECRET`) invalidates every
  outstanding cookie; see [deployment.md](deployment.md).

## Legal text and the data map

The privacy policy and the terms describe only what the code really processes.
Their structure lives in [`src/lib/legal/data-map.ts`](../src/lib/legal/data-map.ts):
data categories (account, mail contact, sheets, tables/scenes/screen, request
logs, rate-limit window, consent, sessions, destruction act), recipients (table
members, screen link holders, the operator) and retention periods (until
deletion, 14-day trash, 60-minute rate window, three-year consent fact,
three-year destruction act and journal, 14-day sessions, mail queue, backups). `tests/unit/legal-data-map.test.ts` checks every marker in the RU and
EN text of both documents, and enforces the version rule: the current
`PRIVACY_VERSION`/`TERMS_VERSION` must match the map, the full-text hash must
match the recorded history entry, and two versions cannot share one hash — so a
text edit without a version bump and a version bump without a text edit both
fail the gate. When you change what the code processes, update the map, the
document text and its version in the same change.

A private LAN instance may switch both documents off with
`legal.privacy.enabled=false` and `legal.terms.enabled=false` (the private
preset, [`dcs.config.private.example.json`](../dcs.config.private.example.json)):
the pages answer `404`, the consent gate is off, and a fresh data directory has
no `consents.jsonl`. The document texts and versions are not changed by that
switch; the operator remains responsible for the personal data. See
[lan.md](lan.md) and [deployment.md](deployment.md#instance-config).

## Related

- [architecture.md](architecture.md) — request flow and module layout
- [lan.md](lan.md) — LAN mode: plain HTTP, residual risks and operator guide
- [go-live.md](go-live.md) — public HTTPS launch checklist (not for LAN)
- [data-storage.md](data-storage.md) — on-disk layout, locks, atomic writes
- [api.md](api.md) — endpoints and statuses
- [admin.md](admin.md) — roles, first administrator, block/delete rules
- [deployment.md](deployment.md) — environment variables, secrets, backups
