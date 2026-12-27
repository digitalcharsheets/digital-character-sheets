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
queue. The channel's HTTP error (`503 mail_disabled` / `mail_unavailable`)
lives in `channel.ts`, not in the kernel API helpers.

## Current files

| Area                | Files                                                                                                                                                                                                                                                                                                                                                                                                                                            | Responsibility                                                                                                                                                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Entry               | [`src/lib/mail/index.ts`](../../src/lib/mail/index.ts)                                                                                                                                                                                                                                                                                                                                                                                           | The only import path for consumers: configuration, address, index, queue, transport, flows, templates and channel errors. The boot sequence loads `worker.ts` by its path, because the worker starts before anything imports the entry.          |
| Configuration       | [`src/lib/mail/config.ts`](../../src/lib/mail/config.ts) (161)                                                                                                                                                                                                                                                                                                                                                                                   | `mail.enabled` and SMTP settings from the instance config, read once per process.                                                                                                                                                                |
| Channel errors      | [`src/lib/mail/channel.ts`](../../src/lib/mail/channel.ts)                                                                                                                                                                                                                                                                                                                                                                                       | `mailChannelError`: one 503 answer with a machine `reason` for the mail endpoints.                                                                                                                                                               |
| Queue and transport | [`src/lib/mail/outbox.ts`](../../src/lib/mail/outbox.ts) (702), [`src/lib/mail/worker.ts`](../../src/lib/mail/worker.ts) (252), [`src/lib/mail/transport.ts`](../../src/lib/mail/transport.ts) (152)                                                                                                                                                                                                                                             | Durable outbox, pause/retry/status, the background worker and the SMTP client. `mail/events.jsonl` uses `appendText`; queue moves use `movePath`; the dev `file` transport writes `mail/preview/<id>.eml` through `writeTextAtomic` (no `.bak`). |
| Address and tokens  | [`src/lib/mail/address.ts`](../../src/lib/mail/address.ts) (106), [`src/lib/mail/email-index.ts`](../../src/lib/mail/email-index.ts) (167), [`src/lib/mail/tokens.ts`](../../src/lib/mail/tokens.ts) (287)                                                                                                                                                                                                                                       | Address normalisation (the canonical `normalizeEmail` lives in the kernel `ids.ts`), the verified-address → uid index (written under the data lock), hashed single-use tokens and their pruning.                                                 |
| Flows               | [`src/lib/mail/verify-flow.ts`](../../src/lib/mail/verify-flow.ts) (91), [`src/lib/mail/reset.ts`](../../src/lib/mail/reset.ts) (178), [`src/lib/mail/login-change.ts`](../../src/lib/mail/login-change.ts) (105), [`src/lib/mail/security-notify.ts`](../../src/lib/mail/security-notify.ts) (69), [`src/lib/mail/notify-user.ts`](../../src/lib/mail/notify-user.ts) (106), [`src/lib/mail/campaign.ts`](../../src/lib/mail/campaign.ts) (103) | Verification, password reset, login/contact change, security notices, user notifications and the service campaign.                                                                                                                               |
| Text                | [`src/lib/mail/messages.ts`](../../src/lib/mail/messages.ts) (120), `messages.en.ts` (110), [`src/lib/mail/locale.ts`](../../src/lib/mail/locale.ts) (23), `templates/` (6 files, 332)                                                                                                                                                                                                                                                           | Bilingual letter bodies and the plain-text/HTML template layout.                                                                                                                                                                                 |
| Routes              | `src/app/api/auth/email/**`, `src/app/api/auth/email-otp`, `src/app/api/auth/recover/email/**`, `src/app/api/admin/mail/**`, `src/app/api/admin/users/[uid]/email/**`                                                                                                                                                                                                                                                                            | Address verification and removal, sign-in code, reset request/confirm, admin queue status, pause, test letter, campaign, bounce reset and resend.                                                                                                |

## Public entry

[`src/lib/mail/index.ts`](../../src/lib/mail/index.ts) re-exports the whole
system, and every consumer — identity flows, admin routes, the pages that
render a letter — imports `@/lib/mail`. A deep import into `src/lib/mail/**`
fails `npm run systems:check`.

The kernel no longer knows the channel: the mail error helper moved out of
`src/lib/api/mail.ts` into `mail/channel.ts`, `security/second-factors.ts`
takes the runtime configuration as an argument instead of looking it up, and
the canonical address normaliser moved into the kernel `ids.ts` (both identity
and mail use it). `kernel → mail` is zero.

## Invariants

- The channel is off by default: `mail.enabled` in the instance config switches
  it on, is read once per process and needs a restart to change. Sign-in,
  registration and sheets never depend on it.
- `contactEmail` is copied from an email-looking login at registration or
  added manually in the profile; the profile has no separate `email` field and
  the address never authenticates on its own. Profiles are read at schema 9:
  the old `email` login alias and `migratedFrom*` were removed from profile 8
  by `data:upgrade`, and startup no longer normalizes older profiles (the
  preflight stops on them). `contactEmailSource: 'login-migration'` stays in
  the type union only for profiles that already carry it.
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
- The system reads the profile through the kernel reader (`readStoredUser`);
  the flows get the user record from their caller, so mail never imports
  identity.

## Consumers and dependencies

`identity` drives every flow (verification, reset, sign-in code, contact
change, notices) and passes the runtime configuration and the profile to the
mail functions; `admin` reads the queue status and can pause, test and send a
campaign. The allowed dependencies are storage and the kernel; the system has no
outgoing cross-system import today. The background worker is started by the
boot sequence after the data baseline preflight and startup maintenance, so the
first letter never sees an old-version profile.

## Gates and tests

- `npm run systems:check` lists mail as `enforced`: no import outside the
  kernel, no deep import into its folder, new files at most 800 lines.
- Unit tests: `tests/unit/mail/` (10 files: config, outbox, worker, transport,
  email tokens, email index, email card form, login change, security notices,
  contact migration), `tests/unit/mail-address.test.ts`,
  `tests/unit/policy-mail.test.ts`, `tests/unit/email-otp-store.test.ts`.
- Integration tests with a local SMTP server: `tests/integration/mail-smtp.test.ts`,
  `tests/integration/mail-verify-flow.test.ts`,
  `tests/integration/mail-email-otp.test.ts`.
- `scripts/legal/scan.mjs` and the policy tests cover the data-map/retention
  statements about letters and addresses.

## Known debt

- `outbox.ts` (702) is close to the budget and carries queue, retry, pause and
  status in one module.
- The letter templates are re-exported from the entry because three routes
  compose one-off letters (`admin/mail/test`, `2fa/request`,
  `email/remove`); a later change can give each flow a mail function and drop
  the template exports.
- The worker still resolves the profile by uid at send time; the address is
  re-read from the profile, not frozen into the queue entry, so a letter
  follows a contact change that happened while it was queued.

## Related

- [systems.md](../systems.md) — the map, dependency rules and owners.
- [mail.md](../mail.md) — the channel in user-facing detail.
- [adr/0006-mail-channel.md](../adr/0006-mail-channel.md) — why the address
  comes from the login and the channel is an option.
- [security.md](../security.md) — the token and rate-limit rules.
- [api.md](../api.md) — the mail endpoints.
