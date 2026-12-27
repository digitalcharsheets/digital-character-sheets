---
title: "Identity and auth"
description: "Accounts and sessions as a system: registration, sign-in, two-factor, recovery, sudo and account deletion"
---

# Identity and auth

The identity system owns the account: the profile record, credentials, the
session, the second factor, recovery, the sudo window, consents and account
deletion. It answers "who is this request from" for every other system; the
sheet, table, admin and mail code only ever reads a uid that identity resolved
from the session cookie.

## Overview

Sign-in is a two-step flow: the password (or the email sign-in code) opens a
short-lived signed challenge, and the second factor — a TOTP code, a backup
code or a six-digit code by mail — turns that challenge into a session. A
session is a signed cookie carrying `jti`, registered server-side, so logout,
blocking, a password change or a recovery revokes it immediately.

Around that core sit the account lifecycle (registration gates, the recovery
phrase, password reset by mail, account deletion and its 14-day trash), the
10-minute **sudo** window for protected settings, and the consent record for
the privacy policy and the terms. `security/` supplies the primitives — scrypt
hashing, session registry, sudo, CSRF, rate limits, tokens, TOTP, CSP — and
belongs to the kernel; identity composes them into flows.

## Current files

| Area                   | Files                                                                                                                                                                                              | Responsibility                                                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry                  | [`src/lib/identity/index.ts`](../../src/lib/identity/index.ts) (87)                                                                                                                                | One server entry: the 18 actions and 15 types that used to be exported by `server-auth.ts`, including the own-account deletion handler.                                                  |
| Shared internals       | [`src/lib/identity/internal.ts`](../../src/lib/identity/internal.ts) (190)                                                                                                                         | `AuthResult`, `touchLastLogin`, `persistNewAccount` — what several flows use; not re-exported.                                                                                           |
| Login and registration | [`src/lib/identity/login/sign-in.ts`](../../src/lib/identity/login/sign-in.ts) (272), [`src/lib/identity/login/register.ts`](../../src/lib/identity/login/register.ts) (96)                        | `authenticateUser` (password + gates + optional inline TOTP), `rehashPassword`, `accountExists`, `registerUser`.                                                                         |
| Second factor          | [`src/lib/identity/second-factor/totp.ts`](../../src/lib/identity/second-factor/totp.ts) (129), [`src/lib/identity/second-factor/verify.ts`](../../src/lib/identity/second-factor/verify.ts) (140) | `verifyTotpForLogin` (shared by the one-step and two-step paths), `verifySecondFactor` for the challenge, backup codes and the email-code path.                                          |
| Account                | [`src/lib/identity/account/profile.ts`](../../src/lib/identity/account/profile.ts) (249), `preferences.ts` (78), `deletion.ts` (174), `service-admin.ts` (85), `delete-route.ts` (98)              | Profile read/update, character order and language, account deletion (password + TOTP, no sudo), the first-service-admin constructor and the HTTP handler for `/api/auth/profile/delete`. |
| Recovery               | [`src/lib/identity/recovery/phrase.ts`](../../src/lib/identity/recovery/phrase.ts) (139), `verify.ts` (124), `reset.ts` (130), `migrate.ts` (58)                                                   | Recovery phrase set/change, phrase verification, token-based credential reset and the plaintext-phrase rehash kept for compatibility.                                                    |
| Session snapshot       | [`src/lib/identity/sessions/snapshot.ts`](../../src/lib/identity/sessions/snapshot.ts) (41)                                                                                                        | `toLocalUser`: the profile snapshot `GET /api/auth/session` returns.                                                                                                                     |
| Sign-in gates          | [`src/lib/auth/login-gates.ts`](../../src/lib/auth/login-gates.ts) (132), [`src/lib/auth/second-factor-guard.ts`](../../src/lib/auth/second-factor-guard.ts) (74)                                  | Maintenance, registration and staff-only modes before a session exists; the second-factor requirement.                                                                                   |
| Second-factor services | [`src/lib/totp-service.ts`](../../src/lib/totp-service.ts) (286), [`src/lib/email-otp-service.ts`](../../src/lib/email-otp-service.ts) (146)                                                       | TOTP enrolment, backup codes and the six-digit email code; the failure vocabulary lives in [`security/totp.ts`](../../src/lib/security/totp.ts) (kernel).                                |
| Account continuity     | [`src/lib/account-reservations.ts`](../../src/lib/account-reservations.ts) (319)                                                                                                                   | Login/contact reservation after deletion (no silent re-registration).                                                                                                                    |
| Routes                 | `src/app/api/auth/**` (28 handlers)                                                                                                                                                                | Sign-in, register, session, 2FA, recovery, email contact, sudo re-auth, profile delete.                                                                                                  |

## Public entry

[`src/lib/identity/index.ts`](../../src/lib/identity/index.ts) is the only
import path for consumers: routes, `admin`, `mail`, `transfer` and the
`startup` bootstrap take the account actions and their types from it, and
`npm run systems:check` fails a deep import into `src/lib/identity/`.

The kernel no longer imports the domain: the own-account deletion handler moved
from `src/lib/api/profile-delete.ts` into
`src/lib/identity/account/delete-route.ts`, and the TOTP failure vocabulary
moved from the service into `src/lib/security/totp.ts` (kernel), so
`kernel → identity` is zero and the allowlist entry is gone.

