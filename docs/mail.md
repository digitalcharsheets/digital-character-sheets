---
title: "Mail channel"
description: "Optional email channel: contactEmail, verification, reset, security/service letters, queue and operations"
---

# Mail channel

The optional email channel confirms an address, resets a password, sends
security notices about account changes and lets an administrator send a
service letter. It is **off by default** and is an instance option, not a
migration: `mail.enabled` in the instance config switches it on, and the value
is read once per process, so changing it needs a restart. Sign-in, registration
and sheets never depend on mail.

## Where the address comes from

There is no separate email input and no email login. If the login itself is an
email address, it is copied to `contactEmail`:

- at registration, without a verification mark (`contactEmailSource:
"login-registration"`);
- when the login is changed to an email (`login-change`);
- when the user adds an address in the profile (`manual-add`).

`login-migration` is a historical `contactEmailSource` value that is no longer
produced; it stays in the type union for profiles that already carry it. The
profile has no separate `email` field: profile 8's `email` login alias was
removed by `data:upgrade` when the profile was moved to schema 9. `contactEmail`
survives a change to a non-email login and is shown (but not operable) when
mail is disabled.

A verified address is unique: `index/emails.json` maps it to one uid, updated
under the data lock. A bounced address keeps the owner but stops receiving
letters until an administrator clears the status or the address changes.

## Flows

Verification is user-initiated. `POST /api/auth/email/verify/request` sends a
single-use 24-hour link to `pendingContactEmail` or `contactEmail`; the token
lives in the URL fragment (`/verify-email#token=...`), so a `GET` never consumes
it and only the button's `POST` does. One letter per 60 seconds, five per 15
minutes and five per day per account, twenty per hour per IP; a new request
revokes the previous token.

Password reset (`POST /api/auth/recover/email/request`) accepts a login or a
verified email, always answers the same way, and sends a 30-minute link. The
confirmation sets a new password, **removes TOTP and backup codes**, revokes
every session and all recovery/email tokens, and does not create a session.
Only a verified, non-blocked, non-bounced address receives it.

A login change where the old or the new login is an email requires the current
password and, with TOTP enabled, a current code. A new address waits in
`pendingContactEmail`; the current contact stays active, the old address is
notified, and confirmation moves the contact, updates the index, revokes the
other sessions and notifies both sides. With mail disabled the new address is
copied immediately without verification and without letters.

`POST /api/auth/email/remove` clears `contactEmail`, pending fields, the index,
tokens and queued letters. It requires the password and, when enabled, a current
two-factor code, and works even when mail is disabled — it is a data-deletion
right.

After removal the address can be added again with `POST /api/auth/email/add`
without renaming the login: the address goes to `pendingContactEmail`, a
verification letter is queued, and the contact appears only after the link is
confirmed. The same strong re-authentication applies. The profile card also
offers «send again» after the 60-second cooldown, so a lost letter does not
require a new login change.

Adding an address is a form of its own, so Enter in the password field submits
`email/add` instead of the profile. A rejected request names the actual reason
(wrong password, wrong second-factor code, taken address, rate limit, queue
failure) and focuses the field at fault; «add/replace» and «send again» share
the same cooldown (`Retry-After` on 429, otherwise 60 seconds), so a repeated
click is not shown as a wrong password.

## Sign-in codes (second factor by mail)

A verified, non-bounced `contactEmail` can act as the second sign-in factor.
The password step never creates a session on its own: with a second factor
configured, `POST /api/auth` answers `200 { twoFactorRequired: true, methods }`
and sets a five-minute `dcs_2fa` challenge cookie. `methods` lists only what
works right now (`totp` first, then `email`); the TOTP code sent inline with the
password still signs in at once for old clients.

`POST /api/auth/2fa/request` sends the code. It requires the live challenge, so
the account is never revealed before the password. Limits: one letter per 60
seconds, five per 15 minutes, five per day per account, twenty per hour per IP.
A new code replaces the previous one, so only the last letter works. The answer
names the masked address (`a***@example.com`), the expiry and the resend delay —
never the full address and never the code.

`POST /api/auth/2fa/verify` checks the code and only then creates the session.
The code lives ten minutes, is accepted once and allows five attempts; the
record is deleted when it is used, after the fifth miss, or when the password or
address changes. `POST`/`DELETE /api/auth/email-otp` enable and disable the
method: both need the current password, and with TOTP enabled a current code as
well. Enabling requires a verified address, no pending address change and a
ready channel; disabling revokes outstanding codes. TOTP is not a precondition —
the method can be the only second factor, which is why the settings card warns
that losing the mailbox leaves only the recovery phrase.

The letter (`kind: email_otp`) contains the code and the expiry, has no links
and no attachments: a link would turn the factor into a magic link with a
different risk profile. The worker drops a letter whose code has already
expired or whose method was disabled after it was queued. Turning the channel
off (`mail.enabled=false`) does not delete the flag and does not weaken
anything: the method is simply not offered and not accepted, while TOTP and
backup codes keep working.

## Queue and worker

The outbox is file-based (`<data-dir>/mail/`): `outbox/` holds the address and
rendered body, `sending/` is the claimed letter, `sent/YYYY-MM/` keeps only
metadata, `failed/` keeps undeliverable letters for seven days, `keys/` holds
idempotency hashes. The worker starts from `instrumentation.ts` only when the
channel is available: one tick every five seconds, at most ten letters; a
claimed letter is recovered if the process dies and `sending/` is older than
15 minutes. Backoff is **1 min → 5 min → 30 min → 2 h → 6 h** (five attempts);
a hard 5xx on RCPT marks the address `bounced` and stops further letters
immediately, a 4xx or network error is retried with that backoff. There is no
infinite retry: after the fifth attempt the letter is moved to `failed/` for
seven days, where the administrator can inspect it or clear it.

