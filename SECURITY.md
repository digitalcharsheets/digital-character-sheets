# Security policy

Digital Character Sheets is a self-hosted application: every installation is
run by its owner, and the operator of an instance is responsible for its host,
TLS, network exposure and backups. This document covers the source code and the
default configuration shipped in this repository.

## Supported versions

Security fixes are made on the latest released version and on `main`. Older
versions are not supported; upgrade to the latest
[release](https://github.com/digitalcharsheets/digital-character-sheets/releases).

## Verifying a release

Release archives are signed with a dedicated SSH Ed25519 key: `SHA256SUMS.sig`
covers both archives, and the `vX.Y.Z` tag is signed with the same key. The
public key, `allowed_signers` and verification commands are in
[keys/README.md](keys/README.md).

## Copyright and takedown

If you believe material in this repository or on an instance infringes your
copyright, write to **ruslan@thfree.ru** with `COPYRIGHT` in the subject and
include the URLs, the work you own, and a statement that you are authorised to
act for the rightsholder. For the repository itself, GitHub's DMCA process is
the fastest route: a notice filed there reaches us and the hosting provider at
the same time.

What happens next:

- we acknowledge the notice within 3 working days and remove or replace the
  reported material while the claim is checked;
- we keep a record of the notice and of what was removed;
- we do not publish the reporter's identity without permission;
- we file a counter-notice only when there is a concrete legal ground (a
  licence or a misidentification); for game-book text there is none.

Repeated infringement is not tolerated: a contributor whose material we had to
remove more than once loses write access, and an account that keeps re-adding
it is blocked. Instances run by other operators are their responsibility —
report to the operator of that instance.

## Reporting a vulnerability

Please report suspected vulnerabilities **privately**:

- Email: **ruslan@thfree.ru** — put `SECURITY` in the subject.
- Do not open a public issue, pull request or discussion for an unreported
  vulnerability.
- Include: affected version or commit, the endpoint/screen, steps to reproduce,
  the impact you expect, and whether the issue is reproducible on a clean
  installation.

If you cannot use email, open a GitHub _security advisory_ for the repository
instead of a public issue.

Please give us a reasonable window to fix the issue before public disclosure.
We will coordinate the disclosure date with you.

## What to expect

| Stage                                    | Target                |
| ---------------------------------------- | --------------------- |
| Acknowledgement of the report            | within 3 working days |
| Initial triage and severity              | within 7 working days |
| Fix or mitigation plan for High/Critical | within 30 days        |
| Credit in the release notes              | on request            |

These are targets, not a contractual SLA: the project is maintained by a small
team.

## Scope

In scope:

- authentication, sessions, recovery phrase and recovery tokens;
- account isolation and path handling in the data directory;
- API authorization (uid and role checks), share-link tokens;
- browser boundaries: CSP, cookies, CSRF, security headers;
- rate limiting and account quotas;
- admin and service-administrator flows.

Out of scope:

- the host, nginx, systemd, firewall, TLS certificates and backups — these are
  operator responsibilities (see [deployment.md](docs/deployment.md));
- vulnerabilities that require an already compromised host or data directory;
- denial of service by flooding the public network interface;
- social engineering and physical access;
- third-party dependencies without a reachable path in this application
  (report them upstream, but tell us if the application exposes them).

## Secure configuration

The default configuration is conservative, but the operator must:

1. Run the application behind an HTTPS reverse proxy and bind it to loopback
   (`-H 127.0.0.1`). The proxy must **overwrite** `X-Forwarded-For` with
   `$remote_addr` (see [deployment.md](docs/deployment.md)); otherwise clients
   can rotate their rate-limit bucket.
2. Keep `NODE_ENV=production` so the session cookie is `Secure` and uses the
   `__Host-` prefix. The only supported exception is LAN mode (`DCS_LAN=1`):
   plain HTTP in a trusted local network, with cookies without `Secure` and the
   local socket edge (`DCS_EDGE=local`); it must never be exposed to the
   internet, port-forwarded, or used on guest/public Wi-Fi or behind a public
   proxy. On a LAN instance, change the bootstrap administrator password
   immediately, delete `<data-dir>/.initial-admin.txt`, and remember that any
   device on the network can reach `/login` and `/admin` and that the app does
   not restrict `Host`. See [deployment.md](docs/deployment.md#lan-mode) and
   [docs/lan.md](docs/lan.md).
3. For TOTP, either set `DCS_TOTP_KEY` (32 random bytes, base64) and keep it out
   of data-directory backups, or rely on the generated `<data-dir>/.totp-key`
   (0600). Losing or changing the key disables TOTP and makes backup codes
   unusable for enrolled users; the recovery phrase or an administrator reset
   remains the way back (both disable TOTP). Back up the key separately if TOTP
   must survive a data-directory restore.
4. Protect the data directory: it contains password and recovery-phrase hashes,
   TOTP secrets and account data. Backups must be encrypted and stored off the
   host; the archive's `ops/dcs-backup.mjs` (and the repository's
   `scripts/dcs-backup.sh`) copy `.session-secret` and `.totp-key` as well, so
   treat every backup as personal data and secrets. See
   [docs/lan.md](docs/lan.md#backups-and-restore).
5. Never commit `data/`, `.secrets/` or environment files; the repository
   `.gitignore` already excludes the data directory.

## Known residual risks

- The CSP keeps `script-src 'unsafe-inline'`: a strict nonce policy was measured
  and rejected because it forces dynamic rendering of every page (p95 grew from
  6–10 ms to 21–22 ms). See [security.md](docs/security.md) § CSP.
- TOTP is optional and disabled by default; accounts without it are protected by
  a password and a recovery phrase only.
- There is no email verification, password reset by email, CAPTCHA or
  invitation-only registration. The rate limiter and account quotas are the
  controls for abuse.
- LAN mode sends passwords, recovery phrases, cookies, invite/display tokens and
  sheet data in plain HTTP inside the local network. The perimeter is the
  network (WPA2/3, trusted devices); port-forwarding, guest Wi-Fi, public
  exposure and a public DNS name are unsupported. Any device on the LAN can
  reach `/login` and `/admin`, and `Host` is not restricted (DNS rebinding is
  not mitigated beyond keeping the address off public DNS); invite, display and
  share links are built from `window.location.origin`, so open the admin panel
  by the LAN IP. Mail is off with an empty `instance.publicUrl`. Backups contain
  personal data and instance secrets. See [docs/lan.md](docs/lan.md) and
  [docs/security.md](docs/security.md#lan-mode-and-residual-risks).
- The project is maintained by a small team; no bug bounty is offered.
