---
title: "LAN mode"
description: "LAN mode: offline play on a trusted local network, first admin, backups, upgrades and limits"
---

# LAN mode

LAN mode is the explicit opt-in for running Digital Character Sheets on a
laptop at the table: the server listens on the local network over plain HTTP,
players open `http://<ip>:<port>` from phones or tablets on the same Wi-Fi, and
the game runs without an internet connection or any client install. This page
is the operator guide for that mode: start, connect, back up, upgrade, stop and
the limits you accept by enabling it.

The public HTTPS deployment is a separate mode and is not changed by LAN mode;
see [deployment.md](deployment.md) and the public checklist `go-live.md` in the
repository documentation. If the instance is reachable from the internet, LAN
mode is the wrong tool: use HTTPS, a reverse proxy, a loopback bind and the
public checklist.

## What LAN mode is

`DCS_LAN=1` is the only way to enable LAN mode. There is no automatic detection
by address: an instance serving the internet must never fall into plain HTTP by
accident, so the operator opts in explicitly.

A LAN instance is meant for a **trusted network** — home Wi-Fi with WPA2/WPA3,
or a private VPN such as Tailscale/WireGuard — where the devices belong to the
people at the table. It is not for guest or public Wi-Fi, and it must never be
exposed through a port forward, a public tunnel or a reverse proxy reachable
from the internet.

In LAN mode the server keeps the same pages, API, roles and data as in public
mode; what changes is the transport and the edge around it:

|                  | Public deployment                       | LAN mode (`DCS_LAN=1`)                                |
| ---------------- | --------------------------------------- | ----------------------------------------------------- |
| Transport        | HTTPS through a reverse proxy           | plain HTTP, no TLS                                    |
| Bind             | loopback behind the proxy               | the LAN interface (`0.0.0.0`)                         |
| Session cookie   | `__Host-dcs_session`, `Secure`          | `dcs_session`, no `Secure` or `__Host-`               |
| Client IP        | proxy's `X-Forwarded-For` / `X-Real-IP` | socket address (`x-real-ip` from the local edge shim) |
| Edge mode        | `DCS_EDGE=proxy`                        | `DCS_EDGE=local` (default with `DCS_LAN=1`)           |
| Mail             | needs an HTTPS `instance.publicUrl`     | unavailable with an empty `publicUrl`                 |
| Launch checklist | `go-live.md` (repository docs)          | this page                                             |

The mode is validated in `src/lib/env.ts` (repository source). With `DCS_LAN=1`:

- the session, 2fa and sudo cookies lose `Secure` and the `__Host-` prefix,
  becoming `dcs_session`, `dcs_2fa` and `dcs_sudo`; the language cookie
  `dcs_language` loses `Secure`. `src/lib/security/cookie-flags.ts` is the
  single place deciding flags and names;
- `DCS_EDGE` defaults to `local`: the preload shim replaces `x-real-ip` with
  the socket address and deletes `X-Forwarded-For`, so a client cannot choose
  its rate-limit bucket;
- the process logs one JSON line at startup: `severity: "warn"`,
  `event: "lan_mode"`, with `edge`, `tls: "none"` and
  `trust: "trusted-network-only"`. It is a reminder in the journal, not a
  prompt;
- `DCS_COOKIE_SECURE=1` cannot be combined with `DCS_LAN=1`: the boot stops
  with an environment error, because a browser does not send a `Secure` cookie
  over HTTP. `DCS_COOKIE_INSECURE=1` remains a local-development debug flag; it
  does not replace LAN mode and does not switch the edge to `local`.

`DCS_EDGE=proxy` can be set explicitly for a LAN instance placed behind a local
TLS proxy (nginx, Caddy, Tailscale); the proxy then supplies the client IP, as
in the public setup. With `DCS_LAN=1` the cookies still drop `Secure`, so that
combination is not a substitute for the public HTTPS deployment. Leave
`DCS_LAN` unset for anything reachable from the internet.

## Requirements

For the Node archive (L0) — the path documented in this page:

