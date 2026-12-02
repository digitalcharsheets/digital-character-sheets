---
title: "ADR 0007: two-step sign-in with email codes as the second factor"
description: "ADR: a five-minute signed challenge between the password and the session, plus a hashed six-digit code by mail that can stand alone as the second factor"
---

# ADR 0007: two-step sign-in with email codes as the second factor

- **Status:** accepted
- **Date:** 2026-12-02
- **Deciders:** project owner, implementation
- **Supersedes:** none (extends [ADR 0006](0006-mail-channel.md))

## Context

Sign-in asked for the password and, in the same request, for a TOTP code. The
mail channel (ADR 0006) gave every account a verified contact address, so a
second factor by mail became possible — and it needed a different shape: the
user cannot know in advance which method to use, and the code has to be
requested after the password is verified, otherwise a stranger could make the
server send letters.

Two-step sign-in is the usual solution, but it adds a state between "password
verified" and "session created" that must not become a way in: a replayed or
forged cookie, a leaked challenge, or a second factor configured but unusable
must never degrade into a password-only login.

## Decision

1. **The password step creates no session.** A correct password for an account
   with any second factor answers `200 { twoFactorRequired: true, methods }` and
   sets a five-minute `dcs_2fa` cookie: `<uid>.<exp>.<jti>.<hmac>`, signed with
   the session secret under the `2fa:` domain, `HttpOnly`, `SameSite=Lax`,
   `Secure` with the `__Host-` prefix in production. The methods list exists
   only after the password, so nothing about the account leaks earlier.
2. **The session is created on the second step only.** `POST /api/auth/2fa/verify`
   takes the uid from the signed cookie, never from the body, checks a TOTP or
   email code and only then sets `__Host-dcs_session`. The challenge is
   single-use (a record in `security/two-factor-challenges.json`), and a new
   challenge for the same account deletes the previous one.
3. **The code is hashed and bound to the account state.** Six digits from
   `crypto.randomInt`, ten minutes, one active code per account, five attempts,
   accepted once. Only `HMAC-SHA256(secret, "email-otp:<uid>:<binding>:<code>")`
   is written, where `binding` is a digest of the contact address and the
   password hash: changing either invalidates outstanding codes without an
   explicit revocation step.
4. **Email codes may be the only second factor.** This is the owner's product
   decision: the alternative (requiring TOTP first) would mean every user of the
   feature has to keep an authenticator app. The cost is that losing the mailbox
   closes the sign-in, so the settings card warns about it and the recovery
   phrase stays the escape hatch. Recovery by phrase and an administrator
   password reset disable both factors.
5. **Fail closed.** If a factor is configured but unusable (mail off, address
   unverified or bounced, pending address change, missing TOTP key), the answer
   is `503 totp_unavailable` or `403 method_unavailable`. A password-only login
   never happens by accident.
6. **The inline code keeps working.** A client that sends `totpCode` with the
   password is verified in one step, so older clients and scripts are not broken
   by the new flow.
7. **No links in the letter.** The code is typed on the sign-in page; a link
   would turn the factor into a magic link with a different threat model
   (phishing, forwarding, mail scanners that open links).

## Consequences

- `user.json` moves to schema v8 with `emailOtpEnabled` / `emailOtpEnabledAt`;
  the migration only adds the "off" default. The v6→v7 contact copy is now
  bound to v7 so a later schema step cannot resurrect a deleted address.
- Two files appear under `<data-dir>/security/`: the code store and the
  challenge registry. Both hold no plaintext secrets and are pruned on read and
  write.
- `POST /api/auth` changes its contract for second-factor accounts
  (`two_factor_required` instead of `totp_required`); the bundled UI is updated
  in the same change. API clients keep the one-step path.
- Rate limits grow: sending (60 s, 5/15 min, 5/day per account, 20/hour per IP)
  and checking (10/15 min per account, 30 per IP) are separate, so a leaked
  password cannot be turned into a letter flood.
- Residual risk: the mailbox becomes an authentication factor, and the domain
  owner can complete a sign-in. Documented in `docs/security.md`.