## Invariants

- The uid is resolved from the signed session cookie only; a `userId` in a
  query or body is ignored. A blocked, deleted or trashed account has no valid
  session.
- The session cookie is HMAC-signed and carries `jti`; live sessions are
  registered in `<data-dir>/sessions.json`. Logout, a password or phrase
  change, a password reset and blocking revoke the record, so the cookie dies
  at once.
- Sudo is a separate 10-minute window (`__Host-dcs_sudo`, 600 seconds) bound to
  the session `jti`. It is not extended by actions and is cleared by credential
  changes. Account deletion deliberately does not accept sudo: it always needs
  the current password and a TOTP or backup code.
- Passwords and the recovery phrase are scrypt hashes (ADR 0005); an old hash
  is transparently rehashed on successful sign-in. Comparisons are
  constant-time. A plaintext recovery phrase is still accepted: it is hashed on
  successful verification and by the startup pass (`hashLegacyRecoveryPhrases`),
  so a copied `user.json` never contains the phrase. The legacy rehash module
  [`recovery/migrate.ts`](../../src/lib/identity/recovery/migrate.ts) stays for
  that compatibility.
- `user.json` is read and written at schema 9 only. Profile 8 is converted
  offline by `data:upgrade` (`email` → `username` when no login exists, removal
  of `email`, `originalFirebaseId` and `migratedFrom*`, hashing a plaintext
  recovery phrase); the runtime does not normalize or rewrite an older or newer
  profile, and the startup preflight stops the server before maintenance when
  one is present ([data-storage.md](../data-storage.md#data-baseline-and-the-offline-upgrade),
  ADR 0013). Current-version profiles still get missing optional fields filled
  at startup; credentials are never invented.
- The second-factor challenge is a five-minute signed value; a code is verified
  server-side and consumed. Enrolment, disabling and backup codes are
  owner-only — no administrator can read or change another account's second
  factor.
- Recovery tokens are single-use, stored hashed, expire (mail reset 30 minutes,
  email verification 24 hours), and a reset revokes every session, TOTP and
  backup code.
- Mutations reject a foreign `Origin`/`Sec-Fetch-Site`; login, recovery and
  email traffic are rate limited per account and per IP.
- Registration and login honour the instance gates (registration open,
  staff-only, maintenance) and the login/contact reservations left by deleted
  accounts.
- The consent record stores the accepted policy version; the right of access
  and deletion are available before consent is given.

## Consumers and dependencies

The allowed dependencies are `storage`, `kernel`, `mail`, `characters`,
`parties` and `compliance`: account deletion revokes the account's share links (characters)
and cascades the owner's tables (parties), and the flows record the consent
version in the compliance journal. `mail` sends the letters the flows need;
`admin` builds on identity's profile and role, and `transfer` reads the profile
for the import envelope.

The dependency on `characters` and `parties` is not cosmetic: both cascades run
inside the deletion under the data lock, so splitting them into the HTTP
adapter would change the order of side effects. The alternative — moving the
deletion orchestration out of identity — remains a candidate for a later wave,
not a silent change here.

## Gates and tests

- `npm run systems:check` lists identity as `enforced`: no import outside the
  allowed list, no deep import into its folder, new files at most 800 lines.
- Sign-in, registration, recovery, session, sudo, 2FA and account deletion are
  covered by `tests/unit/auth/` (8 files), `tests/unit/api/auth-*.test.ts`,
  `tests/unit/api/re-auth.test.ts`, `tests/unit/api/two-factor-login.test.ts`,
  `tests/unit/account-deletion.test.ts`, `tests/unit/session.test.ts`,
  `tests/unit/totp.test.ts`, `tests/unit/security/sudo.test.ts`,
  `tests/unit/security/two-factor-challenge.test.ts`,
  `tests/unit/security/email-otp-store.test.ts`,
  `tests/unit/security/generate-secrets.test.ts`.
- The smoke suite signs in, changes the phrase, recovers access, deletes an
  account, checks the login rate limit and the TOTP path over HTTP.
- `tests/unit/legal-data-map.test.ts` pins the consent and privacy version
  rules that identity writes.

## Known debt

- `totp-service.ts` and `email-otp-service.ts` still live in the `src/lib`
  root (their path entries are in the identity map, but the files are not in
  the folder yet).
- Part of `security/` (`email-otp-store.ts`, `second-factors.ts`) is identity
  or mail policy living in the kernel layer.
- `src/lib/auth/` contains the sign-in gates; they are mapped to identity but
  the folder name predates the system.

## Related

- [systems.md](../systems.md) — the map, dependency rules and owners.
- [security.md](../security.md) — the threat model and the session, sudo and
  hashing rules.
- [api.md](../api.md) — the auth endpoints and status codes.
- [adr/0001-credentials-and-sessions.md](../adr/0001-credentials-and-sessions.md),
  [adr/0005-scrypt-parameters.md](../adr/0005-scrypt-parameters.md),
  [adr/0007-two-step-sign-in.md](../adr/0007-two-step-sign-in.md) — the
  decisions behind the flows.
- [mail.md](../mail.md) — the letters and codes the flows use.
