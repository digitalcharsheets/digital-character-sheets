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

| Area | Files | Responsibility |
| --- | --- | --- |
| Account flows | [`src/lib/server-auth.ts`](../../src/lib/server-auth.ts) (1 735 lines) | Register, login and the sign-in gates, profile read/update, phrase, preferences, session snapshot, contact-email flags, password reset, account deletion (password + TOTP, no sudo), trash move and cascade. |
| Sign-in gates | [`src/lib/auth/login-gates.ts`](../../src/lib/auth/login-gates.ts) (132), [`src/lib/auth/second-factor-guard.ts`](../../src/lib/auth/second-factor-guard.ts) (74) | Maintenance, registration and staff-only modes before a session exists; the second-factor requirement and its challenge. |
| Second factors | [`src/lib/totp-service.ts`](../../src/lib/totp-service.ts) (286), [`src/lib/security/totp.ts`](../../src/lib/security/totp.ts), [`src/lib/security/two-factor-challenge.ts`](../../src/lib/security/two-factor-challenge.ts), [`src/lib/email-otp-service.ts`](../../src/lib/email-otp-service.ts) (146) | TOTP enrolment, verification, backup codes; the five-minute challenge; the six-digit email code. |
| Sessions and sudo | [`src/lib/security/sessions.ts`](../../src/lib/security/sessions.ts), [`src/lib/security/sudo.ts`](../../src/lib/security/sudo.ts), [`src/lib/security/require-sudo.ts`](../../src/lib/security/require-sudo.ts), [`src/lib/session.ts`](../../src/lib/session.ts) | Session registry keyed by `jti`, cookie helpers, the 10-minute sudo window bound to the session, the server guard. |
| Credentials | [`src/lib/security/password.ts`](../../src/lib/security/password.ts), `phrase.ts`, `scrypt.ts`, `password-policy.ts`, `phrase-policy.ts`, `tokens.ts`, `generate-secrets.ts` | scrypt hashing and rehashing (ADR 0005), password and phrase policy, one-time tokens and secret generation. |
| Guards | [`src/lib/security/csrf.ts`](../../src/lib/security/csrf.ts), `rate-limit.ts`, `payload.ts`, `paths.ts`, `timing.ts`, `csp.ts` | Origin check for mutations, per-account and per-IP limits, payload validation, constant-time comparison, CSP. |
| Account continuity | [`src/lib/account-reservations.ts`](../../src/lib/account-reservations.ts) (319), [`src/lib/user-role.ts`](../../src/lib/user-role.ts) (25) | Login/contact reservation after deletion (no silent re-registration), role normalisation. |
| Routes | `src/app/api/auth/**` (28 handlers), `src/app/login`, `src/app/reset-password`, `src/app/verify-email` | Sign-in, register, session, 2FA, recovery, email contact, sudo re-auth, profile delete; the login and recovery screens. |

## Public entry

There is no identity entry yet: the routes and the pages import
`@/lib/server-auth` and the security modules directly, and other systems do the
same (`admin` reads the profile, `parties` resolves the uid from the session).
The kernel also reaches back into the domain: `src/lib/api/profile-delete.ts`
imports `server-auth` to delete an account — the one `kernel → identity` edge in
the allowlist. `src/lib/api/totp.ts` imports the TOTP failure type from
`totp-service.ts`, which is not yet mapped to identity: filing it under identity
before the entry exists would make that a second edge.

The target is `src/lib/identity/index.ts` with `login/`, `recovery/`,
`sessions/`, `second-factor/`, `account/` and `totp/` behind it;
`server-auth.ts` becomes a thin re-export while callers move. The
`kernel → identity` edge disappears when the profile-delete handler takes the
deletion from an app adapter or from the identity entry.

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
  constant-time.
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

The allowed dependencies are `kernel` and `mail`. In practice `server-auth.ts`
also imports `characters` (storage, sheet order, share revocation) and
`parties` (account-deletion cascade) and records consents through
`compliance`; wave 3 either moves that orchestration into the HTTP adapter or
adds the dependency consciously. `mail` sends the letters the flows need, and
`admin` builds on identity's profile and role.

## Gates and tests

- `npm run systems:check` lists identity in `scripts/systems/systems.json`
  (`documented` today, `enforced` after wave 3); new files stay within the
  800-line budget.
- Sign-in, registration, recovery, session, sudo, 2FA and account deletion are
  covered by `tests/unit/auth/` (7 files), `tests/unit/api/auth-*.test.ts`,
  `tests/unit/api/re-auth.test.ts`, `tests/unit/api/two-factor-login.test.ts`,
  `tests/unit/account-deletion.test.ts`, `tests/unit/session.test.ts`,
  `tests/unit/totp.test.ts`, `tests/unit/security/sudo.test.ts`,
  `tests/unit/security/two-factor-challenge.test.ts`,
  `tests/unit/security/email-otp-store.test.ts`,
  `tests/unit/security/generate-secrets.test.ts`.
- The smoke suite signs in, changes the phrase, recovers access, deletes an
  account, checks the login rate limit and the TOTP setup/enable/sign-in path
  over HTTP.
- `tests/unit/legal-data-map.test.ts` pins the consent and privacy version
  rules that identity writes.

## Known debt

- `server-auth.ts` (1 735) mixes registration, login, recovery, sessions,
  second factor and account deletion; `login/page.tsx` (1 394) still holds the
  whole login screen state.
- No public entry, and the kernel imports the domain through
  `src/lib/api/profile-delete.ts`.
- `shares.ts` is listed in the paths of both characters and identity; the owner
  is characters, and the identity entry is removed in wave 3.
- `totp-service.ts` and `email-otp-service.ts` live in the `src/lib` root and
  are not mapped to identity yet; the `api/totp.ts` type import is why mapping
  them has to wait for the entry.
- Part of `security/` (`email-otp-store.ts`, `second-factors.ts`) is identity
  or mail policy living in the kernel layer.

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
