---
title: "Mail"
description: "The optional email channel as a system: contact address, verification, reset, queue, transport and letters"
---

# Mail

The mail system is the optional email channel: it confirms a contact address,
sends password-reset and sign-in codes, notifies the owner about account
changes and delivers an administrator's service letter. The channel is off by
default and is an instance option, not a dependency of sign-in, registration
or sheets: without it the application works exactly the same.

## Overview

There is no email login and no separate email input. When the login itself is
an address, it is copied to `contactEmail`; a user may also add an address in
the profile. A verified address is unique and indexed, a bounced address stops
receiving letters, and every letter that carries a token carries a single-use
token, stored hashed and expiring on its own schedule.

The system is split into four layers: **configuration** (`config.ts`: whether
the channel is on and what the SMTP settings are), **composition**
(`templates/`, `messages.*`, `reset.ts`, `verify-flow.ts`, `login-change.ts`,
`security-notify.ts`, `notify-user.ts`, `campaign.ts`), **transport**
(`transport.ts`: SMTP) and **queue** (`outbox.ts` + `worker.ts`: durable queue,
pause, retry and status). The admin mail tab reads and controls only that
queue.

## Current files

| Area | Files | Responsibility |
| --- | --- | --- |
| Configuration | [`src/lib/mail/config.ts`](../../src/lib/mail/config.ts) (161) | `mail.enabled` and SMTP settings from the instance config, read once per process. |
| Queue and transport | [`src/lib/mail/outbox.ts`](../../src/lib/mail/outbox.ts) (720), [`src/lib/mail/worker.ts`](../../src/lib/mail/worker.ts) (248), [`src/lib/mail/transport.ts`](../../src/lib/mail/transport.ts) (147) | Durable outbox, pause/retry/status, the background worker and the SMTP client. |
| Address and tokens | [`src/lib/mail/address.ts`](../../src/lib/mail/address.ts) (106), [`src/lib/mail/email-index.ts`](../../src/lib/mail/email-index.ts) (167), [`src/lib/mail/tokens.ts`](../../src/lib/mail/tokens.ts) (287) | Address normalisation, the verified-address → uid index (written under the data lock), hashed single-use tokens and their pruning. |
| Flows | [`src/lib/mail/verify-flow.ts`](../../src/lib/mail/verify-flow.ts) (91), [`src/lib/mail/reset.ts`](../../src/lib/mail/reset.ts) (178), [`src/lib/mail/login-change.ts`](../../src/lib/mail/login-change.ts) (105), [`src/lib/mail/security-notify.ts`](../../src/lib/mail/security-notify.ts) (69), [`src/lib/mail/notify-user.ts`](../../src/lib/mail/notify-user.ts) (106), [`src/lib/mail/campaign.ts`](../../src/lib/mail/campaign.ts) (103) | Verification, password reset, login/contact change, security notices, user notifications and the service campaign. |
| Text | [`src/lib/mail/messages.ts`](../../src/lib/mail/messages.ts) (120), `messages.en.ts` (110), [`src/lib/mail/locale.ts`](../../src/lib/mail/locale.ts) (23), `templates/` (6 files, 332) | Bilingual letter bodies and the plain-text/HTML template layout. |
| Routes | `src/app/api/auth/email/**`, `src/app/api/auth/email-otp`, `src/app/api/auth/recover/email/**`, `src/app/api/admin/mail/**`, `src/app/api/admin/users/[uid]/email/**` | Address verification and removal, sign-in code, reset request/confirm, admin queue status, pause, test letter, campaign, bounce reset and resend. |

## Public entry

`src/lib/mail` has no `index.ts`: routes import `config`, `outbox`,
`transport` and the flows by path, and the kernel imports `mail/config` and
`mail/address` directly. Wave 3 adds `src/lib/mail/index.ts` as the single
entry and moves the two kernel call sites behind it: `api/mail.ts` (the error
mapping) and `security/second-factors.ts` (which already accepts the mail
sender as a parameter and only keeps the default configuration lookup).

## Invariants

- The channel is off by default: `mail.enabled` in the instance config switches
  it on, is read once per process and needs a restart to change. Sign-in,
  registration and sheets never depend on it.
- `contactEmail` is derived from the login or added manually in the profile;
  the legacy v1/v2 `email` field is a login alias and never a trusted contact.
- A verified address is unique: `<data-dir>/index/emails.json` maps it to one
  uid and is updated under the data lock.
- Verification and reset tokens are single-use, stored hashed, delivered in
  the URL fragment or a form POST (a `GET` never consumes them) and pruned
  after their lifetime. Requesting a new token revokes the previous one.
- Rate limits are per account and per IP (for example one verification letter
  per 60 seconds, five per 15 minutes and five per day per account, twenty per
  hour per IP); the reset endpoint always answers the same way.
- A bounced address keeps its owner but receives nothing until an administrator
  clears the status or the address changes.
- Letters contain no credentials and no session tokens; the log never gets a
  full address or an SMTP password.
- The queue is durable: a letter is stored before it is sent, retried on
  failure, and pausing the worker stops delivery without losing the queue.

## Consumers and dependencies

`identity` drives every flow (verification, reset, sign-in code, contact
change, notices) and reads the runtime configuration to decide whether the
channel is available; `admin` reads the queue status and can pause, test and
send a campaign. The allowed dependency is the kernel only. Today
`notify-user.ts`, `reset.ts` and `worker.ts` import `getStoredUser` from
`@/lib/identity`, which is a `mail → identity` edge to be replaced by an injected
lookup during wave 3, and the kernel keeps three `kernel → mail` imports
(`api/mail.ts`, `security/second-factors.ts`, `user-schema.ts`).

## Gates and tests

- `npm run systems:check` lists mail in `scripts/systems/systems.json`
  (`documented` today, `enforced` after wave 3); new files stay within the
  800-line budget.
- Unit tests: `tests/unit/mail/` (10 files: config, outbox, worker, transport,
  tokens, email index, address, login change, security notices, contact
  migration), `tests/unit/mail-address.test.ts`,
  `tests/unit/email-otp-store.test.ts`.
- Integration tests with a local SMTP server: `tests/integration/mail-smtp.test.ts`,
  `tests/integration/mail-verify-flow.test.ts`,
  `tests/integration/mail-email-otp.test.ts`.
- `scripts/legal/scan.mjs` and the policy tests cover the data-map/retention
  statements about letters and addresses.

## Known debt

- No public entry; `mail/config` is imported from the kernel, from the
  identity and admin flows and from the routes.
- The runtime configuration is read as a default parameter in
  `security/second-factors.ts`, so the kernel knows the channel.
- `mail → identity` imports for the stored-user lookup break the intended
  direction.
- `outbox.ts` (720) is close to the budget and carries queue, retry, pause and
  status in one module.

## Related

- [systems.md](../systems.md) — the map, dependency rules and owners.
- [mail.md](../mail.md) — the channel in user-facing detail.
- [adr/0006-mail-channel.md](../adr/0006-mail-channel.md) — why the address
  comes from the login and the channel is an option.
- [security.md](../security.md) — the token and rate-limit rules.
- [api.md](../api.md) — the mail endpoints.
