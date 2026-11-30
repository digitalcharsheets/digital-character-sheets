---
title: "ADR 0006: optional email channel via `contactEmail`"
description: "ADR: an optional mail channel keyed by contactEmail copied from the login, with a config switch and no separate email input"
---

# ADR 0006: optional email channel via `contactEmail`

- **Status:** accepted
- **Date:** 2026-11-30
- **Deciders:** project owner, implementation
- **Supersedes:** none

## Context

The app had no mail at all: the policy explicitly said email was not requested
and no letters were sent. Users needed address verification, password recovery
without the recovery phrase, and operator notices about account changes. Adding
an email login or a separate email field would duplicate identity and invite
phishing-like flows; the login, `username`, must stay the only identity.

The instance is self-hosted, single-process, file-backed. A real SMTP server is
owned by the operator; tests cannot depend on it. Mail must be possible to turn
off without losing data or breaking sign-in.

## Decision

1. **`contactEmail` is a contact, not an identity.** If the login is an email
   address, it is copied to `contactEmail` (registration, v6→v7 migration, email
   login change). There is no separate email input and no email authentication.
2. **Verification is explicit.** The address becomes a recovery channel only
   after a single-use token sent to it is confirmed by `POST`; the link keeps
   the token in the fragment and `GET` never consumes it.
3. **One verified address belongs to one account.** A derived index
   (`index/emails.json`) is rebuilt on startup and updated under the data lock.
4. **Mail is an instance option.** `mail.enabled` defaults to `false`; a config
   without the block means "off". Turning it off keeps the fields, flags and
   index and stops the worker; turning it on does not require re-verification.
   SMTP secrets live only in the gitignored, `0600` local config.
5. **Sending is queued.** Routes only enqueue a rendered letter; a worker with
   backoff, bounce handling and retention sends it. Tokens and addresses are
   hashed or minimal on disk: `sent/` stores metadata only.
6. **Tests use a fake transport, the file transport or an in-process
   `smtp-server`**; `npm run verify` never needs a real mailbox.

## Consequences

- A verified mailbox becomes a full recovery channel: reset also removes TOTP
  and backup codes (see [security.md](../security.md)). This residual risk is
  accepted and documented in the letter and the policy.
- The legacy `email` field is never trusted as a contact; old profiles keep it
  only as a login alias.
- Mail can be disabled at any time without a migration; data and verification
  flags remain, the queue freezes.
- Product mail, opt-in, unsubscribe, email OTP and DSN processing remain out of
  scope (see the project backlog).

## Related

- [mail.md](../mail.md) — the channel, flows and operations
- [data-storage.md](../data-storage.md) — profile schema v7 and `mail/`
- [security.md](../security.md) — invariants and residual risk
- [deployment.md](../deployment.md) — config and secrets