- **Node.js >= 22.12** on the host (24.x LTS is the runtime bundled with the
  L1 kits for Windows, macOS and Linux; see [Bundled L1 kit](#bundled-l1-kit)).
- the release archive unpacked into a writable folder; no `npm install` and no
  network connection are needed;
- a **data directory** outside the unpacked archive, for example
  `$HOME/dcs-data` or `/var/lib/dcs`: replacing the application folder on an
  update must not touch the players' data;
- a free TCP port `3000` (or the `PORT` you choose), allowed through the host
  firewall on the private network profile only;
- the laptop and the players' devices on the same private network, with a DHCP
  reservation recommended so the laptop's address does not change unexpectedly;
- `tar` on `PATH` if you run the offline data upgrade with `--apply`.

The repository has a LAN browser check, `npm run test:lan`; it runs from a
source checkout, not from the archive. See `testing.md` and `development.md`
in the repository documentation.

## Start the server (L0)

Unpack the archive, enter its folder and start the standalone server with LAN
mode, an explicit bind address and a data directory outside the archive:

```bash
cd dcs-<version>
DCS_DATA_DIR="$HOME/dcs-data" DCS_LAN=1 HOSTNAME=0.0.0.0 node start.js
```

To start with the private preset (recommended for a home table), point
`DCS_CONFIG_PATH` at it:

```bash
DCS_DATA_DIR="$HOME/dcs-data" \
  DCS_CONFIG_PATH="$PWD/dcs.config.private.example.json" \
  DCS_LAN=1 HOSTNAME=0.0.0.0 node start.js
```

On Windows, set the same variables with `set DCS_DATA_DIR=C:\dcs-data`,
`set DCS_LAN=1` and `set HOSTNAME=0.0.0.0` (or the PowerShell `$env:` form) and
run the same `node start.js`. The archive's `.env.example` documents the runtime variables
and the LAN warning; it is a template and is not read by the app itself. Put
`HOSTNAME` and `PORT` in the process environment (shell `export`, systemd
`Environment=`/`EnvironmentFile=`), because standalone `server.js` reads them
before Next loads env files; the remaining `DCS_*` values may live in
`.env.local` next to `start.js`, where variables already set in the process
environment win.

- **`HOSTNAME=0.0.0.0`** makes the server listen on all interfaces. The
  standalone `server.js` behind `node start.js` reads `HOSTNAME`; set it
  explicitly instead of relying on a default, because some environments export
  `HOSTNAME` as the machine name. `start.js` is the archive wrapper that sets
  the build metadata and handles `SIGTERM`/`SIGINT` (see below).
- From a **source checkout**, `npm start` runs `scripts/start.mjs` (from the
  repository), which translates a bindable `HOSTNAME` (an IP or `localhost`)
  into `-H` and, with `DCS_LAN=1`, falls back to `-H 0.0.0.0`.
  `next start` itself ignores `HOSTNAME`; an explicit `-H 0.0.0.0` always wins.
  The public setup keeps `-H 127.0.0.1` behind the proxy.
- **`PORT`** selects the port; it defaults to `3000` in both the archive and
  the checkout. Change it in the firewall rule and in the URLs you share too.
- **`DCS_DATA_DIR`** selects the data directory; a relative path resolves from
  the server's working directory, which for the archive is the unpacked folder,
  so prefer an absolute path outside it. `DCS_DATA_DIR` and
  `dcs.config.json`/`DCS_CONFIG_PATH` stay with the operator, not in the
  application folder.
- **`DCS_CONFIG_PATH`** points at `dcs.config.json` (default: in the server's
  working directory). Relative paths resolve from the working directory; use
  an absolute path in a systemd unit or when starting from another directory.
  A missing config file is not an error: the built-in defaults apply, with the
  privacy policy enabled. Check that the path is right when you expect the
  private preset.
- **`DCS_EDGE`** is optional: `local` is the default under `DCS_LAN=1`;
  `proxy` is for a local TLS proxy that sets `X-Forwarded-For`/`X-Real-IP`.
- Do not run two server processes on the same data directory. The instance
  lock (`.instance.lock`) refuses the second one; a stale lock from a crashed
  process is cleared on the next start.

Use the production start (`node start.js` or `npm start`), not `npm run dev`.
The dev server does not load the LAN edge shim, so rate limits fall back to the
`unknown` bucket and the LAN setup is not representative.

### The private preset

[`dcs.config.private.example.json`](../dcs.config.private.example.json) is a
ready preset for a private table. It sets `instance.publicUrl` empty,
`mail.enabled=false`, and switches both legal documents off:
`legal.privacy.enabled=false` and `legal.terms.enabled=false`, with empty
operator details to fill in if you want them.

With the preset:

- `/privacy` and `/terms` answer `404`; the consent checkbox and the consent
  gate are off; registration does not require accepting a policy;
- on a fresh data directory no consent rows are written and `consents.jsonl`
  is not created (see the consent-log section of `data-storage.md` in the
  repository);
- the privacy links in the interface are hidden and the home page shows a
  private-instance notice;
- the operator remains responsible for the personal data in the data
  directory, backups included. Hiding the policy is a «for our own table» mode,
  not an exemption from data-protection law (152-ФЗ/GDPR); see `security.md`
  (the data-directory privacy section).

The combination `legal.privacy.enabled=false` with `legal.terms.enabled=true`
is rejected when the config is loaded: terms are not checked without the
policy. Keep both off for the private preset, or enable the policy and fill in
the operator details for an instance with outside users. The shipped example
contains no secrets; if you copy it and fill in operator details or SMTP
credentials, keep the copy `0600` and out of shared folders. For a public
instance use [`dcs.config.example.json`](../dcs.config.example.json) with the
policy enabled and follow [deployment.md](deployment.md#instance-config).

### Bind, address and firewall

Find the host's private IPv4 address on the same network as the players:

- Linux: `hostname -I` (or `ip -4 addr show scope global`);
- macOS: `ipconfig getifaddr en0` for Wi-Fi (or System Settings → Network);
- Windows: `ipconfig`, the «IPv4 Address» of the Wi-Fi/Ethernet adapter.

The LAN URL is `http://<ip>:<port>`, for example `http://192.168.1.20:3000`.
The standalone server may print `Network: http://0.0.0.0:3000`; that only says
it listens on every interface and is not the address to give to players. Open
the admin panel and tables at the **LAN address**, not `localhost` (see
[Invite, display and share links](#invite-display-and-share-links)).

Allow the port only on the private network profile and, preferably, only from
your LAN subnet:

```bash
# ufw (Linux) — allow from the LAN subnet, adjust to your network
sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp

# firewalld (Linux)
sudo firewall-cmd --permanent --add-rich-rule='rule family="ipv4" source address="192.168.1.0/24" port port="3000" protocol="tcp" accept'
sudo firewall-cmd --reload
```

On Windows, allow the app or TCP port 3000 on **Private** networks only. The
installed app adds the rule through the tray: **Allow access from the local
network** in the tray menu (or the installer's LAN option) runs
`dcs-tray.exe --allow-lan`, which asks for administrator confirmation once and
adds an inbound rule for the bundled `runtime\node.exe` on the Private profile
only. `lan-access.cmd` in the app folder remains as a console fallback and runs
the same `netsh` command. The old Start Menu LAN shortcut is removed by the
installer; LAN access is no longer a separate Start Menu entry:

```powershell
# What dcs-tray.exe --allow-lan (and the fallback lan-access.cmd) runs elevated:
netsh advfirewall firewall add rule name= "Digital Character Sheets (LAN)" dir=in action=allow program= "<app>\runtime\node.exe" profile=private enable=yes
```

You can also create a rule manually from an elevated PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Digital Character Sheets (LAN)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 -Profile Private -RemoteAddress LocalSubnet
```

or allow it through Windows Security → Firewall & network protection → Allow an
app through firewall, with only the Private network checked. The installer's
**Allow LAN access** checkbox runs
`dcs-tray.exe --allow-lan` right after installation (off by default); cancelling
the administrator prompt only shows a message and does not fail the install.
On macOS, open
System Settings → Network → Firewall → Options and allow incoming connections
for the process that runs the server (`node` or the L1 launcher) when the
system asks or in the list. Do not add the rule to a public profile and do not
forward the port on the router.

### DHCP and a changing address

The laptop's address is usually assigned by the router's DHCP server. After a
lease change, sleep or reboot the address can move, and the LAN URL changes
with it. Ask the router to reserve the laptop's address (a DHCP reservation
for its MAC address), or configure a static address on the private interface,
so the URL stays stable for the campaign.

If the address does change:

- the server does not need to be reconfigured when it listens on `0.0.0.0` —
  it answers on the new address after the interface comes up;
- share the new `http://<ip>:<port>`; bookmarks and links that contain the old
  address stop working;
- sessions are cookie-scoped by host name, so players sign in once on the new
  address; invite and display links built on the old address no longer open
  (reissue the invite or re-share the display link from the table);
- data on disk is unaffected; backups and upgrades do not depend on the
  address.

## Connect players

The LAN/private page `/connect` shows the LAN address(es) of this server, a QR
code that points to the LAN address (not to `localhost`), a plain text link next
to it and three steps for players. Open it from the "Local network access" card
in `/admin` (shown in LAN mode or with the private preset), from the launcher
(`--open-connect`), or directly at `http://<ip>:<port>/connect`. The page is
available only in LAN mode (`DCS_LAN=1`) or with the private preset; in public
HTTPS it returns 404, because internal LAN addresses are useless outside and
would expose the network. It is not gated by login: it contains only
RFC1918/link-local addresses, no secrets, and is marked `noindex`/`no-store`.
If the laptop has several interfaces, the page lists every private IPv4 address
and explains how to pick the right one; `169.254.*` is shown last as a fallback.
In a non-standard network (NAT, a different port seen by phones, or a test
stand) the operator can set `DCS_CONNECT_URL=http://<visible-host>:<port>`
(comma/space-separated for several addresses); it overrides the addresses
computed from the interfaces and is also used as the link origin (see below).

Players still need no installation on their phones. Invite dialogs draw a QR
for the invite link; `/connect` is the server-wide address page. Invite, display
and share links use a server-provided origin: in LAN/private mode it is
`DCS_CONNECT_URL`, the address of the serving interface, or — if the admin tab
is open at `localhost` — the first LAN address from `os.networkInterfaces()`.
Public HTTPS uses `instance.publicUrl`/`DCS_PUBLIC_URL` or the request host.
Opening the admin UI by LAN address is still recommended, but a `localhost` tab
no longer leaks `localhost` into new links.

1. Join the same trusted Wi-Fi as the laptop.
2. Scan the QR on `/connect` or open `http://<ip>:<port>`.
3. Register on `/login` (registration is open by default) and create a sheet.
   A game master can also create a table at `/tables`, invite players by code
   or link, and open the TV screen at `/display/<token>`; see `parties.md` in
   the repository documentation.

The player screens and the API are the same as in public mode. Tables, grants,
invites and the display link keep their normal rules: a player sees only what
the table grants allow. Cross-device updates still use the 20-second polling
fallback; there is no realtime channel in LAN mode either.

Registration is open by default. An administrator can close registration or
restrict sign-in to staff on `/admin`; see `admin.md` and `security.md`
(rate limiting and anti-enumeration) in the repository documentation.

## First administrator and accounts

On the first start with a fresh data directory the app creates a service
administrator if no active administrator exists. The login and password are
printed to the server console and written to `<data-dir>/.initial-admin.txt`
(mode `0600`); the login defaults to `admin` (or `DCS_ADMIN_USERNAME`). Sign in
and change the password right away, then delete the file. See `admin.md` (the
first-administrator section) and `src/lib/admin-bootstrap.ts` in the
repository.

- The password is generated by the app and is the only credential an operator
  needs to read; do not paste the console output or `.initial-admin.txt` into
  chat, a ticket or a screenshot.
- A forgotten password is recovered by the recovery phrase of that account, or
  reset by another administrator on `/admin`; the bootstrap file is not a
  permanent recovery mechanism.
- TOTP two-factor authentication, backup codes and recovery phrases work as in
  public mode. TOTP still protects the account after the password, but it does
  not encrypt the password or the session cookie on an HTTP LAN.
- The private preset disables the consent flow; accounts created with it have
  no consent rows and nothing to accept. The policy links are hidden, and the
  operator keeps the obligations described under [Limits and risks](#limits-and-risks).

## Stop, restart and logs

In the foreground, `Ctrl+C` sends `SIGINT`. The archive's `start.js` and the
checkout's `scripts/start.mjs` (from the repository) both handle `SIGINT` and
`SIGTERM`: the server stops accepting connections,
waits for in-flight responses, logs `shutdown.start`/`shutdown.done`, and
force-closes connections after 10 seconds. On a clean stop the data directory
is released; a second start takes the instance lock again.

When the launcher manages the server, a normal stop sends the `{type:'shutdown'}`
command over Node IPC: Windows does not deliver `SIGTERM`, so IPC is the primary
path there, while a signal or forced kill is only a fallback. The launcher waits
for the server to exit and the port to be released; a forced kill after the
timeout is logged as `shutdown.fallback`. If the IPC channel closes because the
parent died, the server shuts down as well instead of staying orphaned.

- **Stop**: `Ctrl+C` in the terminal, or `kill -TERM <pid>`; under systemd,
  `sudo systemctl stop dcs-prod`.
- **Restart**: stop, then run the start command again; under systemd,
  `sudo systemctl restart dcs-prod`. A restart keeps the data directory,
  sessions and `dcs.config.json` as they are.
- **Logs**: the server writes one JSON object per line to stdout/stderr, for
  example `http.request` lines with `x-request-id`, startup maintenance, the
  `lan_mode` warning and shutdown events. In the foreground they are on the
  console; redirect them with
  `node start.js >> "$HOME/dcs-server.log" 2>&1` if you need a file. Under
  systemd they go to journald: `journalctl -u dcs-prod -o cat -f`. Health probes
  are excluded from the request log. Passwords, cookies, tokens and email
  fields are redacted; still treat logs as private with respect to the LAN.
- **Do not run two instances** on one data directory. The startup lock refuses
  the second process; if a start reports the directory is in use, stop the
  other server.

### Linux: systemd

The archive's `ops/dcs-prod.service` is a systemd unit adapted for the unpacked
archive (`ExecStart` runs `node start.js`, `WorkingDirectory` is the archive
folder). In the source repository the template is
`scripts/deploy/dcs-prod.service` (from the repository); copy the unit to
`/etc/systemd/system/dcs-prod.service`, adjust the user, paths, port and
environment, then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now dcs-prod
sudo systemctl status dcs-prod
```

A LAN unit needs at least `DCS_LAN=1`, `HOSTNAME=0.0.0.0`, the data directory
and the port, for example `Environment=DCS_LAN=1`,
`Environment=HOSTNAME=0.0.0.0`, `Environment=DCS_DATA_DIR=/var/lib/dcs`,
`Environment=PORT=3000`, plus `EnvironmentFile=-/etc/dcs/dcs.env` if you keep
the values in a file. Keep the memory limits from the template
(`NODE_OPTIONS=--max-old-space-size`, `MemoryHigh`, `MemoryMax`) consistent
with the host; see
[deployment.md](deployment.md#memory-and-the-process-ceiling). Do not use
`Environment=HOSTNAME=127.0.0.1` for a LAN unit: players would not reach the
server. The archive's unit already sets the archive paths; only the user,
addresses, port and memory numbers are instance-specific.

Windows and macOS have no systemd: keep the console window open or use the L1
launcher when the kit provides one. Task Scheduler and `launchd` are not part
of this release.

## Health and version checks

`GET /api/health` is unauthenticated, returns no paths and is not cached:

```bash
curl -fsS http:// < ip > :3000/api/health
```

- `200` with `{"status":"ok", ...}` means the process is up, the data
  directory is writable and free space is at or above `DCS_MIN_FREE_BYTES`
  (default 64 MiB); `checks.disk: "error"` means `statfs` is unavailable and
  the disk must be watched externally;
- `503` with `{"status":"degraded", "checks":{"dataDir":"error"}}` means the
  data directory is missing or read-only — fix permissions or `DCS_DATA_DIR`,
  do not expect the app to create a writable directory on its own;
- `503` with `"checks":{"disk":"low"}` means free space on the data-dir
  filesystem is below `DCS_MIN_FREE_BYTES` — free space or lower the threshold.

`GET /api/version` returns the app version, commit/build metadata and `buildId`:

```bash
curl -fsS http:// < ip > :3000/api/version
```

After an update, check that `version`, `commit`/`commitShort` and `buildId`
reflect the new build. Both endpoints are documented in `api.md` in the
repository; the implementation is in `src/app/api/health/route.ts` and
`src/app/api/version/route.ts`. A browser tab left open across a restart or
update shows the stale-build banner and can reload itself; see
[deployment.md](deployment.md#new-build-and-stale-tabs).

## Backups and restore

The whole account state is the data directory: users, sheets, history, tables
(`parties/` with notes, shared documents, journal and scenes), share links,
sessions, mail queue, `consents.jsonl` when used, and the secrets
`.session-secret`, `.totp-key` and `.initial-admin.txt`.

- **Archive:** the archive's operator set provides `ops/dcs-backup.mjs`; run
  `node ops/dcs-backup.mjs` with the data directory selected by
  `DCS_DATA_DIR` (see `RUNNING.md` in the archive for `--out`, `--keep`,
  `--dry-run` and the restore steps). `RUNNING.md` is the operator's single
  entry point for backup and restore.
- **Launcher menu:** "Backup" runs `ops/dcs-backup.mjs` into
  `<data-dir>/../backups` (`DCS_BACKUP_DIR` overrides; `DCS_BACKUP_KEEP`,
  default 7), so with `--portable` the archives land in `<app>/backups` — copy
  them outside before updating the folder. "Restore" stops the server, checks
  the `.sha256` sidecar and `tar -tzf`, moves the current data directory to
  `<data-dir>.before-restore-<UTC>` (kept, not deleted), extracts the chosen
  backup into a clean data directory, removes `.instance.lock` from the
  restored copy and leaves the server stopped for a health/login check.
- **Repository checkout (from the repository):** `scripts/dcs-backup.sh`
  archives the directory with rotation and a checksum, and
  `scripts/dcs-restore-test.sh` checks that an archive starts a server and
  answers `/api/health`:

  ```bash
  bash scripts/dcs-backup.sh --data-dir /var/lib/dcs \
    --out-dir /var/backups/dcs --keep 14
  ```

- **Restore:** stop the server; extract the backup into an empty data
  directory outside the archive (or replace the current one); point
  `DCS_DATA_DIR` at it; start the server; check `/api/health` and sign in.
  `index/logins.json` is derived and can be deleted — it is rebuilt on start.
  A stale `.instance.lock` left by a crashed process does not block the next
  start. Do not restore over a running instance.
- **Consistency:** a tar copy is point-in-time per file, not a transaction
  across files. For a consistent snapshot stop the server first, or accept
  that an in-flight save may be missing. Sheet writes are atomic (temporary
  file and rename), so a single file is never half-written.
- **Warnings:** a backup contains the session signing key (`.session-secret`),
  the TOTP key (`.totp-key`), password and recovery-phrase hashes, private
  sheets and tables, history and possibly the mail queue. Treat it as
  **personal data and secrets**: keep it encrypted, outside the application
  folder, out of shared and cloud-synced folders and away from chat; keep at
  least one copy off the laptop (a separate disk or an encrypted remote). The
  public policy caps backup retention at 30 days; in a private instance the
  policy is hidden, but the same caution applies — keep backups no longer than
  you need them. If a backup leaks, rotate the affected account passwords and
  recovery phrases, rotate `.session-secret` (this signs out every session)
  and `.totp-key` (this disables existing TOTP secrets and backup codes; the
  recovery phrase and an administrator password reset remain the way back).
  See `security.md` (secret rotation and incident response) and
  `data-storage.md` (backup and restore) in the repository documentation.

## Data baseline and upgrades

The runtime reads only the current data baseline versions (profile 9; sheets
4/11/9/5; scene 12; party 5). A data directory written by an older build is
never migrated on read or at startup by the Next.js runtime, but the archive's
`start.js` and the launcher invoke the offline script with `--auto` before the
server process starts, so a normal start converts old data (taking a full tar
backup first) without a separate command. The in-process preflight remains the
guard for a direct `server.js` start, `DCS_AUTO_UPGRADE=0` and failed automatic
runs: it refuses to start and lists the old files.

Manual conversion and review remain available:

```bash
# in the archive: dry-run first, then apply
node ops/data-upgrade.mjs --data-dir /var/lib/dcs --dry-run
node ops/data-upgrade.mjs --data-dir /var/lib/dcs --apply

# in a repository checkout (from the repository)
npm run data:upgrade -- --data-dir /var/lib/dcs --dry-run
npm run data:upgrade -- --data-dir /var/lib/dcs --apply
```

The archive ships the same script as `ops/data-upgrade.mjs`; the `npm run
data:upgrade` form and `scripts/data-upgrade.mjs` are the repository checkout.
Both forms accept `--auto`, `--data-dir` or `DCS_DATA_DIR`,
`--invite-key`, `--backup-dir` (or `DCS_BACKUP_DIR`) and `--json`; the
archive's `RUNNING.md` lists the flags. `--dry-run` writes nothing and exits
`2` when changes are found; `--auto` applies changes when present and exits
`0`, while `DCS_AUTO_UPGRADE=0` disables it; `--apply` takes a full tar backup
outside the data directory (the `tar` executable must be available) and exits
`0` on success. A live instance lock makes `--apply`/`--auto` refuse:
stop the server first. Automatic conversion uses a backup directory writable
by the service user (`DCS_BACKUP_DIR` or `--backup-dir`). If the data contains
invite or display records, the script needs the invite key (`--invite-key`,
`DCS_INVITE_KEY`, `DCS_SESSION_SECRET` or the read-only
`<data-dir>/.session-secret`); a changed key clears old invite/display records
with a warning, so the owner reissues them. Full behaviour is in
`data-storage.md` (data baseline and the offline upgrade) and
`adr/0013-data-baseline.md` in the repository documentation.

A fresh data directory needs no conversion: the preflight passes on an empty or
new tree and `--auto` is a no-op. If the server refuses to start after an
upgrade, read the preflight message: it lists each affected file, its version
and the expected version; run `--dry-run`, fix the cause, then `--apply` (or
clear `DCS_AUTO_UPGRADE=0` and start again). The preflight never migrates or
quarantines old data itself.

## Updating and rolling back

LAN mode does not add an updater: updates are manual, from a downloaded
archive, same as the public archive installation.

1. **Back up** the data directory (see above) and keep the current archive
   folder until the new version has been verified.
2. **Verify** the downloaded files before unpacking against `SHA256SUMS`
   (`sha256sum -c SHA256SUMS`, or the equivalent on your OS) and, when
   `SHA256SUMS.sig` is shipped, check the SSH signature:

   ```bash
   ssh-keygen -Y verify -f keys/allowed_signers \
     -I release@digitalcharsheets -n file \
     -s SHA256SUMS.sig < SHA256SUMS
   ```

   The SSH signature is release-integrity checking, not an operating-system
   code signature; see [keys/README.md](../keys/README.md). Bundled kits are
   not OS-signed, so SmartScreen/Gatekeeper may ask once; never disable OS
   protection to skip that prompt.

3. **Unpack** the new archive beside the old one, for example
   `/opt/dcs/releases/dcs-X.Y.Z/`. The data directory and `dcs.config.json`
   stay outside; the new archive does not touch them.
4. **Stop** the server.
5. **Convert the data** only when the release changes the data baseline:
   the new archive's `start.js` (and the launcher) does this automatically with
   `data-upgrade --auto` before the first start and takes its own full tar
   backup first, so no separate command is required. For a review, run
   `node ops/data-upgrade.mjs --dry-run` from the new archive before starting
   it; `--apply` remains the manual fallback (see the previous section). A
   normal release that keeps the baseline needs no conversion. Keep a backup
   directory writable by the service user (`DCS_BACKUP_DIR` or `--backup-dir`);
   `DCS_AUTO_UPGRADE=0` opts out.
6. **Start** the new version (switch `WorkingDirectory`/symlink or start
   `node start.js` from the new folder) and check `/api/version` and
   `/api/health`; sign in and open a sheet and a table.
7. **Roll back** by stopping the server and starting the previous archive
   folder. If the release converted the data baseline, a binary downgrade
   alone is not enough: restore the data backup taken in step 1 **and** start
   the previous version. Older versions cannot read newer baseline files.
   Invite/display records cleared by a changed invite key are reissued by the
   table owner; sessions may require a new sign-in if the data was restored
   from an older backup.

The archive's `RUNNING.md` repeats the update and rollback steps for the
archive layout;
[deployment.md](deployment.md#updating-an-archive-installation-no-git) covers
the same procedure and the repository equivalents. A kit is updated the same
way, folder beside folder; see [Updating a kit](#updating-a-kit).

## Limits and risks

LAN mode is a deliberate trade-off: plain HTTP in a network the operator
trusts. Read this section before opening the instance to players.

### Transport and the network perimeter

- **No TLS.** Passwords, recovery phrases, session/2fa/sudo cookies, invite
  codes, display tokens and sheet data cross the LAN in plain text. Anyone who
  can observe the traffic (a compromised device on the same Wi-Fi, an
  unencrypted guest network) can read them. Use a trusted network with
  WPA2/WPA3 and devices you control.
- **Never expose the port to the internet**: no router port-forward, no public
  tunnel, no public reverse proxy, no placing the LAN IP in public DNS. For
  play over the internet use the HTTPS deployment in
  [deployment.md](deployment.md) and the public checklist `go-live.md`.
- **No guest or public Wi-Fi.** Client isolation, captive portals and unknown
  devices defeat the premise of a trusted network.
- **DNS rebinding / Host not restricted.** The app serves whatever `Host`
  header a request carries; there is no host allowlist in this release. Do not
  publish an A record pointing a public name at the LAN address and do not use
  random public hostnames; open the app by its LAN IP. A host allowlist, an
  mDNS name and TLS on the LAN are outside the current scope.
- **The local edge protects rate limits, not confidentiality.** With
  `DCS_EDGE=local` the shim overwrites `x-real-ip` from the socket and deletes
  `X-Forwarded-For`, so a forged header cannot pick a rate-limit bucket; it
  does nothing to encrypt traffic. `DCS_EDGE=proxy` trusts the proxy headers
  again and is only correct behind a proxy that overwrites them.

### Who can reach the app

- **Any device in the LAN can open `/login` and `/admin`.** The perimeter is
  the network, not the application. The role checks, rate limits, blocking,
  sudo window and account quotas still apply, but a neighbour on the same
  Wi-Fi is a real actor. Change the bootstrap administrator password
  immediately, delete `.initial-admin.txt`, and use a unique password.
- Registration is open by default. If not everyone on the network should get
  an account, close registration or restrict sign-in to staff in `/admin`.
- A stolen session cookie stays valid until logout, revocation or its 14-day
  expiry; HTTPS removes network interception, but not theft from the device.
  `DCS_LAN=1` removes the `Secure` flag, so the cookie can also be sent over
  HTTP if a request is made to the same host over HTTP. Sign out everywhere
  from `/settings` if a device is lost.
- Two-factor authentication (TOTP) and backup codes protect the account after
  the password, but they do not protect the password, the recovery phrase or
  the cookie on the wire. The recovery phrase is a full account secret: keep
  it offline, not in a note on the same laptop.

### Invite, display and share links

Invite links, display links and sheet share links use the server-provided
origin (`PublicInstanceConfig.links.origin`, computed in
`src/lib/links/server-origin.ts`), not `window.location.origin`:

- **LAN/private:** `DCS_CONNECT_URL`, the request host when it is not loopback,
  or the first LAN address from `os.networkInterfaces()`. Opening the admin
  panel at `http://localhost:<port>` no longer produces `localhost` links; the
  link points to the LAN address. With several interfaces, set
  `DCS_CONNECT_URL` to pin the address phones should use.
- **Public HTTPS:** `instance.publicUrl` / `DCS_PUBLIC_URL` when set, otherwise
  the request origin (`X-Forwarded-Host`/`Host`). LAN addresses are never
  substituted in this mode.
- **Open the admin panel and table screens at `http://<ip>:<port>`** where
  possible: it gives the same origin and avoids relying on the fallback. The
  launcher opens the LAN address when it ships.
- **A changed DHCP address breaks old links** (unless `DCS_CONNECT_URL` pins a
  stable name/address). Reissue the invite or display link after the address
  changes; sheets, tables, grants and memberships are unaffected. The same
  applies to share links: re-share from the new address.
- The display page is read-only and the invite code is short-lived and
  rate-limited as in public mode; they are still bearer credentials — anyone
  who has the link can open it while it is valid. Treat them like the sheet
  itself, not like a secret you send to a public chat.

### Mail and the empty `publicUrl`

- The private preset leaves `instance.publicUrl` empty and `mail.enabled=false`.
  Mail needs an HTTPS canonical URL (from `instance.publicUrl` or
  `DCS_PUBLIC_URL`), and a LAN URL is plain HTTP, so the mail channel is
  unavailable: email verification, password reset by email (`contactEmail`)
  and the email sign-in code cannot be used.
- Play does not depend on mail: registration and sign-in with a password work,
  TOTP and backup codes work, and the recovery phrase is the way back into an
  account. An account that enrolled email codes as its only second factor
  cannot complete a sign-in while mail is off; use recovery or an
  administrator reset to disable it (see `security.md` in the repository).
- If you need mail, run the public HTTPS deployment with an HTTPS
  `instance.publicUrl`; do not put an `http://` LAN address into
  `instance.publicUrl` — the mail channel accepts HTTP only for loopback
  outside production and stays unavailable otherwise. Nothing else depends on
  `instance.publicUrl` for LAN play: invite, display and share links are built
  from the browser's origin, and `/docs`, export and the API do not use it; the
  value only feeds mail links and the optional metadata base (Open Graph).

### Backups are personal data

The data directory and every backup contain personal data and secrets: names,
logins, password and recovery-phrase hashes, TOTP secrets (encrypted with
`.totp-key`), sheets, tables, notes, journals, the mail queue and
`consents.jsonl` when used. `.session-secret` and `.totp-key` let a holder
forge sessions or decrypt TOTP secrets. Keep backups encrypted, off the
application folder, out of shared and cloud-synced directories, and copy at
least one off the laptop. The operator is responsible for the data even when
the privacy policy is disabled; see `security.md` (data directory privacy) in
the repository.

## Troubleshooting

| Symptom                                                         | Likely cause and fix                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phone cannot open `http://<ip>:<port>`                          | Not on the same network (guest Wi-Fi/isolation); firewall blocks the port; IP changed (DHCP); server bound to loopback — set `HOSTNAME=0.0.0.0` (archive) or `-H 0.0.0.0`, and allow the port on the private profile.                                                                                                                                 |
| Server starts, but only `127.0.0.1` is reachable                | `next start` ignores `HOSTNAME`: use `-H 0.0.0.0` (checkout) or run the archive's `node start.js` with `HOSTNAME=0.0.0.0`.                                                                                                                                                                                                                            |
| Startup fails with an environment error                         | `DCS_LAN=1` with `DCS_COOKIE_SECURE=1`, or `DCS_COOKIE_SECURE=1` with `DCS_COOKIE_INSECURE=1`; remove one. Check that `DCS_EDGE` is `proxy` or `local` and `DCS_LAN` is `0`/`1`.                                                                                                                                                                      |
| Login succeeds but the session is lost or the API answers `401` | The page was opened over HTTPS on a host where the LAN cookie is expected, or old `__Host-`/`Secure` cookies from another mode are present; use `http://<ip>:<port>`, clear cookies for that host, and check `DCS_LAN=1` in the server log (`lan_mode` warning).                                                                                      |
| `/api/health` answers `503` `degraded`                          | Data directory missing/not writable for the service user, or free disk space below `DCS_MIN_FREE_BYTES`; check `DCS_DATA_DIR`, permissions and `checks.disk`/`df`; the app does not create a writable directory itself.                                                                                                                               |
| A page or request answers `503`                                 | Data directory unavailable or maintenance mode; check `/api/health` and the server log.                                                                                                                                                                                                                                                               |
| Server exits with `Data directory is already in use`            | Another process holds `.instance.lock` on the same data directory; stop it. A stale lock from a crashed process is cleared on the next start.                                                                                                                                                                                                         |
| Server refuses to start after copying an old data directory     | Baseline preflight found old files and automatic conversion was disabled, failed or skipped (for example a direct `server.js` start); stop the server, run `node ops/data-upgrade.mjs --dry-run` (archive) or `npm run data:upgrade -- --dry-run` (checkout), then `--apply`, or start through `start.js`/the launcher with `DCS_AUTO_UPGRADE` unset. |
| `--apply` exits `1` with an invite-key error                    | The data has invite/display records and the script has no key; pass `--invite-key`, set `DCS_INVITE_KEY`/`DCS_SESSION_SECRET`, or keep the existing `<data-dir>/.session-secret`. Do not use a different key: old records are cleared with a warning.                                                                                                 |
| Port already in use (`EADDRINUSE`)                              | Another process or a second copy of the server uses `PORT`; stop it or choose another `PORT`, then update the firewall rule and URLs.                                                                                                                                                                                                                 |
| An invite or display link points to `localhost`                 | The link was created from a `localhost` tab; open the table at `http://<ip>:<port>` and reissue the link.                                                                                                                                                                                                                                             |
| Mail or the test letter is unavailable                          | Expected with an empty `publicUrl` and `mail.enabled=false`; LAN mode does not provide mail.                                                                                                                                                                                                                                                          |

For the full data layout and write-safety rules, see `data-storage.md` in the
repository; for the storage protocol and locks, see `storage.md`; for the
threat model and invariants, see `security.md`.

## Bundled L1 kit

The Node archive (L0) above is the path that works with an installed Node.js.
It already ships the launcher `launcher.mjs` and the `start.cmd`,
`start.command`, `start.sh` wrappers: with Node installed, `node launcher.mjs`
or a wrapper starts the server with the LAN defaults, chooses a port and a data
directory and opens the LAN address. A **bundled kit** (L1) is a separate
distribution level that adds `runtime/` (a pinned Node.js runtime); its
wrappers prefer `runtime/node` and need no installed Node.

### Kits, archives and contents

A release that ships L1 publishes the Node archive (L0) and three kits; stable
releases from 0.57.0 also publish a per-user Windows installer:

| Kit               | Archive                           | Platform                           | Runtime in the kit                                  |
| ----------------- | --------------------------------- | ---------------------------------- | --------------------------------------------------- |
| Windows           | `dcs-<version>-win-x64.zip`       | Windows 10/11 x64                  | `runtime/node.exe`                                  |
| Windows installer | `dcs-<version>-win-x64-setup.exe` | Windows 10/11 x64                  | `runtime/node.exe` (installed from the win-x64 kit) |
| macOS             | `dcs-<version>-mac-arm64.zip`     | macOS arm64 (Apple silicon)        | `runtime/node`                                      |
| Linux             | `dcs-<version>-linux-x64.tar.gz`  | Linux x64, glibc (not musl/Alpine) | `runtime/node`                                      |

Intel Macs are the **second wave**: `dcs-<version>-mac-x64.zip` is not part of
this release. On an Intel Mac use the Node archive (L0) with Node.js >= 22.12,
or wait for the second-wave kit.

Each archive unpacks into one folder, `dcs-<version>-<target>/`, with the same
payload as the Node archive (`server.js`, `start.js`, `launcher.mjs`, the
desktop agent modules `desktop-agent.mjs`, `desktop-ops.mjs`,
`desktop-protocol.mjs`, `desktop-settings.mjs` and the uninstall helper
`desktop-uninstall.mjs`, the `start.*` wrappers, `ops/`, `README.md`,
`RUNNING.md`, `docs/lan.md`, `docs/deployment.md`, the config templates,
`keys/`, `licenses/`, `NOTICE`) plus:

- `runtime/node` (macOS/Linux) or `runtime/node.exe` (Windows) — the pinned
  Node.js 24.x runtime. The wrappers and the launcher call it directly; the
  host's Node.js is not used and `npm` is not needed;
- `runtime/LICENSE` — the Node.js license, and `runtime/README.txt` — the
  exact version, source URL and pinned SHA-256;
- `dcs-tray.exe` (Windows only) — the native Win32 tray: it starts the hidden
  agent and the server, opens the browser and manages the server from the tray
  icon; see [Windows installer (L2)](#windows-installer-l2-0570). The macOS
  and Linux kits never carry `dcs-tray.exe`;
- a Node.js section in `NOTICE`, which points at `runtime/LICENSE`.

The server payload is built once on Linux; the runtime is the official
Node.js archive for each platform and is verified against the pinned SHA-256
hashes in the repository (`scripts/runtime.json`). Nothing is compiled on
Windows or macOS, and the kit is relocatable: the runtime travels inside the
folder. `SHA256SUMS` covers the Node archive and every kit; `SHA256SUMS.sig`
signs that file when the release key is configured.

### First start and wrappers

Unpack the kit and start it with the wrapper — no commands and no Node.js
install are required:

- **Windows:** unpack the zip and start `dcs-tray.exe`: the tray icon starts
  the hidden agent and server in the background and opens the browser; the
  tray menu opens the app, stops/restarts the server and enables LAN access.
  `start.cmd` stays in the folder as the emergency console entry point. Or use
  the installer `dcs-<version>-win-x64-setup.exe`, which unpacks the same
  payload into `%LOCALAPPDATA%\DigitalCharsheets\app` and adds the tray
  shortcuts and an uninstaller (see
  [Windows installer (L2)](#windows-installer-l2-0570));
- **macOS:** unpack the zip, then right-click `start.command` → **Open** on the
  first launch (after the confirmation, a double-click works);
- **Linux:** unpack the tarball, then run `start.sh` (`./start.sh`, or
  `sh start.sh` if the executable bit was lost).

The wrappers change into the kit folder, run `runtime/node` (or
`runtime/node.exe`) when it is present — falling back to an installed `node` in
L0 — and start `launcher.mjs`. The launcher starts the server in LAN mode on
`0.0.0.0`, picks a free port (3000–3010, remembered in
`<data-dir>/launcher.json`), opens the browser at the LAN address (not
`localhost`) and prints the address, the first-administrator credentials and
the menu. A console window stays open while the server runs; its menu starts
and stops the server, runs backup/restore, shows logs and opens the data
folder. On Windows the normal entry point is `dcs-tray.exe` (or the Start Menu
shortcut created by the installer); `start.cmd` keeps the console launcher
available as a fallback.

### Data directory and `--portable`

The kit keeps the application and the data apart: the unpacked folder can be
replaced on an update, the data directory is not touched. By default
`launcher.mjs` uses a per-user folder:

- Windows: `%LOCALAPPDATA%\DigitalCharsheets\data`
- macOS: `~/Library/Application Support/DigitalCharsheets/data`
- Linux: `${XDG_DATA_HOME:-~/.local/share}/digital-charsheets/data`

Precedence: `--data-dir` > `--portable` > `DCS_DATA_DIR` > the per-user folder.
`--portable` keeps `./data` next to the application (inside the kit folder); it
is an explicit choice, not the default, and backups taken there must be copied
out before the folder is replaced on an update.

- `--portable` suits a USB stick or a self-contained folder; the normal choice
  is the per-user folder, which survives unpacking a new kit beside the old
  one.
- `<data-dir>/launcher.json` stores the chosen port, version, time and a small
  `backup` block (`launches`, optional `lastReminderAt`/`lastBackupAt`); no
  credentials or secrets. Every 10th successful start (and only when no backup
  was made from the menu or the last one is older than 14 days) the launcher
  prints one reminder line; `Backup`/`Restore` in the menu update
  `lastBackupAt` and reset the counter.
- server logs go to `<data-dir>/logs/server.log`.
- backups go to `<data-dir>/../backups` (or `DCS_BACKUP_DIR`); with
  `--portable` that is `<app>/backups`, inside the application folder.
- `DCS_CONFIG_PATH` / `DCS_CONFIG` point at `dcs.config.json`; the launcher
  uses `dcs.config.private.example.json` from the kit unless you set your own.
  Your config and data directory should live outside the kit folder: the next
  kit does not include them, and replacing the folder must not remove them.
- Starting from the kit needs no manual environment variables: the launcher
  sets `DCS_LAN=1`, `DCS_EDGE=local`, `HOSTNAME=0.0.0.0`, `DCS_DATA_DIR` and
  `PORT`. Explicit `DCS_*` values you set win unless they conflict with LAN
  mode (for example `DCS_LAN=0` with `DCS_COOKIE_SECURE=1`); a conflict stops
  the start with an environment error.
- Service options: `--port PORT`, `--portable`, `--data-dir DIR`, `--no-open`,
  `--headless` (foreground, no menu or browser; used by CI), `--open-connect`
  (open `/connect` in the browser instead of `/`, including for an already
  running instance), `--connect` (print the connect addresses and the
  `/connect` link, then exit; it does not start a server or open a browser) and
  `--help`.

### Updating a kit

There is no in-place updater for the kits: an update is a new kit folder
unpacked beside the old one. Data and config stay outside the application
folder (unless you chose `--portable`), so the new kit does not touch them. On
Windows the L2 installer is the exception: running a newer `setup.exe` replaces
the application folder in place and keeps `data/` (see
[Windows installer (L2)](#windows-installer-l2-0570)).

1. **Back up** the data directory (launcher menu → Backup, or
   `node ops/dcs-backup.mjs`). With `--portable`, copy the backups out of the
   kit folder first.
2. **Verify** `SHA256SUMS` (and `SHA256SUMS.sig` when shipped) before
   unpacking, as for the L0 archive.
3. **Unpack** the new kit beside the old one (for example both under
   `/opt/dcs/releases/`); do not unpack over the running folder.
4. **Stop** the server (menu or `Ctrl+C`), then start the new folder with the
   same `start.*` wrapper. The runtime is inside the new folder; nothing
   system-wide is installed or replaced.
5. **Check** `/api/version` and `/api/health`, sign in and open a sheet and a
   table. If the release changed the data baseline, the new kit's launcher /
   `start.js` converts it automatically before the first start with the new
   kit's `ops/data-upgrade.mjs --auto`; the manual `--dry-run`/`--apply` forms
   remain for review (see
   [Data baseline and upgrades](#data-baseline-and-upgrades)).
6. **Roll back** by stopping the server and starting the previous kit folder.
   If the baseline was converted, restore the backup taken in step 1 first.
   Keep the old folder until the new one has been checked.

### Windows installer (L2, 0.57.0+)

Windows x64 also has a **per-user installer**:
`dcs-<version>-win-x64-setup.exe` (built from the win-x64 kit, see
[deployment.md](deployment.md#release-archive)). It is an unsigned NSIS
installer (OS signing is deferred; the build hook is described in
[deployment.md](deployment.md#release-archive)):

1. Download `setup.exe` and verify it against `SHA256SUMS` (and
   `SHA256SUMS.sig` when shipped), as for any other release file.
2. Double-click it. Windows SmartScreen asks once (**More info → Run anyway**);
   there is no UAC prompt for the installation itself: it runs as the current
   user (`RequestExecutionLevel user`).
3. Choose the folder on the directory page (default
   `%LOCALAPPDATA%\DigitalCharsheets\app`) and the options on the next page.
   The installer copies the same payload as the win-x64 kit, adds
   `lan-access.cmd` and `uninstall.exe`, writes the HKCU uninstall entry and
   creates the tray shortcuts. `data/` is not part of the payload.
4. On the finish page the application starts (the checkbox is on by default):
   `dcs-tray.exe` puts the icon into the tray, starts the server in the
   background and opens the browser at the LAN address. The first-administrator
   password is in `<data-dir>\.initial-admin.txt`; the tray shows it once in
   the first-run dialog; delete the file after changing the password.

**Shortcuts and options.**

- The Start Menu always gets the folder **Digital Character Sheets** with the
  application shortcut; the desktop shortcut is checked by default. Both open
  `dcs-tray.exe` (not `start.cmd`): the tray starts the server in the
  background and opens the browser. There is no LAN shortcut in the Start Menu
  any more; the installer removes the old «Allow LAN access» /
  «Разрешить доступ из локальной сети» link on install, update and uninstall.
- `start.cmd` stays in the application folder as the emergency console entry
  point; `lan-access.cmd` stays there as the fallback LAN helper.
- **Start at Windows sign-in** is unchecked by default; it creates the
  Startup shortcut `Digital Character Sheets.lnk` →
  `dcs-tray.exe --background`. At sign-in the tray starts the server in the
  background without a browser window; a later Start Menu launch opens the
  running server in the browser. The tray menu and the first-run dialog toggle
  the same Startup shortcut later.
- **Allow LAN access** is unchecked by default. When checked, the installer
  runs `dcs-tray.exe --allow-lan` once: Windows asks for
  administrator confirmation, and the tray adds a private-profile firewall rule
  for `runtime\node.exe` (not a fixed port). Cancelling UAC shows a message and
  does not fail the installation; a missing `runtime\node.exe` is reported too.
  Enable LAN access later from the tray menu (**Allow access from the local
  network**) or with `lan-access.cmd`.
- The application is installed under `%LOCALAPPDATA%\DigitalCharsheets\app`
  by default; another folder can be chosen on the directory page. The data
  folder is always `%LOCALAPPDATA%\DigitalCharsheets\data`; the installer and
  updates never touch it, and the uninstaller keeps it unless you explicitly
  choose to delete it (see **Uninstall**). `desktop.json`, the data folder and
  `backups/` live outside the application folder and survive updates; the
  installer never creates, overwrites or removes them.

**Update:** download and verify the new `setup.exe` and run it. Closing the
application first is optional: the installer stops the running tray and server
itself. The helper extracted from setup runs
`dcs-tray.exe --shutdown --report-running --app-dir <app>` before touching any
file; its exit code decides what happens (the helper installed by an older
version is not used):

| Code | Meaning                                                     | What setup does                                                                                 |
| ---- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `0`  | the app was not running                                     | replaces the files; does not start the app in `/S`                                              |
| `4`  | the tray was running and stopped cleanly                    | replaces the files, then starts the tray in the background (`--background`; no browser in `/S`) |
| `2`  | old console processes from the app folder are still running | shows a message and aborts **before** removing or replacing any file; nothing is killed         |
| `1`  | timeout or helper error                                     | shows a message and aborts **before** any file is changed                                       |

The update uses the same folder (the installer remembers a custom one):

- **Default folder** (`...\DigitalCharsheets\app`): the payload and manifest
  are unpacked into `app.staging` next to the app and checked; the old app is
  renamed to `app.old`, `app.staging` becomes `app`, portable `app\data`
  moves into the new app, the required files are checked again and only then
  `app.old` is removed. If any step fails (a locked file, antivirus, an
  incomplete payload), the new copy is moved out of the way, `app.old` is
  renamed back with its data and the installation is aborted with a non-zero
  exit code. An interrupted update that left `app.old` with the data is
  restored on the next run instead of deleting the only copy of portable data.
- **Custom folder:** the new payload is unpacked into `.dcs-staging` inside
  the folder and checked; then only the files listed in the manifest of the
  previous installation are removed and the staged files are moved into place.
  Foreign files and `data/` are kept. A failure restores the previous manifest
  so the next run can finish the cleanup and aborts; some previous files may
  already have been replaced in that rare case.
- **Shortcut choices** are taken from the actual `.lnk` files when an update is
  detected: a present desktop/Startup shortcut keeps its checkbox selected, an
  absent one keeps it clear, so an update never silently turns desktop or
  autostart off (or back on). A clean install keeps the defaults: desktop on,
  autostart off. `desktop.json`, `data/` and `backups/` are not overwritten.
- **Old console version:** the update refuses to silently kill an old
  `runtime\node.exe` started from the app folder (`start.cmd`); close the
  console and run setup again. This is the one-time transition from the console
  entry point to the tray.

**Language:** every interactive install starts with the standard NSIS language
dialog (`MUI_LANGDLL_*`; **English / Русский**); the language saved from the
previous run is pre-selected. Cancel in this dialog exits before any file or setting is changed.
The choice is stored per user in `HKCU\Software\DigitalCharsheets\InstallerLanguage`
(also used as the `/S` default). The tray's own language lives in
`desktop.json` as `language: "auto" | "en" | "ru"` (default `auto` = Windows UI
language) and can be changed in the tray settings window; the change applies
immediately to the tray menu, tooltip and window. On a **clean install only**
(no install manifest, `dcs-tray.exe` or `launcher.mjs` in the app folder) and
only when `%LOCALAPPDATA%\DigitalCharsheets\desktop.json` does not exist yet,
setup atomically (temp file + rename) seeds the minimal
`{"version":1,"language":"en"|"ru"}` file: Russian when the installer language
is Russian (NSIS `1049`), English otherwise. Updates never change or create
`desktop.json`, and an existing file (for example with `language: "auto"`)
always wins; a seeding error is reported in the details but does not fail the
installation. Setup passes `--lang en|ru` (derived from the selected installer
language) to every helper call — `--shutdown`, `--allow-lan`, `--uninstall-data`
and `--remove-lan` — so helper dialogs and messages use the same language; the
tray reads `desktop.json` for GUI launches and without `--lang`. The uninstaller
remembers the installer language and passes the same `--lang` to its helpers.

**Uninstall:** use Settings → Apps → Installed apps → Digital Character Sheets
(or `uninstall.exe` in the app folder, or `uninstall.exe /S` for a silent
uninstall). The uninstaller uses the remembered installer language without
asking; if no language was saved, it shows the language dialog interactively
(or follows the Windows UI language in `/S`); cancelling that dialog exits
without changes. The interactive uninstaller first stops the tray and server
through the installed `dcs-tray.exe --shutdown --report-running --lang en|ru`:
an old console process or a tray that does not stop aborts before any file is
removed. It then runs the installed `dcs-tray.exe --uninstall-data --lang en|ru`:
the native dialogs ask whether to delete your data (default **No** — keep),
then, if you chose to delete data,
whether to make a **final backup** (default **Yes**; the folder picker starts at
Documents and defaults to `Documents\Digital Character Sheets Backups`; if you
decline or cancel the picker, a separate confirmation asks whether to delete
without a backup, default **No**), and separately whether to delete the backups
(default **No** — keep). Cancelling any question aborts the uninstall with
nothing removed. The helper creates the final backup archive(s) with
`.sha256` sidecars in the chosen folder and deletes only the confirmed
`data/`/portable `app\data` and `backups/` targets through
`desktop-uninstall.mjs` (which refuses system, root, home, Desktop/OneDrive,
`appDir` and overlapping targets). Only after this step are the app files,
shortcuts, autostart entry and HKCU registry entries removed; then
`desktop.json` and `data-move.json` are deleted. If app files are still in use,
the uninstaller aborts before removing shortcuts and registry entries so it
stays available for a retry; a data/backups choice already made stays applied.
Kept `data/`, `backups/` and logs remain in `%LOCALAPPDATA%\DigitalCharsheets`;
the folder is removed only when it is empty. The firewall rule is removed
best-effort by the helper from the uninstaller's temporary folder
(`dcs-tray.exe --remove-lan --lang en|ru`): no rule means no UAC prompt; a present rule asks
for administrator confirmation once, and cancelling UAC or an error only shows a
message — the uninstall continues. If the rule is still there, delete
**Digital Character Sheets (LAN)** in Windows Security → Firewall manually.

**Silent install and silent uninstall:** `setup.exe /S` uses the defaults on a
clean install (desktop shortcut on, autostart and LAN access off) and does not
start the application; add `/D=<folder>` (last parameter, unquoted) to install
elsewhere. `/S` never shows the language dialog: it uses the saved
`InstallerLanguage` or the Windows UI language, and a clean `/S` install seeds
`desktop.json` from that language (`ru` for `1049`, otherwise `en`); an update
never creates or changes `desktop.json`. An `/S` update follows the actual
shortcuts (for example, a Startup shortcut created earlier stays enabled) and
restarts a tray that was running in the background without opening a browser.
`uninstall.exe /S` never shows UI and never calls the interactive data helper:
**data and backups are always kept**, and no UAC prompt is shown; it removes the
app, shortcuts, Startup entry, `desktop.json`, `data-move.json` and HKCU entries
(including `InstallerLanguage`). The uninstaller runs only the
old unelevated `netsh` fallback for the firewall rule, so without administrator
rights the rule stays (remove it manually). `desktop-uninstall.mjs` is required
in the installed folder and is checked together with the tray at install and
update time. The build-time hook `DCS_SIGN_CMD` is described in
[deployment.md](deployment.md#release-archive); without a certificate the setup
remains unsigned and SmartScreen asks once.

The installer is exercised on a Windows runner before a stable release: the
`portable.yml` job `smoke-installer` runs
`scripts/l2/installer-smoke.ps1` (from the repository), which installs the
`setup.exe` from the `portable-kits` artifact silently (`/S`), verifies the
files, version, shortcuts (Start Menu and desktop → `dcs-tray.exe`, no old LAN
link, no Startup by default) and HKCU uninstall entry, runs `kit-smoke`
against the installed app with its own runtime and `--headless --no-open`,
checks that an old console process blocks an update without touching files or
`data/`, runs an update over a running tray (`--report-running` → 4, health
200, version, `desktop.json` and portable `data/` kept, desktop and Startup
shortcuts kept), uninstalls while the tray is running (`/S`: files, shortcuts,
registry, `desktop.json` and `data-move.json` removed; `data/`, portable data
and `backups/` kept), then reinstalls to exercise a locked-file abort, a locked
`app.staging` abort, recovery from an interrupted swap (`app.old` with portable
data), and the interactive `--uninstall-data` helper branches with its
test-hook environment: keep (default), cancel, delete data, delete backups,
delete both, a final backup archive with `.sha256` in the chosen folder, and no
data left; it also checks that `--remove-lan` without a rule returns 0 without
UAC, and that a silent uninstall keeps data and backups even when the helper's
test hook asks to delete them. The language block checks seeding on clean `/S`
installs (`InstallerLanguage` `1049` → `{"version":1,"language":"ru"}`,
`1033` → `"en"`), that an update with another saved language does not change the
seeded file, that an existing `desktop.json` (`language: "auto"`) is not
overwritten, that an update without `desktop.json` does not create it, and that
`/S` uninstall keeps data and removes `InstallerLanguage`; helper calls are
checked with `--lang`. The interactive language dialog, its Cancel, and the
uninstaller remembering the installer language are checked manually on Win11.
That covers the path from `setup.exe` to a running app, both update paths,
rollback and uninstall; the SmartScreen prompt for the unsigned installer, the
MUI pages, the LAN UAC allow/cancel flow, enabling desktop/autostart in the GUI
and a custom folder remain manual Windows checks (the procedure is in
`docs/testing.md` from the repository). The installer is Windows-only; macOS
and Linux L2 are later, and the L1 kits remain the other platforms' path.

### Size, permissions and OS prompts

- **Size:** the Node archive (L0) is about 19–21 MiB. A kit adds the pinned
  Node.js runtime: in the 0.50.0 build the kits are 54–62 MiB archived and
  about 170–210 MiB unpacked. The release budget is at most 80 MB per kit archive
  and at most 300 MB unpacked; allow for that much free disk space. The build
  prints the actual archive sizes; the unpacked payload itself is the same as
  L0.
- **Permissions:** inside the archives `runtime/node`, `start.command` and
  `start.sh` carry mode `0755`, and `start.cmd` uses CRLF. `tar -xzf` and
  `unzip` normally restore the executable bit; if a file manager or copy step
  loses it, run `chmod +x runtime/node start.sh start.command` in the kit
  folder (Linux/macOS). The kit is a per-user folder: no installer, no admin
  rights, no system-wide Node.js changes.
- **Operating-system prompts:** bundled kits are not signed with a paid OS
  certificate. Windows SmartScreen and macOS Gatekeeper may ask for one
  confirmation on the first launch: on Windows **More info → Run anyway**, on
  macOS right-click `start.command` → **Open** (or System Settings → Privacy &
  Security → **Open Anyway**). After that one confirmation the kit starts
  normally; do not disable the OS protection. The `SHA256SUMS` checksums and the
  SSH signature of `SHA256SUMS.sig` (when present) verify the release files;
  that is release integrity, not an OS signature.
- **Logs and control:** a foreground window or the kit's menu stops the server
  with `Ctrl+C`/`SIGTERM`; the server log is `<data-dir>/logs/server.log`. The
  server behavior, cookies, health endpoints, backups and data baseline are the
  same as in the L0 sections above; the archive's `RUNNING.md` remains the
  reference for files under `ops/`.
- **Address and first run:** the kit prints the LAN address(es) and the first
  administrator credentials from `.initial-admin.txt`, and opens the browser at
  the LAN address rather than `localhost` so invite and display links work. Use
  `--open-connect` (or the card in `/admin`) to open `/connect` with the QR
  code and a plain text link for phones; `--connect` prints the same addresses
  and exits without starting a server. The launcher opens on `0.0.0.0`; allow
  its process through the firewall on the private profile only (see
  [Bind, address and firewall](#bind-address-and-firewall)).

If the kit does not ship `runtime/` and a `start.*` wrapper, follow the L0
instructions in this page: install Node.js >= 22.12 and run `node start.js`.

## Related

Files that ship with the archive:

- [deployment.md](deployment.md) — production start, environment variables, HTTPS, backups
- [README.md](../README.md) — product overview and quick start (the archive's own README in a release)
- [CHANGELOG.md](../CHANGELOG.md) — released versions
- [`.env.example`](../.env.example) — runtime variables and the LAN warning
- [`dcs.config.private.example.json`](../dcs.config.private.example.json) — private-instance preset
- [`dcs.config.example.json`](../dcs.config.example.json) — public instance template
- [LICENSE](../LICENSE) and [NOTICE](../NOTICE) — license and content boundaries
- [keys/README.md](../keys/README.md) — release signing key and signature verification

Repository documentation and code (not shipped in the archive): `security.md`,
`go-live.md`, `data-storage.md`, `parties.md`, `admin.md`, `architecture.md`,
`testing.md`, `development.md`, `api.md`, `storage.md`,
`adr/0013-data-baseline.md`; `src/lib/env.ts`,
`src/lib/security/cookie-flags.ts`, `src/lib/security/rate-limit.ts`,
`scripts/lan-edge-shim.cjs`, `scripts/start.mjs`.