The worker re-reads the profile before each send: deleted or blocked accounts
(except explicit `account_blocked` / `email_removed` notices), changed
addresses, unverified addresses for reset/security/service, inactive tokens
and bounced contacts are dropped. Before sending, the target must still be the
current `contactEmail` (or `pendingContactEmail` for a change).

`mail.paused` in the runtime site settings stops new letters immediately; the
queue freezes when `mail.enabled=false`, and enabling it again resumes without a
second confirmation of already verified addresses. `/admin/mail` can clear the
unsent queue, the failed list and the counters/last error; sent history and
idempotency keys are kept. Retention: `sent` 30 days,
`failed` 7 days, `keys`/`events` 30 days, preview files 1 day; expired letters
are not sent after a long pause.

Storage rules for the queue: `mail/events.jsonl` is appended through
`appendText`, moves between `outbox/`/`sending/`/`sent/`/`failed/` go through
`movePath`, and the dev `file` transport writes `mail/preview/<id>.eml` through
`writeTextAtomic` (the preview is UUID-named and never rewritten). Mail files
never get a `.bak`: the backup manifest marks the outbox, its state/keys and
the preview as `backup: false`, so a copy of a letter or an idempotency key is
not left next to it; retention removes them on schedule.

## Configuration

```jsonc
{
  "instance": { "publicUrl": "https://dcs.example.org" },
  "mail": {
    "enabled": true,
    "transport": "smtp",
    "from": "Digital Character Sheets <no-reply@mail.example.org>",
    "bounceTo": "bounces@mail.example.org",
    "ratePerMinute": 30,
    "smtp": {
      "host": "mail.example.org",
      "port": 587,
      "secure": false,
      "user": "dcs@mail.example.org",
      "password": "…",
      "caFile": "",
    },
  },
}
```

`instance.publicUrl` (or `DCS_PUBLIC_URL`) is the canonical base for every link.
SMTP is the owner's submission server on 587 with STARTTLS, TLS 1.2+ and
certificate verification; `caFile` supports a private CA. If the server has no
AUTH, leave **both** `smtp.user` and `smtp.password` empty — that is a relay by
IP. A user without a password (or the reverse) is an incomplete configuration:
the channel stays unavailable with `smtp_auth_incomplete`. `secure: false` only
means "connect with STARTTLS"; it does not disable authentication. Use
`secure: true` with port 465 for implicit TLS.

`mail.bounceTo` is the **envelope sender** (`MAIL FROM`, which becomes
`Return-Path`), not the visible `From` header: bounces and DSNs go to this
mailbox while users see `mail.from`. Leave it empty to use `mail.from`. The app
does not process incoming DSNs — the operator must monitor this mailbox, and
SPF/DMARC must cover its domain. `transport: "file"`
writes `.eml` into `<data-dir>/mail/preview/` and is rejected in production.
If mail is enabled but the required fields are missing, the process starts,
the channel is unavailable, an error is logged and mail endpoints answer `503
mail_unavailable` instead of crashing.

The password lives only in the local `dcs.config.json` (`0600`, gitignored);
`dcs.config.example.json` keeps it empty. Backup the config as a secret and
mount it at runtime when containerising.

## Administration

`/admin/mail` shows the queue counters, pause state, audience size and the last
error; it offers a test letter to the administrator's own verified address and
a bilingual service campaign to confirmed, non-blocked, `ok` addresses (no
opt-in, unsubscribe or product letters; deduplicated by `campaignId + uid`).
The campaign editor uses plain text: a blank line separates paragraphs, the
HTML copy is generated and escaped automatically, and no markdown or raw HTML
is interpreted. The preview shows both language versions with their subjects.
The panel also lets an administrator clear a `bounced` status in the user
dialog and has buttons to clear the unsent queue, the failed list and the
counters/last error.

## Testing without a real mailbox

Unit tests use a fake transport; the dev `file` transport renders real `.eml`;
`tests/helpers/smtp-sink.ts` runs an in-process `smtp-server` on `127.0.0.1:0`
with STARTTLS and AUTH, using a certificate generated by `openssl`. The E2E
tests extract the link from the delivered letter and complete verify/reset
flows. `npm run verify` never contacts an external SMTP server. What cannot be
tested without the owner's mailbox is listed in [testing.md](testing.md).

## Turning the channel on is a privacy change

The policy describes mail processing only when `mail.enabled` is true: it gains a
"mail contact" row, its retention bullet and the SMTP sentence in both locales.
Switching the channel on therefore changes the published document, so treat it as
a new revision: bump `PRIVACY_VERSION` (and `TERMS_VERSION` if the terms change),
deploy, and let the consent gate ask existing accounts once on their next
sign-in. Switching it off is the same change in reverse.

## Related

- [data-storage.md](data-storage.md) — profile fields, index, tokens and `mail/`
- [security.md](security.md) — invariants and the reset residual risk
- [deployment.md](deployment.md) — config, runtime mount and operations
- [admin.md](admin.md) — `/admin/mail` and user email actions
- [ADR 0006](adr/0006-mail-channel.md) — the architecture decision
- [`src/lib/mail/`](../src/lib/mail/) — config, transport, outbox, worker,
  tokens, templates
