---
title: "Deployment"
description: "Production start, environment variables, data dir, HTTPS, backups and baseline upgrades"
---

# Deployment

The app ships as a **self-hosted Next.js server** with a data directory on
infrastructure you control. There is no database, no external queue and no
required cloud service.

## Build and start

```bash
npm ci
npm run build
npm start
```

The server listens on port `3000` by default; set `PORT` to change it.

The build needs the dev dependencies; the runtime needs the production
dependencies and the generated `.next/` directory.

## Release archive

`npm run release` (from the repository; an archive operator does not rebuild)
builds the app and writes a self-contained archive to `dist/`:

- `dcs-<version>-node.tar.gz`
- `dcs-<version>-node.zip`
- `SHA256SUMS` (the two L0 files; with `--kits` — two L0 + three kits; with
  `--kits --installer` — plus the Windows installer)
- `SHA256SUMS.sig` (when `DCS_RELEASE_SIGNING_KEY` is set)

With `--kits` (`npm run release -- --kits` or `node scripts/release.mjs
--kits`) the same build additionally packs the L1 bundled kits for machines
without Node.js:

- `dcs-<version>-win-x64.zip` — Windows x64, `runtime/node.exe` and (from
  0.60.0) the native tray helper `dcs-tray.exe`;
- `dcs-<version>-mac-arm64.zip` — macOS on Apple silicon, `runtime/node`;
- `dcs-<version>-linux-x64.tar.gz` — Linux x64 (glibc), `runtime/node`.

Stable releases from 0.57.0 also add the per-user Windows installer
`dcs-<version>-win-x64-setup.exe` (built from the win-x64 kit, see below).

Each kit is the same payload as the Node archive plus `runtime/` (the pinned
Node.js 24.x runtime from `scripts/runtime.json`, with `runtime/LICENSE` and
`runtime/README.txt`) and the Node.js section in `NOTICE`. `SHA256SUMS` then
covers the Node archive and all three kits, and `SHA256SUMS.sig` signs that
combined file. Intel Macs are the second wave: `dcs-<version>-mac-x64.zip` is
not built by this release. The runtime is downloaded from nodejs.org into
`.cache/runtime` (or `RUNTIME_CACHE`) and checked against the pinned SHA-256;
packaging a kit needs `python3` (or `zip`) and `tar` on the build host, not
on the user's machine.

From 0.60.0 `--kits` also builds the native Windows tray helper
`dcs-tray.exe` (C++17/Win32, statically linked MinGW-w64 runtime) and copies
it only into the `win-x64` kit: the helper starts the hidden Node agent
(`launcher.mjs --desktop-agent`) without a console and owns the tray icon,
menu and graceful shutdown. The sources, protocol and build notes are under
`scripts/wintray/` (from the repository). The build host needs MinGW-w64
(`g++-mingw-w64-x86-64`, which provides `x86_64-w64-mingw32-g++` and
`windres`) next to NSIS; a missing compiler is a build error, not a silent
skip. The L0 archives, the macOS kit and the Linux kit never carry
`dcs-tray.exe`.

`--installer` (Windows L2, 0.57.0+; requires `--kits`) additionally builds
`dcs-<version>-win-x64-setup.exe` from the win-x64 kit: a per-user NSIS
installer (`scripts/l2/installer.nsi`) that installs the same payload into
`%LOCALAPPDATA%\DigitalCharsheets\app` (with a directory page), writes the
HKCU uninstall entry and creates the Start Menu and desktop shortcuts to
`dcs-tray.exe`, the optional Startup shortcut (`dcs-tray.exe --background`) and
the fallback `lan-access.cmd`; the LAN option runs `dcs-tray.exe --allow-lan`
(one UAC prompt, cancelling does not fail setup). User data stays in
`%LOCALAPPDATA%\DigitalCharsheets\data` (or the configured folder) and
survives updates and uninstall; backups live next to it as `backups` (or the
configured backup folder). Updating over a running tray stops it with
`dcs-tray.exe --shutdown --report-running`, stages the new app next to the old
one, swaps with rollback on failure, keeps portable `data/`, and restarts the
tray only if it was running; old console installations are reported and block
the update before any file is removed. The uninstaller stops the tray, keeps
data and backups unless the interactive helper (`dcs-tray.exe --uninstall-data`
with `desktop-uninstall.mjs`) is explicitly told to delete them, can create a
final backup into a user-chosen folder, removes the LAN rule best-effort, and
`/S` never deletes data or backups and shows no UI. The LAN helper
`lan-access.cmd` stays as a console fallback; the old Start Menu LAN shortcut
is not created and is removed on update.
The build host needs `makensis` from NSIS 3 (`apt-get install -y nsis` on
Ubuntu/Debian; `DCS_MAKENSIS` overrides the path); `7z`/`p7zip-full` is no
longer needed. `setup.exe` is built before `SHA256SUMS`, so it is covered by
`SHA256SUMS`/`SHA256SUMS.sig` in both the portable workflow and the release.
The installer is not Authenticode-signed by default (Windows SmartScreen asks
once; UAC is not shown because the installer is per-user). Signing is deferred:
if `DCS_SIGN_CMD` is set, the builder runs that command with the setup.exe path
(replacing `{file}` or appending it as the last argument) and hashes the file
after signing; without it the build logs that setup.exe is unsigned.

The stable release workflow passes `--installer` only for 0.57.0 and later;
0.56.x stable releases keep the seven base assets. Pre-release tags still
build nothing and publish source archives only.

For a stable tag the release workflow attaches the Node archive, the three
kits, the Windows installer (0.57.0+) and `SHA256SUMS`/`SHA256SUMS.sig` to the
GitHub Release — eight assets in total from 0.57.0; a pre-release tag
(`vX.Y.Z-rc.N`) is published as a GitHub
pre-release with the source archives only, without building or signing. Without
`--kits` the output is the Node pair only, as before. Unpacking, starting and
updating a kit is described in [lan.md](lan.md#bundled-l1-kit); the Windows
installer (shortcuts, autostart, LAN helper, language choice, uninstall, silent
`/S`) is in [lan.md](lan.md#windows-installer-l2-0570); the CI matrix that runs each kit on
its own OS and the Windows installer smoke are in
[testing.md](testing.md#portable-kits-ci-and-kit-smoke).

The archive contains `server.js`, `start.js`, `lan-edge-shim.cjs`, the traced
`node_modules`, `.next/server`, `.next/static`, `public/`,
`dcs.config.example.json`, `dcs.config.private.example.json`, `.env.example`,
`THIRD-PARTY-NOTICES.md`, `licenses/` (full texts for the packages actually
shipped, the vendored Scalar/SheetJS assets and the `OFL` fonts), its own
`README.md` (a product and start page, not this development README),
`CHANGELOG.md`, `RUNNING.md` (the complete operator guide), this page as
`docs/deployment.md`, `docs/lan.md`, the launcher `launcher.mjs` with the
`start.cmd` / `start.command` / `start.sh` wrappers, the public release key
under `keys/` and the portable operator set under `ops/`
(`ops/dcs-backup.mjs`, `ops/data-upgrade.mjs`, `ops/dcs-prod.service`, copied
from `scripts/` by `release.mjs`). It runs with Node.js >= 22.12 and needs
neither `npm install` nor a network connection:

```bash
tar -xzf dcs-<version>-node.tar.gz
cd dcs-<version>
DCS_DATA_DIR=/var/lib/dcs PORT=3000 HOSTNAME=127.0.0.1 node start.js
```

Verify the archives (the public key is in `keys/` in the repository and in the unpacked archive):

```bash
sha256sum -c SHA256SUMS
ssh-keygen -Y verify -f keys/allowed_signers \
  -I release@digitalcharsheets -n file \
  -s SHA256SUMS.sig < SHA256SUMS
```

`start.js` sets `DCS_GIT_COMMIT` and `DCS_BUILD_DATE` for `/api/version`; the
data directory, `dcs.config.json` and the session secret stay outside the
archive. `data/`, `.git`, `scripts/`, `src/`, `tests/` and the local config are
never packed: the archive holds only the built server, its docs and the
operator set. The repository keeps the same operator tools under `scripts/`
and `scripts/deploy/` (from the repository: `dcs-backup.sh`,
`data-upgrade.mjs`, `dcs-prod.service`) and the development README; the
archive-side counterpart is `ops/` — the portable copies that the self-hosted
packaging adds to the archive — and `RUNNING.md` is the single entry point for
start, stop, logs, backup/restore, upgrades and troubleshooting.
The docs shipped with the archive are `docs/deployment.md` and `docs/lan.md`;
the remaining pages under `docs/` belong to the repository. LAN mode is
documented in [lan.md](lan.md).

The archive has no native modules: image optimization is disabled
(`images.unoptimized`), so `sharp`/libvips are build-time tools and are not
traced. That keeps the same `.tar.gz`/`.zip` valid on any OS with Node.js and
removes the only LGPL dependency from the shipped artifact.
`scripts/release.mjs` (from the repository) fails before packing if the license
bundle is incomplete or the archive link-check fails; the packages actually
shipped and their texts are listed in `licenses/README.md`. Fonts
(`next/font/local`) and `xlsx` are vendored, so the build does not depend on
Google Fonts or `cdn.sheetjs.com`.

Before packing, the link-check validates every relative link in `RUNNING.md`,
the archive `README.md`, `docs/lan.md` and `ops/`, and checks that commands and
file references in those operator documents point to files present in the
archive (`node ops/...`, `node start.js`, configs, keys, licenses). A reference
to a repository-only file (`scripts/`, `src/`, contributor `docs/*` pages) in
those documents fails the release instead of shipping a broken instruction.
The contributor links in this page are reference only and are not treated as
archive targets; `docs/deployment.md` itself is still required in the archive.
The archive's `ops/dcs-prod.service` is checked against the paths it names.

`node scripts/release.mjs --skip-build` (from the repository) reuses an existing
`.next` and combines with `--kits` when the kits are needed too. The zip step
needs `zip` or Python 3; the kits additionally need `python3`/`zip` and `tar`.
Signing, key generation and rotation are in
[keys/README.md](../keys/README.md); the archive ships the public key and
`allowed_signers`.

## Deploy scripts

Two operator scripts live in `scripts/` and are versioned with the code (from
the repository; they are not packed into the release archive). Run them as
`bash scripts/<name>.sh` (scripts carry no executable bit). They replace the
manual command chains and print what they did and what failed. An archive
installation is managed through its `RUNNING.md` and `ops/` set instead.

`scripts/dcs-prod.sh` automates the production update that used to be
`git pull && npm ci && npm run build && sudo systemctl restart dcs-prod`:

- refuses a dirty checkout (`--allow-dirty` overrides) and only fast-forwards
  (`git merge --ff-only`), so production history is never rewritten;
- if `npm ci` or `npm run build` fails, the service is **not** restarted and the
  previous version keeps serving;
- after `systemctl restart` it waits for `200` from `/api/health` and prints the
  resulting branch, commit, unit state and health;
- flags `--dir`, `--branch`, `--service`, `--health-url`, `--skip-pull`,
  `--skip-build`, `--no-restart`, `--no-health`, `--allow-dirty`; commands
  `deploy`, `status`, `logs [N]`, `restart`;
- it may be started from the production checkout itself: when the script file
  sits inside the updated tree, it copies itself to a temporary file first, so
  the merge cannot rewrite the script while it runs.

`scripts/dcs-dev.sh` keeps the test bench in a `screen` session: it
clones/updates a separate checkout (`/opt/dcs-dev`, port `3001` by default), runs
`npm run dev`, and can stop, restart, show logs, reset data and run smoke tests
against the bench. It can be started from any checkout, including the bench
directory itself: in that case it copies itself to a temporary file before
updating, so `git reset` does not rewrite the script while it runs.

`deploy` and `restart` delete the bench's `.next` before starting the server: the
Turbopack cache belongs to one dev-server process, and a tab opened before the
restart dies with `module factory is not available` when it patches the previous
module graph. Only `.next` is removed — `data/` and `node_modules/` stay. The
first page after such a restart compiles from scratch, so it is slower than a
plain `start`.

`scripts/dcs-health-probe.sh` is the external `/api/health` probe; its systemd
service and timer templates live in `scripts/deploy/` next to
`dcs-prod.service` (from the repository). They are not part of `dcs-prod.sh`:
the timer keeps probing on its own schedule. See
[Monitoring and alerts](#monitoring-and-alerts).

Neither script runs on Windows. For a local test bench there,
`scripts/dcs-dev.bat` starts the same dev server without `screen` or WSL — see
[development.md](development.md#windows-dev-server). Production has no Windows
variant of these scripts: the checkout deploy path stays Linux with systemd. An
archive installation on Windows or macOS is started with `node start.js` (or
the bundled-kit launcher, which needs no installed Node.js); see
[lan.md](lan.md#bundled-l1-kit).

## Backups

`scripts/dcs-backup.sh` (from the repository) archives the whole data directory
with rotation and a SHA-256 sidecar; `scripts/dcs-restore-test.sh` (from the
repository) checks that an archive starts a server and answers `/api/health`.
The archive's portable counterpart is `ops/dcs-backup.mjs` (run
`node ops/dcs-backup.mjs`), with its `--out`, `--keep` and `--dry-run` flags
and the restore procedure in `RUNNING.md`;
[lan.md](lan.md#backups-and-restore) covers the LAN case.

For a regular code upgrade in a checkout (one that does not change the data
baseline) the deploy can take the backup itself:

```bash
bash scripts/dcs-prod.sh deploy --backup
```

The deploy stops if the backup fails. `dcs-backup.sh` and
`ops/dcs-backup.mjs` archive the whole data directory, so `shares.json` and its
one `.bak` copy, `parties/`, `.trash/`, `.quarantine/` and the secret files are
included; copy the archive off the host and treat it as personal data, not as
an ordinary file copy. A daily cron entry and the restore procedure are in
[data-storage.md](data-storage.md#backup-and-restore). A baseline change is
converted by the launch wrapper, not by the application runtime:
`scripts/start.mjs` (the systemd `ExecStart`) runs `data:upgrade --auto` before
`next start`, so `scripts/dcs-prod.sh deploy` converts old data after the
service stops and before the new server takes `.instance.lock`. The conversion
takes its own full tar backup outside the data directory; `--backup` remains
an extra operator backup. If automatic conversion is disabled
(`DCS_AUTO_UPGRADE=0`) or fails, the server refuses to start and prints the
manual command. Keep a writable backup directory for the service user
(`DCS_BACKUP_DIR` or `--backup-dir`).

For the 0.48 → 0.49 upgrade, take an operator backup with the server stopped,
in addition to the backup that `data:upgrade --apply`/`--auto` creates itself — in the
archive `node ops/dcs-backup.mjs` (see `RUNNING.md`), in a checkout:

```bash
bash scripts/dcs-backup.sh --data-dir /opt/dcs-prod/data \
  --out-dir /var/backups/dcs --keep 14
```

Before the first public start, walk through [go-live.md](go-live.md). LAN
instances do not use that checklist; see [lan.md](lan.md).

## Updating an archive installation (no git)

The release archive is self-contained: Node.js and `node start.js`, no
`npm install`, no `.git`, and no repository `scripts/`. Its operator set lives
under `ops/`, and `RUNNING.md` is the single entry point. To update a server
that runs from an archive:

1. Back up the data directory with the archive's `node ops/dcs-backup.mjs` (or
   the operator's own tooling), and keep the archive's `SHA256SUMS` and, when
   shipped, `SHA256SUMS.sig`.
2. Download the new `.tar.gz`/`.zip`, verify `sha256sum -c SHA256SUMS` and (when
   `SHA256SUMS.sig` is present) `ssh-keygen -Y verify`, and unpack it beside
   the current version, for example `/opt/dcs/releases/dcs-X.Y.Z/`.
3. Stop the service.
4. If the release changes the data baseline (for example 0.51 → 0.52, or 0.48
   directly to 0.52), no separate conversion command is needed: the new
   archive's `start.js` (and the launcher) runs
   `ops/data-upgrade.mjs --auto` before loading the server, taking its own full
   tar backup outside the data directory first. For a review before the switch
   you may still run the offline script read-only:
   ```bash
   node ops/data-upgrade.mjs --data-dir /var/lib/dcs --dry-run
   ```
   From a checkout the equivalent is
   `npm run data:upgrade -- --data-dir /var/lib/dcs --dry-run`; the explicit
   `--apply` form remains for manual recovery. The automatic mode needs `tar`,
   the invite key if the data has invite/display records (`--invite-key`,
   `DCS_INVITE_KEY` or the read-only `.session-secret`), and a backup directory
   writable by the service user (`DCS_BACKUP_DIR` or `--backup-dir`); it exits
   `0` on success/no-op and `1` on refusal, and `DCS_AUTO_UPGRADE=0` disables
   it. See [Upgrades](#upgrades).
5. Switch `/opt/dcs/current` (or the systemd `WorkingDirectory`) to the new
   directory. Keep `DCS_DATA_DIR` and `dcs.config.json` outside the archive;
   they do not change.
6. Start `node start.js` from the new directory (or start the service through
   the launcher). Check `/api/version` (new version/commit/buildId) and
   `/api/health`; automatic conversion runs before the server, and the startup
   preflight still refuses to start and prints the old files and the upgrade
   command if automatic mode is disabled, failed or skipped. In the archive
   use `node ops/data-upgrade.mjs` for manual work (`npm run data:upgrade` is
   the checkout form).
7. Keep the previous directory for rollback. After the baseline upgrade an
   older binary cannot read the new data; roll back with the previous binary
   **and** the data backup, not by downgrading the binary alone.

`RUNNING.md` in every archive repeats these steps for the archive layout; the
archive operator should use the archive's `ops/` tools (or their own backup
tooling) rather than repository scripts.

## Environment variables

The app validates the form of runtime `DCS_*` values in `src/lib/env.ts` on
startup (`src/instrumentation-node.ts`, called from the Next.js entry
`src/instrumentation.ts`): a typo such as `DCS_HISTORY_MAX_BYTES=2MB`, a
malformed `DCS_PUBLIC_URL` or both cookie flags at once aborts the boot instead
of silently falling back to a default. Start from
[`.env.example`](../.env.example) and keep the file out of the repository.

The tables below split variables by who reads them: the **runtime schema**
(`runtimeEnvSchema` in `src/lib/env.ts`, 22 `DCS_*` keys) and the **launch
wrapper / process variables** read by `predev`, `start.mjs`, the archive
`start.js`, the launcher, `data:upgrade` or Node itself. The wrapper names are
not part of the schema, so they are accepted by the `env.unknown_dcs` allowlist
and do not warn; `tests/unit/deploy-env-docs.test.ts` keeps the schema table
and `.env.example` in sync with `src/lib/env.ts`.

### Runtime schema

| Variable                 | Default                                           | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DCS_DATA_DIR`           | `./data`                                          | Directory with users, sheets and the login index. Must be writable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DCS_CONTENT_DIR`        | `./content/dh1` / `./content/dh2` (per generator) | External content catalog for the Dark Heresy data generators (`src/games/dh1/scripts/generate.mjs`, `src/games/dh2/scripts/generate.mjs`) and their freshness tests. The server process does not read it; the key is in the schema so its form is validated at boot when it is present. A normal deployment does not set it; the generators are run by hand, as described in [`docs/development.md`](development.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `DCS_GIT_COMMIT`         | local `.git` (HEAD)                               | Commit SHA shown by `/api/version` and the UI version line, and the source of `deploymentId` for production builds (see below). `GIT_COMMIT` / `VERCEL_GIT_COMMIT_SHA` are accepted too. Without env the local checkout is read, so a plain `next start` from a clone already reports its commit; in an image without `.git` set this explicitly at build time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `DCS_GIT_BRANCH`         | `.git` HEAD branch                                | Branch shown in the version tooltip (`GIT_BRANCH` / `VERCEL_GIT_COMMIT_REF` are accepted). Only the tooltip displays it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `DCS_BUILD_DATE`         | unset                                             | Build date shown in the version tooltip (`null` when unset).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `DCS_SESSION_SECRET`     | `<data-dir>/.session-secret`                      | HMAC key for session cookies. Set explicitly if several instances/processes share one data dir or if the data dir is ephemeral.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `DCS_HISTORY_MAX_BYTES`  | `2097152` (2 MiB)                                 | Per-sheet history limit, clamped to 64 KiB … 64 MiB. Older revisions are dropped with a truncation marker.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `DCS_MEMORY_WARN_BYTES`  | `671088640` (640 MiB)                             | Process RSS threshold for the memory watchdog. When RSS is above it, the app logs the JSON event `memory.warning` (its `message` keeps the earlier `[dcs] memory: rss=…` text for existing alerts) every 5 minutes, at most once per 15 minutes. It never restarts or blocks anything; the real limit is the supervisor's (see [Memory and the process ceiling](#memory-and-the-process-ceiling)). Keep it below the unit's `MemoryHigh`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `DCS_MIN_FREE_BYTES`     | `67108864` (64 MiB)                               | Free-space threshold for the data-directory filesystem, checked by `/api/health` with `statfs` (`bavail` × `bsize`). Below it `checks.disk` is `low` and health answers `503`/`degraded`; a `statfs` failure is reported as `checks.disk: "error"` without failing readiness. See [Health checks](#health-checks) and [Monitoring and alerts](#monitoring-and-alerts).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `DCS_LIVE_MAX_TOTAL`     | `1000`                                            | Maximum active SSE streams per process, shared by TV screens and table tabs. Invalid values fail startup; the effective value and the live counters are reported by `/api/health` under `live`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `DCS_LIVE_MAX_PER_IP`    | `64`                                              | Maximum active SSE streams per client IP (the same trusted-proxy address used by rate limits). TV screens and table tabs count together.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `DCS_LIVE_MAX_PER_USER`  | `8`                                               | Maximum active table SSE streams per account. TV streams have no user tag and are not counted here.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DCS_LIVE_MAX_PER_PARTY` | `24`                                              | Maximum active table SSE streams per table.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `DCS_LIVE_MAX_PER_TOKEN` | `4`                                               | Maximum active SSE streams per public TV display token.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `DCS_SERVER_DERIVE`      | `1` (enabled)                                     | Server-side recomputation of derived sheet fields (Dark Heresy rank, class and movement, carrying capacity, skill training; D&D 5e level, hit dice and bonuses) on save and export. Accepts `1`/`0`, `true`/`false`, `on`/`off`, `yes`/`no`; `0`/`false`/`off`/`no` disables the recalculation as an emergency brake and any other value fails startup. See [Derived values](data-storage.md#derived-values) and [ADR 0003](adr/0003-derived-values-authority.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `DCS_TOTP_KEY`           | `<data-dir>/.totp-key`                            | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts TOTP secrets and keys the backup-code hashes. When unset, a key is generated once into `<data-dir>/.totp-key` (0600), so TOTP works out of the box; that file is part of the data-directory backup. Set the variable to keep the key separate from the data. Losing/changing it makes existing TOTP secrets unreadable and invalidates the keyed backup-code hashes — affected users need a recovery phrase or an administrator password reset (both disable TOTP); a leaked key exposes the TOTP secrets.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `DCS_INVITE_KEY`         | none (derived from the session secret)            | 32 random bytes, base64 (`openssl rand -base64 32`). HMAC key for party invite codes and the base for the TV display-link key (`display:key` domain); `data:upgrade` accepts the same key as `--invite-key` to re-derive stored invite/display records. When unset, both are derived from `DCS_SESSION_SECRET`/`.session-secret` with domain separation, so no extra file is needed; set it explicitly to rotate invites and display links independently of sessions. Changing it invalidates outstanding invite codes and makes existing display links non-reproducible (`stale`: they still resolve by hash until reissued or revoked; members already in a party keep access). **Risk of the fallback:** a copy of the data directory (backup, sync, stolen disk) contains `.session-secret`, so the derived invite key travels with it and an attacker can brute-force 8-character invite codes offline; on a multi-user instance set `DCS_INVITE_KEY` explicitly and keep it outside the data directory. |
| `DCS_COOKIE_SECURE`      | unset                                             | `1` forces the `Secure` flag on the session cookie. It is already on by default in production; this variable is a compatible way to enable it in development. Cannot be combined with `DCS_LAN=1`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `DCS_COOKIE_INSECURE`    | unset                                             | `1` explicitly disables the `Secure` flag (local plain-HTTP development only). LAN mode uses `DCS_LAN=1` instead of this debug flag.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `DCS_LAN`                | unset                                             | `1` enables LAN mode: plain HTTP in a trusted local network, cookies without `Secure`/`__Host-`, and a startup `lan_mode` warning. See [LAN mode](#lan-mode) and [lan.md](lan.md). Never expose it to the internet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DCS_EDGE`               | `proxy` (`local` when `DCS_LAN=1` unless set)     | `proxy` trusts `X-Forwarded-For`/`X-Real-IP` from the reverse proxy; `local` trusts only the socket address injected by `lan-edge-shim.cjs` (`scripts/lan-edge-shim.cjs` in the repository) and ignores `X-Forwarded-For`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `DCS_ADMIN_USERNAME`     | `admin`                                           | Preferred login for the bootstrap administrator; `admin-2`, … if taken.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `DCS_QUIET_ADMIN_CREDS`  | unset (off)                                       | `1`/`true`/`on`/`yes` suppresses the human first-administrator banner when `<data-dir>/.initial-admin.txt` was written; the launcher sets it automatically and prints the credentials file itself. If the file could not be written, the banner still prints so the first login stays possible. Accepts the same boolean forms as `DCS_SERVER_DERIVE`; garbage fails startup. See [Logs, request IDs and shutdown](#logs-request-ids-and-shutdown).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DCS_CONFIG_PATH`        | `./dcs.config.json`                               | Path to the instance config file (see below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `DCS_CONFIG`             | unset                                             | JSON merged over the config file, e.g. `{"legal":{"privacy":{"enabled":false}}}`. Useful for containers where mounting a file is awkward; not for secrets, the value is visible in the environment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DCS_PUBLIC_URL`         | unset                                             | Fallback canonical https URL for links in mail when `instance.publicUrl` is empty; also the public origin for invite/display/share links in public HTTPS. Without either value the mail channel is unavailable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `DCS_CONNECT_URL`        | unset                                             | Comma/space-separated LAN address(es) overriding the addresses computed from `os.networkInterfaces()` for `/connect` and the LAN/private link origin. Ignored for `/connect` gating; in public HTTPS links use `instance.publicUrl`/`DCS_PUBLIC_URL` or the request host.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### Launch wrapper and process variables

These are not fields of `runtimeEnvSchema`; the launch wrappers, scripts and
Node read them. The two `DCS_*` names are in the `KNOWN_NON_RUNTIME_ENV`
allowlist in `src/lib/env.ts`, so an operator `EnvironmentFile` that carries
them does not produce an `env.unknown_dcs` warning. Other tooling-only names
(`DCS_MAKENSIS`, `DCS_SIGN_CMD`, `DCS_ALERT_WEBHOOK`, `DCS_PROD_*`,
`DCS_RELEASE_*`, …) are accepted
the same way and documented where they are used (for example
[Monitoring and alerts](#monitoring-and-alerts)).

| Variable             | Default                  | Purpose                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DCS_AUTO_UPGRADE`   | enabled                  | `0` disables the launch-time `data:upgrade --auto` call (`predev`, `start.mjs`, archive `start.js`, launcher); the preflight then refuses old data and prints the manual commands. The launch wrapper reads it before Next loads `.env.local`: set it in the unit/`EnvironmentFile` or export it for a manual start. The offline `--dry-run`/`--apply` flags are unaffected. |
| `DCS_BACKUP_DIR`     | parent of `DCS_DATA_DIR` | Directory for the full tar backup that `data:upgrade --apply`/`--auto` writes before converting. Must be outside the data directory and writable by the process (for a systemd service, by its `User=`); the launcher's own backup menu uses the same variable.                                                                                                              |
| `UV_THREADPOOL_SIZE` | `4` (Node default)       | libuv pool for async fs and scrypt. `8`–`16` measured better under load (`8` gave 71 rps on login-storm vs 66.8 at the default); set it in the service unit.                                                                                                                                                                                                                 |
| `PORT`               | `3000`                   | HTTP port.                                                                                                                                                                                                                                                                                                                                                                   |

See [data-storage.md](data-storage.md) for the directory layout.

### LAN mode

`DCS_LAN=1` is the explicit opt-in for a laptop on a trusted home LAN: players
open `http://<ip>:3000` from their phones. It is **not** a public deployment
mode and does not replace HTTPS. The operator guide — start, firewall and DHCP,
backups, upgrades and residual risks — is [lan.md](lan.md), shipped in the
archive as `docs/lan.md`; the short version:

- no TLS: passwords, recovery phrases, cookies and invite codes travel in
  plain text inside the LAN; use WPA2/3 and never forward the port or use guest
  networks;
- the session, 2fa and sudo cookies lose `Secure` and the `__Host-` prefix
  (`dcs_session`, `dcs_2fa`, `dcs_sudo`; `dcs_language` loses `Secure`);
  `DCS_LAN=1` with `DCS_COOKIE_SECURE=1` stops the boot, and
  `DCS_COOKIE_INSECURE=1` is only a development flag;
- `DCS_EDGE` defaults to `local`: a preload shim sets `x-real-ip` from the
  socket and removes `X-Forwarded-For`, so clients cannot choose their
  rate-limit bucket. An explicit `DCS_EDGE=proxy` keeps the reverse-proxy logic
  for a LAN behind a local TLS proxy; the cookies still drop `Secure`, so leave
  `DCS_LAN` unset for the public HTTPS deployment;
- `HOSTNAME` is honoured by the standalone `server.js` behind `start.js` and by
  `npm start` in a checkout (`scripts/start.mjs`, from the repository, adds
  `-H` when `HOSTNAME` is an IP or `localhost`, and `DCS_LAN=1` falls back to
  `-H 0.0.0.0`); an explicit `-H` wins. Set `HOSTNAME=0.0.0.0` for LAN and keep
  loopback (`-H 127.0.0.1`) for the public setup;
- `dcs.config.private.example.json` is the private-instance preset
  (`legal.privacy.enabled=false`, `legal.terms.enabled=false`, empty
  `instance.publicUrl`, mail off); point `DCS_CONFIG_PATH` at it. Hiding the
  policy does not remove the operator's personal-data obligations, and an
  empty `publicUrl` leaves the mail channel unavailable — see [lan.md](lan.md).

The startup log contains one `severity=warn`, `event=lan_mode` line (`edge`,
`tls: none`, `trust: trusted-network-only`). Public deployments keep HTTPS,
loopback bind and overwritten `X-Forwarded-For` as required by
[go-live.md](go-live.md); go-live is not a LAN checklist.

## Retention the policy promises

`/privacy` names concrete periods. Keep the server in line with them:

- **Trash** — 14 days, then destroyed. The app sweeps expired entries on start
  and once a day from `src/instrumentation-node.ts` (the Node-only part of
  `src/instrumentation.ts`); no external cron is required.
  If you restart rarely, that daily timer is what keeps the promise.
- **Destruction acts and journal** — three years from the moment of destruction
  (Roskomnadzor order No. 179). After a real removal from the trash — expiry,
  a user's «delete forever» or `node scripts/trash.mjs purge` — the app writes
  `<data-dir>/destruction/acts/<id>.json` and appends one line to
  `<data-dir>/destruction/journal.jsonl`; the same daily sweep deletes records
  older than three years. `node scripts/trash.mjs acts` lists the acts and
  `node scripts/trash.mjs journal` exports the journal as JSONL. Backups copy
  the whole data directory, so the 30-day backup cap applies to this directory
  as well.
- **Web server access logs** — up to 14 days. Set `logrotate` for nginx
  (`daily` + `rotate 14` + `compress`), Caddy's own `roll_keep_for` at or below
  14 days, and the same cap for the journald retention you rely on
  (`SystemMaxUse`/`MaxRetentionSec`) and any manually written `server.log`; see
  [Log rotation](#log-rotation). Anything longer makes the policy wrong, not the
  logs.
- **Backups of the data directory** — up to 30 days, overwritten after that.
  Whichever tool you use (restic, borg, rsync snapshots), set the retention to
  30 days: deletion of an account must reach the copies within that window. A
  private LAN instance with `legal.privacy.enabled=false` does not serve that
  page; keep the same 30-day cap as a sensible default and still treat backups
  as personal data ([lan.md](lan.md#backups-and-restore)).
- **Rate-limit snapshot** — 60 minutes, enforced by the app itself.

## Instance config

`dcs.config.json` in the repository root holds what differs between instances:
the public name, the legal texts switches and the operator's details, the
hosting provider and the dev hosts that Next allows. It is **not tracked by
git**: the repository ships
[`dcs.config.example.json`](../dcs.config.example.json), and the working file
is copied from it on the host. A missing file means defaults, so a
self-hosted instance works without one.

```bash
cp dcs.config.example.json dcs.config.json
chmod 600 dcs.config.json
# fill in the operator details and, later, the mail block
```

The file carries private values and, once mail is enabled, the SMTP password.
Keep it `0600`, out of container images and CI artifacts, and mount it at
runtime when containerising. Back it up like a secret, separately from the
public repository. `DCS_CONFIG_PATH` may point elsewhere, but `DCS_CONFIG`
(JSON in an environment variable) is for non-secret overrides only: the value
is visible to the process environment.

```json
{
  "instance": {
    "publicName": "Digital Character Sheets",
    "publicUrl": "https://dcs.example.org"
  },
  "legal": {
    "privacy": { "enabled": true },
    "terms": { "enabled": false },
    "operator": {
      "name": "",
      "postalAddress": "",
      "contactEmail": "you@example.org",
      "registryNumber": ""
    },
    "ageMinimum": 16
  },
  "showcase": { "presentation": false, "demo": false },
  "hosting": { "provider": "", "country": "RU" },
  "dev": { "allowedOrigins": ["localhost", "127.0.0.1", "dcs.example.org"] },
  "mail": {
    "enabled": false,
    "transport": "smtp",
    "from": "Digital Character Sheets <no-reply@mail.example.org>",
    "bounceTo": "bounces@mail.example.org",
    "ratePerMinute": 30,
    "smtp": {
      "host": "mail.example.org",
      "port": 587,
      "secure": false,
      "user": "dcs@mail.example.org",
      "password": "",
      "caFile": ""
    }
  }
}
```

`showcase` controls two independent public surfaces. `presentation` serves the product presentation at `/` for a guest and at `/showcase` for any visitor; `demo` keeps `/demo` and guest creation (`/new`, `/new/manual`) available. Both are false by default, so an existing installation without the block only serves the sign-in page to a guest. A public demo host must set both to true before release, otherwise the README `/demo` link will redirect to `/`. The values are read once per process; changing them needs a restart, and there is no runtime toggle or separate env variable (`DCS_CONFIG` is the same config file overlay). `/share`, `/display`, `/connect` and the API are not affected by these flags. The presentation is a product overview with its own media; `/demo` is the interactive sheet demo.

`mail` is the instance-level mail channel. It is off by default, and a config
without the block also means «off»; the values are read once per process, so
switching it needs a restart. `instance.publicUrl` is the canonical https base
for links in letters. The SMTP password lives only in this file — never in
`DCS_CONFIG`, the data directory or the repository. Keep `password` empty in
the example and in any copy that might be committed.

Precedence: built-in defaults → the file → `DCS_CONFIG`. Values are validated
on load; a broken file fails the start instead of silently replacing the
operator's details with defaults. `allowedOrigins` is read by `next.config.ts`,
so changing it needs a rebuild.

`legal.privacy.enabled: false` hides `/privacy`, the consent checkbox and the
consent gate; `legal.terms.enabled: false` hides `/terms` as well. That is
meant for a private instance with no outside users: any instance that collects
accounts still processes personal data, so hiding the policy does not remove
the obligation. The private LAN preset
[`dcs.config.private.example.json`](../dcs.config.private.example.json) sets
both switches off, leaves `instance.publicUrl` empty and keeps mail off; point
`DCS_CONFIG_PATH` at it. The combination `privacy=false` with `terms=true` is
rejected when the config is loaded. See [lan.md](lan.md) for the LAN operator
guide and the consent-log section of `data-storage.md` in the repository.

**Tables and the public screen add data categories.** From 0.42 an instance
stores table memberships, grants, the GM's notes, handouts, the session journal,
vector scenes and the public screen link, and its request logs are part of the
operator's processing. If the instance replaces the built-in policy with its own
text, that text must name these categories, the recipients (table members by
grant, anyone holding the screen link, the operator) and the retention periods,
and its version must change — a changed text without a new version breaks the
consent log. The current editions are `PRIVACY_VERSION` 2026-12-20 and
`TERMS_VERSION` 2026-12-12 (`src/lib/legal/*-version.json`).

Runtime switches that an administrator flips on a live site (registration,
sign-in for staff only, maintenance) live in `<data-dir>/site-settings.json`
and are edited on `/admin`, not here: the config file is read once per process.

## Mail (optional)

Mail is off by default and is switched on by the instance config
(`mail.enabled`); the value is read once per process, so changing it needs a
restart. When enabled, `instance.publicUrl` (or `DCS_PUBLIC_URL`) must be set:
it is the base for every link in a letter. `mail.from`, `mail.bounceTo` and the
SMTP host are validated on use; an incomplete configuration does not crash the
process — the app starts, logs the JSON event `mail.unavailable` (`reason`, and
the earlier `[dcs] mail: недоступна — <reason>` text in `message`), and mail
routes answer `503 mail_unavailable`.

SMTP goes to the owner's submission server on port 587 with STARTTLS, TLS 1.2
or newer and certificate verification; `smtp.caFile` points to a private CA
bundle when needed. Empty `smtp.user` **and** `smtp.password` mean no AUTH
(relay by IP); if only one of them is empty the configuration is incomplete and
the channel stays unavailable with `smtp_auth_incomplete`. `secure: false` only
selects STARTTLS — it does not turn authentication off; use `secure: true` with
port 465 for implicit TLS. The password lives only in the local
`dcs.config.json` (`0600`). `mail.transport=file` is a development aid: it renders `.eml` into
`<data-dir>/mail/preview/` and is rejected in production.

The worker starts from `src/instrumentation-node.ts` (the Node-only part of
`src/instrumentation.ts`) only when the channel is available: one tick every
5 seconds, at most 10 letters per tick. It does not
need cron or an external queue. Retention: `sent` 30 days, `failed` 7 days,
`keys` 30 days, `events` 30 days, preview files 1 day; cleanup runs on startup
and once a day. Queued and failed letters contain the recipient address and the
rendered body — treat the data-directory backup as personal data. With
`mail.enabled=false` the worker does not run and the queue freezes; files are
kept, not deleted. `mail.bounceTo` is used as the envelope sender/Return-Path
for DSNs; if it is empty, `mail.from` is used. The mailbox must be monitored by
the operator — the app does not parse incoming bounces. The operator can pause the queue and see its counters, the
last error and the audience size at `/admin/mail`; the pause is stored in
`<data-dir>/site-settings.json` and acts immediately.

**Mail off means email codes off.** The optional second sign-in factor by mail
(`emailOtpEnabled` in the profile) needs the channel: with `mail.enabled=false`
the method is neither offered nor accepted and letters are not queued, while
TOTP and backup codes keep working. The profile flag is kept, so turning the
channel back on restores the method without re-enrolling. An account that has
email codes as its **only** second factor cannot sign in while the channel is
down — that is deliberate (fail closed) and the recovery phrase remains the way
back; see [security.md](security.md).

## Health checks

`GET /api/health` is meant for Docker `HEALTHCHECK`, reverse proxies and
monitoring:

- `200` with `status: "ok"` — the process is up, the data directory is writable
  and free space on its filesystem is at or above `DCS_MIN_FREE_BYTES` (default
  64 MiB);
- `200` with `status: "ok"` and `checks.disk: "error"` — the data directory is
  writable, but `statfs` is unavailable on this platform/filesystem, so free
  space could not be measured (`disk.freeBytes`/`totalBytes` are `null`). This
  does not fail readiness; monitor the disk externally on such a platform;
- `503` with `status: "degraded"` — the data directory is missing/read-only
  (`checks.dataDir: "error"`) or free space is below the threshold
  (`checks.disk: "low"`); both can be true at once;
- no authentication, no filesystem paths, no error texts,
  `Cache-Control: no-store`.

The body carries `status`, `version`, `uptime` (seconds since process start),
`timestamp`, `checks.dataDir`, `checks.disk` (`ok`/`low`/`error`),
`disk.freeBytes`, `disk.totalBytes`, `disk.minFreeBytes`, process-local
cache sizes (`cache.read`/`cache.lists`/`cache.derived`, entries and bytes with caps), and live SSE diagnostics
(`live.connections`, `live.hubs` and the effective `live.limits`). The live
section carries only counters and configured limits — never paths, users,
tokens, hub keys or topic names. `freeBytes` is `bavail × bsize` — space
available to the service user, without the root reserve — and
`totalBytes` is `blocks × bsize`. `statfs` is called on every request, so the
check reflects the current filesystem state. Paths, filesystem names and error
texts never leave the process.

`GET /api/version` returns the application version and build metadata (see
`DCS_GIT_COMMIT` / `DCS_BUILD_DATE` above), including the `buildId` that the
browser uses to notice a new build — see
[New build and stale tabs](#new-build-and-stale-tabs). Both endpoints are
documented in [api.md](api.md) and in `/api/docs`.

The route is dynamic, so `DCS_GIT_COMMIT` is read at request time: exporting it
before `next start` is enough, no rebuild required. The value (shortened to
seven characters, `commitShort`) is what the profile menu shows as
`v0.3.0 · a077aef`; without the variable the menu prints the version alone.

The application version is `version` from the root `package.json`. Bump it and
rebuild:

```bash
npm version patch --no-git-tag-version # updates package.json + package-lock.json
npm run build
```

`commit`/`buildDate` are build metadata, not part of the package version.

Example:

```bash
curl -fsS http://127.0.0.1:3000/api/health
# 503 (low disk or data-directory problem) makes curl -f fail; inspect checks:
curl -sS -i http://127.0.0.1:3000/api/health
```

## Monitoring and alerts

`/api/health` is the readiness signal; the repository ships the probe, its
systemd timer and the alert hook, so disk and uptime monitoring is
configuration rather than a manual `curl`. Request errors (5xx), restarts and
memory warnings are alerted from the logs described in
[5xx, restart and memory alerts](#5xx-restart-and-memory-alerts).

### What the probe checks

`scripts/dcs-health-probe.sh` (from the repository) requests the health URL
(`DCS_HEALTH_URL`, default `http://127.0.0.1:3000/api/health`; a positional
argument or `--url` overrides it) and counts the check as successful only when:

- the request finishes within `DCS_HEALTH_TIMEOUT` (default 5 s);
- the HTTP status is exactly `200`;
- the JSON body has `status: "ok"` and `checks.dataDir: "ok"` (the second check
  keeps a foreign JSON server from satisfying the probe);
- `checks.disk` is `ok` or `error`. `low` fails: `/api/health` already answers
  `503`, and the probe also rejects a contradictory `200`/`ok` with `low`.
  `error` means free space could not be measured — the probe logs
  `WARN ... checks.disk=error` and still counts the check as healthy, because
  `/api/health` does not fail readiness on a `statfs` limitation. On such a
  platform monitor the disk with `df` or a filesystem exporter.

`checks.disk: "low"` and a missing/read-only data directory both answer `503`,
so a filling disk fails the probe before `ENOSPC` breaks sheet and log writes.
The probe logs `uptime` from the response with every result.

The failure counter lives in a state file and survives the oneshot runs:
`DCS_PROBE_STATE_FILE`, by default
`${XDG_STATE_HOME:-$HOME/.local/state}/dcs-health-probe/consecutive-failures`
(the systemd unit sets `/var/lib/dcs-health-probe/consecutive-failures`). The
default threshold is **three consecutive failures**
(`DCS_HEALTH_FAILURE_THRESHOLD`):

- failures 1–2: logged as `FAIL ...`, exit code `0` — a single blip is not an
  alert;
- failure 3: logged as `ALERT consecutive=3/3`, exit code `1`, and a JSON alert
  is POSTed to `DCS_ALERT_WEBHOOK` when it is set;
- after that the probe keeps exiting `1`; the webhook is called again on every
  threshold multiple (6, 9, …), so a lost delivery is retried without a
  per-minute flood;
- the next success resets the counter to `0` and logs
  `OK ... recoveredAfter=N`; recovery has no webhook call, only the log line.

The script needs only `bash`, `curl` and `node` (`jq` is not required; `node`
parses the JSON). Exit codes: `0` healthy or below the threshold, `1` threshold
reached, `2` configuration/environment error. Logs go to stdout/stderr, so
under systemd they land in journald; each line starts with
`dcs-health-probe:` and carries `key=value` fields (`status`, `dataDir`,
`disk`, `freeBytes`, `totalBytes`, `uptime`, `http`, `curlExit`,
`consecutive`).

```bash
# Manual run against a running server (prints the log line, exit code is 0/1/2):
bash scripts/dcs-health-probe.sh
# Another URL (the bench listens on 3001 by default):
bash scripts/dcs-health-probe.sh --url http://127.0.0.1:3001/api/health
# One-shot with a webhook and a temporary state file:
DCS_ALERT_WEBHOOK=https://alerts.example/hook \
  DCS_PROBE_STATE_FILE=/tmp/dcs-probe-failures \
  bash scripts/dcs-health-probe.sh
```

### Webhook payload and secrets

`DCS_ALERT_WEBHOOK` is optional: without it the probe only logs `ALERT ...` and
exits `1` (alert on the failed `dcs-health-probe.service` in journald, or point
the webhook at your chat/alerting bridge). With it, the probe sends a `POST`
with `Content-Type: application/json` and a body like:

```json
{
  "source": "dcs-health-probe",
  "event": "health_alert",
  "service": "Digital Character Sheets",
  "url": "http://127.0.0.1:3000/api/health",
  "httpStatus": 503,
  "health": {
    "status": "degraded",
    "dataDir": "ok",
    "disk": "low",
    "freeBytes": 1048576,
    "totalBytes": 1073741824,
    "uptime": 3600
  },
  "consecutiveFailures": 3,
  "threshold": 3,
  "checkedAt": "2026-12-20T12:00:00.000Z"
}
```

`freeBytes`/`totalBytes` are `null` when `checks.disk` is `error` (`-` in the
log). The webhook URL often contains a bearer token: keep it in
`/etc/dcs/health-probe.env` with mode `0600`, outside the repository, and never
in the unit file. The script never writes the webhook URL or its query to the
log or the payload; the `url` in the payload is the health URL with userinfo
and query stripped. The probe does not send the response body or any paths.

### systemd timer

`scripts/deploy/dcs-health-probe.service` (oneshot) and
`scripts/deploy/dcs-health-probe.timer` (from the repository) run the probe on
the server once a minute, with the failure counter in
`/var/lib/dcs-health-probe`:

```bash
sudo install -m 0644 scripts/deploy/dcs-health-probe.service /etc/systemd/system/
sudo install -m 0644 scripts/deploy/dcs-health-probe.timer /etc/systemd/system/
sudo install -d /etc/dcs
sudoedit /etc/dcs/health-probe.env # optional: DCS_HEALTH_URL, DCS_ALERT_WEBHOOK
sudo systemctl daemon-reload
sudo systemctl enable --now dcs-health-probe.timer
systemctl list-timers 'dcs-health-probe*'
journalctl -u dcs-health-probe -n 20
```

`OnBootSec=1min` starts the first probe a minute after boot;
`OnUnitActiveSec=1min` schedules the next one a minute after the previous
activation. Adjust `User`/`Group` and the `ExecStart` path to the instance: the
template assumes the checkout at `/opt/dcs/current`. The release archive does
not ship `scripts/`; for an archive installation, copy
`scripts/dcs-health-probe.sh` from the repository to a stable path such as
`/opt/dcs/bin/` and point `ExecStart` there, or run the probe from a separate
monitoring host against the public URL. `TimeoutStartSec=30s` covers the health
request plus the webhook; raise it if `DCS_HEALTH_TIMEOUT` is above 10 s. A
unit exit `1` is the alert state (`systemctl --failed`,
`journalctl -u dcs-health-probe`), not a reason to stop the timer: it keeps
running and logs recovery.

`docker` and orchestrator `HEALTHCHECK`s can point at `/api/health` directly: a
`503` when the data directory is unavailable or free space is low is the
intended non-zero exit.

### 5xx, restart and memory alerts

The health probe covers the data directory, free space and process uptime; it
does not see individual failed requests. For those use the existing logs:

- **5xx and other request statuses.** The app emits one JSON `http.request`
  line per completed request with the **actual** final status
  (`src/lib/http-request-log.ts`); `/api/health`, `/_next/*` and
  `/favicon.ico` are excluded, so probes never flood the signal. Alert on
  `http.request` lines with `status >= 500` in journald (or your log collector)
  and/or on nginx access-log `5xx` entries, which also catch requests rejected
  before the app (TLS, `limit_req`, aborted connections). The two sources are
  complementary: the app line carries the real route status and `requestId`,
  nginx sees the edge. Example filter for a journald reader:

  ```bash
  journalctl -u dcs-prod -o cat --since '5 minutes ago' \
    | grep -E '"event":"http\.request".*"status":5[0-9][0-9]'
  ```

- **Uptime and restarts.** `/api/health` returns the process `uptime`; the
  probe logs it. A dropped uptime across probe runs,
  `systemctl show dcs-prod -p NRestarts --value`, or a fresh
  `Starting Digital Character Sheets` journal entry means the service
  restarted (deploy, crash, OOM). `Restart=always` in the unit brings it back;
  alert on repeated restarts and check the journal for `memory.warning` lines
  (their `message` keeps the earlier `[dcs] memory:` text).
- **Memory.** Repeated `memory.warning` events (`message` starts with
  `[dcs] memory:`) are the early signal; the thresholds and tuning guidance are
  in [Memory and the process ceiling](#memory-and-the-process-ceiling). Alert on
  repeated warnings — the watchdog logs at most once per 15 minutes.
- **Retention.** Keep the journald and access-log retention at 14 days
  (see [Retention the policy promises](#retention-the-policy-promises) and
  [Log rotation](#log-rotation)).

## Logs, request IDs and shutdown

Application logs are one JSON object per line (`src/lib/log.ts`). Runtime code
logs through `logEvent` or its wrappers (`logInfo`, `logWarn`, `logError`,
`logFailure`, `logConsole`); every line carries `ts`, `severity` (`info`, `warn`
or `error`), `event` and the event's own fields. Errors are written as an
`error` object `{ "name", "message", "code"? }` without a stack, and event data
is serialized defensively: circular references become `[circular]`, non-JSON
values are stringified, and a failed serialization falls back to a minimal
valid JSON line instead of breaking the request. Fields cannot override `ts`,
`severity` or `event`. The only non-JSON output is the one-time bootstrap
administrator banner described below.

The proxy adds `x-request-id` to the responses it handles and preserves an
incoming `x-request-id` from the reverse proxy. The `http.request` line is
emitted when the HTTP response finishes (`src/lib/http-request-log.ts`), so its
`status` is the **actual** final status — API `401`, `403`, `413`, `429` and
`5xx` included — not the proxy's pass-through `200`. Health probes, `/_next/*`
assets and `/favicon.ico` are excluded so polling and chunk requests do not
flood journald. The reverse-proxy access log remains an independent second
source for requests that never reach the app (TLS, proxy `limit_req`, aborted
connections) and for edge-level status; see [Log rotation](#log-rotation).

```text
{"ts":"2026-12-05T01:02:03.004Z","severity":"info","event":"http.request","requestId":"...","method":"GET","path":"/character/abc","status":200}
{"ts":"2026-12-05T01:02:03.004Z","severity":"info","event":"startup.profiles.checked","total":3,"updated":1}
{"ts":"2026-12-05T01:02:03.004Z","severity":"warn","event":"memory.warning","rssMiB":655,"heapUsedMiB":210,"thresholdMiB":640,"message":"[dcs] memory: rss=655MiB heapUsed=210MiB threshold=640MiB"}
```

Passwords, cookies, tokens and email fields are replaced with `[redacted]`
(including nested objects and arrays). Do not add request bodies to logs.

Startup maintenance reports structured events: `startup.profiles.checked`,
`startup.characters.checked`, `startup.parties.checked`,
`startup.mail_retention`, `startup.recovery_phrases.migrated`,
`startup.trash.cleaned`, `startup.admin.ready` / `startup.admin.created`,
warnings as `*.issue` with an `issue` field, and failures as `*.failed` with an
`error` object; `startup.preflight.blocked` carries the operator message with
the offending paths and `data:upgrade` commands. The daily maintenance sweep
uses the same shape under `maintenance.*`. Other events use dot-separated names
(with underscores inside a segment when needed), for example
`auth.login.rejected` (`reason`), `auth.recovery.verify_rejected`,
`character.write.failed`, `admin.users.delete.failed`, `mail.unavailable`
(`reason`), `lan_mode`, `http.request` and the `shutdown.*` events from the
launchers. `memory.warning` and `mail.unavailable` keep a `message` field with
the earlier `[dcs] memory: …` / `[dcs] mail: …` text so existing alerts and
greps keep working. Browser-side diagnostics are JSON as well, with the
`client.*` event prefix in the browser console.

The one exception is the **first-administrator banner**: when startup creates
the bootstrap admin, `src/lib/startup.ts` writes a human-readable box with the
login, one-time password, `/admin` and the credentials file path directly to
stdout via `writeHuman()`. It is the only non-JSON output; if stdout is
captured (journald, `server.log`), the box appears there as plain text, and the
password is intentionally never passed through `logEvent` (no JSON field and no
reliance on field redaction). The structured `startup.admin.created` event
carries only `username` and, when written, `credentialsFile`. With
`DCS_QUIET_ADMIN_CREDS=1` the banner is suppressed when `.initial-admin.txt`
was written (the launcher shows the file); if the file could not be written
(for example a read-only data directory), the banner still prints even in quiet
mode so the first login remains possible. Treat the banner as a secret when
choosing log retention and access.

`npm start` runs `scripts/start.mjs` (from the repository), which preloads
`graceful-shim.cjs` (and `lan-edge-shim.cjs` in `local` edge mode) into Next:
on `SIGTERM`/`SIGINT` it
stops accepting connections, waits for in-flight responses and exits; after 10
seconds it force-closes connections and exits non-zero. The release archive has
the same behaviour in `start.js`, which also requires `lan-edge-shim.cjs`, so
`systemctl stop dcs-prod` lets current writes finish instead of cutting the
process.

### Log rotation

The app writes JSON lines to stdout/stderr and never opens or rotates a log
file. Rotation belongs to whichever component captures the stream:

- **systemd (production):** logs go to journald. Bound the journal where the
  policy promises (14 days) with `SystemMaxUse=`/`MaxRetentionSec=` (for
  example in `/etc/systemd/journald.conf` or a drop-in) and check it with
  `journalctl --disk-usage`; `journalctl --vacuum-time=14d` trims an existing
  journal. If you ship logs to a collector, apply the same 14-day cap there.
- **Caddy access log:** configure rotation in the Caddyfile itself, in the site
  block; Caddy rotates JSON access logs by size and age:
  ```text
  log {
      output file /var/log/caddy/dcs-access.log {
          roll_size 50mb
          roll_keep 5
          roll_keep_for 72h
      }
      format json
  }
  ```
  With `50mb` × 5 the set holds ~250 MB, and `roll_keep_for 72h` keeps three
  days of records. Set `roll_keep_for` explicitly and keep it at or below the
  14 days promised by `/privacy`: the policy binds the proxy log too, not only
  the app log. Caddy's defaults (100 MiB, 10 files, 90 days) rotate without
  these options but keep rolled files for 90 days, which exceeds the policy; to
  rotate externally instead, set `roll_disabled` and use `logrotate`.
- **nginx access log:** the `logrotate` example required by the retention
  policy, e.g. `/etc/logrotate.d/dcs-nginx`:
  ```text
  /var/log/nginx/dcs-access.log {
      daily
      rotate 14
      compress
      delaycompress
      missingok
      notifempty
      sharedscripts
      postrotate
          [ -f /run/nginx.pid ] && kill -USR1 "$(cat /run/nginx.pid)"
      endscript
  }
  ```
  `daily` + `rotate 14` matches the 14-day promise; `USR1` makes nginx reopen
  its logs without a restart. Adjust the path and PID file to your setup.
- **Manual runs and the stand (`server.log`):** with stdout redirected to a
  file (for example `node start.js >> /var/log/dcs/server.log 2>&1` or a load
  stand redirecting stdout to `server.log`), nothing rotates that file and a
  long load/soak run can grow it by hundreds of megabytes. Run under
  systemd/journald instead, or rotate the file with `logrotate`:
  ```text
  /var/lib/dcs/logs/server.log {
      daily
      rotate 14
      maxsize 50M
      compress
      delaycompress
      missingok
      notifempty
      copytruncate
  }
  ```
  `copytruncate` keeps the running process's file descriptor valid; it can drop
  lines written between the copy and the truncate, which is acceptable for a
  stand log but not for an audit trail. The launcher writes
  `<data-dir>/logs/server.log`; for a one-off run, archive or remove the file
  at the end of the run. The app's own `http.request` lines carry the final
  status for API responses; the reverse-proxy access log remains the second
  source for edge-level rejections and requests that never reach the app.

Alert on `/api/health`: a probe should require `200` with `status: "ok"` for
three consecutive checks; `503`/`degraded` means the data directory is missing
or read-only, or free disk space is below `DCS_MIN_FREE_BYTES`. Keep the
access-log and journald retention at 14 days
(see [Retention](#retention-the-policy-promises)).

## New build and stale tabs

A tab left open across a deploy or a dev-server restart must not keep running
old client code: the HTML it loaded points at content-hashed chunks that the new
build has already replaced, so the tab gets 404s, a dead "sheet unavailable"
card, or `module factory is not available` in development. Two mechanisms cover
that.

**Server side: `deploymentId`.** Production builds set `deploymentId` in
`next.config.ts` from `DCS_GIT_COMMIT`, then `GIT_COMMIT`, then the checkout's
HEAD; `next start` re-reads the same config, so the baked and the runtime value
agree. Next appends `?dpl=` to static-asset URLs, injects `data-dpl-id` into the
HTML and hard-navigates when the browser still runs an older build. In an image
without `.git` set `DCS_GIT_COMMIT` at build time, or expect no `?dpl=` (the
watcher below still works).

**Client side: the watcher.** A component mounted in the root layout compares
the `buildId` it was rendered with against the running server — every 15 s on a
dev server, every 60 s in production, only while the tab is visible, and
immediately on focus, visibility change and `online`. `buildId` is
`.next/BUILD_ID` (so rebuilding the same commit is visible), with the
`deploymentId` commit and a per-process id as fallbacks for images without
`.next`. When the ids differ on `/` and the tab is visible with no unsaved input
and an empty save queue, the page reloads itself after 3 s; on `/new`,
`/settings`, `/admin` and a sheet page it only shows a banner, and the profile
menu always has a manual **Refresh** item (it flushes the save queue first and
refuses to reload while something is still unsaved). Chunk-load failures
(`ChunkLoadError`, `Failed to fetch dynamically imported module`, `module
factory is not available`, a request to `/_next/static/`) show the same banner
through `error.tsx`, `global-error.tsx`, `SheetErrorBoundary` and the `window`
listeners.

Check a running server from outside:

```bash
npm run check:build-id -- https://<host>
```

It requires a non-empty `buildId`, a commit-shaped `data-dpl-id` and at least
one `?dpl=` static URL; the two ids are no longer compared, because a build id
is per build and `data-dpl-id` is the commit. A server without a deployment id
says so instead of failing.

What this does not do: no blue-green deploys and no `?dpl=` routing on the proxy
(hosting level), no service worker or offline mode, and no fix for the
framework's own Turbopack bug — it gives the tab a way out and lowers the chance
of hitting it. A `restart` after the checkout moved **without** a rebuild gives
the runtime a different id than the one in the build, so after `git pull` run
`deploy`, not `restart`.

## Data directory

- Point `DCS_DATA_DIR` at a persistent, writable location, e.g.
  `/var/lib/dcs/data`.
- Back it up like a database: stop writes and copy the whole directory,
  including hidden files (`.session-secret`, `.initial-admin.txt`).
- `index/logins.json` is derived and can be deleted; it will be rebuilt.
- Do not commit it to git (`data/*` is ignored).

## First administrator

On the first start with a fresh data directory, the app creates a service
administrator if none exists:

- credentials are printed to the server console and written to
  `<data-dir>/.initial-admin.txt` (mode `0600`);
- log in with them, change the password on `/settings`, and delete the file.

See [admin.md](admin.md) for the bootstrap rules.

## HTTPS and reverse proxy

The app does not terminate TLS itself. Run it behind a reverse proxy (nginx,
Caddy, Traefik, …); LAN mode (`DCS_LAN=1`) is the only supported exception and
is limited to a trusted local network. In the default public setup:

- forward `Host`, `X-Forwarded-Host` and `X-Forwarded-Proto`;
- keep `NODE_ENV=production` so the session cookie is `Secure` and uses the
  `__Host-` prefix (`DCS_COOKIE_INSECURE=1` is for local development only);
- set `DCS_TOTP_KEY` if two-factor authentication is used and the key must
  live outside the data-directory backup (otherwise `.totp-key` is generated);
- proxy with **HTTP/1.1** and pass `Upgrade`/`Connection`;
- allow long-lived responses (long `proxy_read_timeout`);
- disable proxy buffering for the SSE streams (TV and table tabs; `proxy_buffering
off` or the proxy's equivalent) and keep `proxy_read_timeout` above the 20 s
  heartbeat; the reference configs do both.

Security headers (CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy`,
`Permissions-Policy`) are set by the application (`next.config.ts`). Do not add
conflicting copies in nginx: a second `Content-Security-Policy` header is
intersected by browsers and can silently break the UI. HSTS is the one browser
header the app does not set; the reference config adds it only on the canonical
name.

The reference configs are versioned in this repository:
[`deploy/nginx/dcs.conf`](../deploy/nginx/dcs.conf) for production HTTPS and
[`deploy/nginx/dcs-dev.conf`](../deploy/nginx/dcs-dev.conf) for the plain-HTTP
dev bench (both from the repository; they are not packed into the release
archive). Copy the one you need to `/etc/nginx/conf.d/`, adjust the domains,
certificate paths and upstream port, then run `sudo nginx -t` and reload nginx.
Change the files in the repository when the proxy setup changes, not a private
copy. The canonical production name is `dcsheets.space`; the dev bench is
`dev.dcsheets.space` (`dcs-dev.conf` proxies it on `127.0.0.1:3001`).

### nginx (Next 16)

Next serves pages as a stream (RSC/HTML + client chunks). With the default
upstream protocol (`HTTP/1.0`) and no upgrade handling, the browser can receive
the page shell and stay on the loading indicator **forever**, even though `/api/*`
answers `200` — the page never hydrates. The working `location /` below is an
excerpt from `deploy/nginx/dcs.conf`:

```nginx
map $http_upgrade $connection_upgrade {
  default upgrade;
  ''      close;
}

location / {
  proxy_pass            http://127.0.0.1:3000;

  proxy_http_version    1.1;
  proxy_set_header      Upgrade $http_upgrade;
  proxy_set_header      Connection $connection_upgrade;

  proxy_set_header      Host $host;
  proxy_set_header      X-Real-IP $remote_addr;
  # Overwrite, not append: the application trusts the last X-Forwarded-For
  # hop, so a client-supplied value must not survive. `$proxy_add_x_forwarded_for`
  # appends the client header and would let it choose its own rate-limit bucket.
  proxy_set_header      X-Forwarded-For $remote_addr;
  # Overwrite the client-supplied value too: the app falls back to
  # X-Forwarded-Host before Host when building its own origin links.
  proxy_set_header      X-Forwarded-Host $host;
  proxy_set_header      X-Forwarded-Proto $scheme;

  # TV SSE stream: do not buffer the upstream response. The app also sends
  # X-Accel-Buffering: no and a 20 s heartbeat; proxy_read_timeout is above it.
  proxy_buffering       off;

  proxy_connect_timeout 10s;
  proxy_send_timeout    3600s;
  proxy_read_timeout    3600s;
}
```

`map` must live in the `http {}` context (an included `conf.d/*.conf` file is
fine). If nginx already defines `$connection_upgrade`, drop the `map` block and
keep only the `proxy_set_header` lines. `dcs-dev.conf` uses its own
`$dcs_dev_connection_upgrade` variable, so both files can be loaded by one
nginx without a duplicate `map` error. The production file also redirects the
old names with `return 301` and `$request_uri`, sends HSTS only on the
canonical name, and enables HTTP/2 with `listen 443 ssl;` plus `http2 on;` (the
directive requires nginx 1.25.1+; on older LTS 1.18–1.24 use
`listen 443 ssl http2;` instead). A stale proxy config can look exactly like an
application crash — check it before suspecting data versions.
The `proxy_buffering off` line is for the SSE streams; see
[Server-sent events](#server-sent-events-sse).

The application has its own sliding-window limiter, but a second echelon at the
edge keeps the Node process out of a flood entirely. The production reference
config declares `dcs_auth` in `http {}` and applies it to auth mutations —
login, registration, recovery and existence checks; read-only
session/profile/logout requests keep only the app's limits. The dev bench
applies the same rule under its own `dcs_dev_auth` zone: nginx allows only one
declaration per zone name, and both reference files may be loaded by one nginx.
Tune the rate to your traffic:

```nginx
limit_req_zone $binary_remote_addr zone=dcs_auth:10m rate=20r/m;

location ~ ^/api/auth(?:/(?:register|recover(?:/.*)?|pre-consent|exists))?$ {
  limit_req             zone=dcs_auth burst=5 nodelay;
  limit_req_status      429;

  proxy_pass            http://127.0.0.1:3000;
  proxy_http_version    1.1;

  proxy_set_header      Host $host;
  proxy_set_header      X-Real-IP $remote_addr;
  proxy_set_header      X-Forwarded-For $remote_addr;
  proxy_set_header      X-Forwarded-Host $host;
  proxy_set_header      X-Forwarded-Proto $scheme;

  proxy_connect_timeout 10s;
  proxy_send_timeout    3600s;
  proxy_read_timeout    3600s;
}
```

**Slow clients and body size.** The application has no separate transport
timeout for reading request headers or a request body: it relies on the reverse
proxy for that boundary, while its own event loop keeps serving other requests.
Keep `client_header_timeout` and `client_body_timeout` at the proxy (nginx
defaults are 60 s; 10 s and 20 s are reasonable for HTML and JSON API traffic).
The reference config also sets `client_max_body_size 21m`: the largest request
the app accepts is a 20 MiB backup import, so 21m lets the app return its JSON
`413 payload_too_large` for an over-limit upload while nginx still cuts off
anything absurd; a request larger than 21m gets nginx's own 413. The
`proxy_read_timeout 3600s` above is for long-lived streaming responses and does
not shorten slow reads; the TV SSE heartbeat is 20 s, so a timeout below that
would cut an idle stream.

```nginx
client_header_timeout 10s;
client_body_timeout   20s;
client_max_body_size  21m;
```

With Caddy the equivalent server timeouts are:

```text
servers 127.0.0.1:4101 {
    timeouts {
        read_header 10s
        read_body 20s
        write 120s
        idle 2m
    }
}
```

### Server-sent events (SSE)

The public TV screen keeps a Server-Sent Events stream open at
`GET /api/display/<token>/events`. The stream is an invalidation channel, not a
data channel: after `retry: 3000` it sends `event: ready`, then `event: changed`
when the table, scene, character or profile feeding the screen changes,
`event: ping` every 20 s, and `event: gone` when the link becomes invalid. Every
event carries `data: {}`; the client re-reads the allowlist payload with its
`If-None-Match`/`ETag` contract after `changed`, and while the stream is healthy
it does not poll on a timer. A 60 s visible safety GET covers a missed event; if
the stream is unavailable the screen falls back to the 2.5 s GET and the footer
shows `auto-refresh` instead of `updates on change`.

The proxy must not buffer the upstream stream: the reference configs set
`proxy_buffering off;` in `location /` (the app also sends
`X-Accel-Buffering: no` and `Cache-Control: no-store, no-transform`). Keep
`proxy_http_version 1.1` and the `Upgrade`/`Connection` handling so the RSC pages
and the stream work; `proxy_read_timeout 3600s` is far above the 20 s heartbeat
(a heartbeat shorter than the timeout keeps idle connections from being cut).
`deploy/nginx/dcs.conf`, `deploy/nginx/dcs-dev.conf` and the excerpts above
carry these settings. A different reverse proxy needs the equivalent
buffering-disable setting and the same idle timeout.

LAN mode (`DCS_LAN=1`, private networks) is served directly by the Node process;
it has no proxy and therefore no proxy-buffering requirement. It is, like the
rest of LAN mode, limited to a trusted local network. Do not expose it to the
public internet.

Diagnostics: from a trusted host, open the stream with `curl -N` (the token is a
credential; do not paste it into tickets or chat). Through a local nginx with
the dev config:

```bash
curl -N -H 'Host: dev.dcsheets.space' \
  'http://127.0.0.1/api/display/<token>/events'
```

For the public site use the canonical HTTPS URL instead. For the TV endpoint
`/api/display/<token>/events` the first bytes are `retry: 3000`, `event: ready`
and `data: {}`; a change to the table produces
`event: changed`, a healthy idle stream produces an `event: ping` every 20 s, and
a revoke/expiry/archive/block an `event: gone`. If nothing arrives until the
connection closes, the proxy is most likely buffering: compare
`proxy_buffering off` with the reference config. If the connection closes
around 60 s, raise `proxy_read_timeout`. The table stream
`GET /api/parties/<id>/events` uses the same framing, heartbeat and buffering
requirement, but authenticates by the session cookie and carries `changed`
topics with optional revisions. The table tab keeps one EventSource for the
card, roster, documents, journal, scenes and display-link status: while it is
healthy those resources do not poll on the 4 s/10 s timers, a hidden tab closes
the stream, and returning makes a snapshot GET. If the stream fails, the former
intervals resume; a 429 pauses them for `Retry-After`. The browser Network panel
shows one `/api/parties/<id>/events` request plus resource GETs only after a
matching `changed` or a 60 s safety timer. The TV stream appears in the app/nginx logs as a
long `GET /api/display/<token>/events`; as with the payload GET, that URL
carries the display token, so do not widen logging of it. If the browser
footer shows `auto-refresh`, the stream failed and the 2.5 s GET fallback is
working; check `/api/display/<token>/events` for `404`, `429`/`Retry-After` and
the `ready`/`ping` sequence.

### Canonical names

The reference configs contain only the canonical names: production is
`https://dcsheets.space` (`dcs.conf`) and the dev bench is
`http://dev.dcsheets.space` (`dcs-dev.conf`). Plain HTTP on the production name
redirects with `return 301` and `$request_uri` to HTTPS; the dev bench is plain
HTTP on a trusted network. `dcs.conf` adds `Strict-Transport-Security` only on
the canonical production server; the plain-HTTP redirect and the dev bench do
not send it. No legacy host blocks are included; if a retired name must still
answer, add a separate server block outside these files.

### Caching

`next.config.ts` splits the cache policy by response class, because the two age
differently (`LANDMARK: HTML_MUST_REVALIDATE`):

- `/_next/static/*` has a content hash in the file name and is served as
  `public, max-age=31536000, immutable`;
- the vendored assets whose names carry a version are immutable too:
  `/vendor/xlsx/*` (the generated mini SheetJS bundle) and
  `/vendor/scalar/api-reference-<version>.js` (the API reference bundle, about
  5 MB); `favicon*` and `brand-mark.svg` are immutable as well. The unversioned
  README/LICENSE files next to the vendor bundles stay under `no-store`;
- `GET /api/characters` and `GET /api/characters/<id>` carry their own `ETag`
  and `private, no-cache`, so the browser revalidates them instead of
  re-downloading;
- everything else, including prerendered HTML (`/`, `/showcase`, `/login`, `/demo`), other
  API routes and `/share/*`, is served as `no-store`.

The HTML must not be cached. It references the hashed chunks above, and a
rebuild replaces them; a cached HTML document then asks for files that no longer
exist. The browser receives `404` with an HTML body, `nosniff` forbids
executing it as a script, hydration never starts, and the prerendered shell
stays on screen — on `/` that is a permanent spinner. For the same reason do not
put HTML into a reverse-proxy `proxy_cache`; caching `/_next/static` is fine.

## Upgrades

The runtime reads only the current data baseline versions: profile 9, sheets
4/11/9/5, scene 12 and party 5, with export format 5.11 and API 1.23.0
([ADR 0013](adr/0013-data-baseline.md)). Older
files are not migrated on read or at startup. The launch points — `predev`,
`scripts/start.mjs`, the archive `start.js` and the launcher — run the same
offline script with `--auto` before the server process starts, so a normal
dev/prod/archive start converts old data (with a full tar backup first) and the
in-process preflight remains the guard for direct starts, disabled automatic
mode and failed conversions. A newer version of a file is also
refused and left untouched for a newer build. The full details of what the
script converts, what it backs up and what it skips are in
[data-storage.md](data-storage.md#data-baseline-and-the-offline-upgrade).

**Current baseline (scene 12 / party 5 / export 5.11, API 1.23.0).** A data
directory at scene 11 / party 5 is upgraded with one offline run:
`npm run data:upgrade -- --dry-run`, then `--apply` (archive:
`node ops/data-upgrade.mjs`). The v11 → v12 step adds `wallMode` to every closed wall by the line/area
heuristic — `v: 12`, `rev + 1`, a fresh `updatedAt`, a `.bak` and `wallAreas`/
`wallLines` in the report; party 4 → 5 adds `visibleToPlayers: false` to every
location; the profile and sheets do not move.
A pre-upgrade build refuses v12 files at preflight and cannot restore a 5.11
export, so rollback needs the pre-upgrade backup; see
[data-storage.md](data-storage.md#data-baseline-and-the-offline-upgrade) and
[ADR 0013](adr/0013-data-baseline.md). Strict PATCH accepts scene v12 only (an
explicit `v: 11` is `400`); a `wallMode` on an open or non-wall shape, a
`groupId` shared by primitives and tokens and an out-of-range `width` are `400
invalid_payload`. Portable export is 5.11; import accepts 5.0–5.11, validates
5.11 as v12 and upgrades 5.10/v11 and older scenes to v12, requires
`visibleToPlayers` on a 5.11/5.10 location, reads 5.9 and older locations as
hidden and rejects invalid `width`, `groupId` or `texture` values as
`invalid_table`.
User scene templates live only in the browser's `localStorage` on the device
where they were saved and are not part of the data directory, backups or
portable export, so they need no operator action and are not carried to another
server.

### Upgrading 0.48 → 0.49

The data upgrade runs **before** the new server starts, automatically from the
launch wrapper. `scripts/dcs-prod.sh deploy` (systemd `start.mjs`) and the
archive `start.js`/launcher invoke `data:upgrade --auto`, so the new build no
longer refuses a 0.48 directory merely because the manual command was missed.
The manual steps below remain useful for a reviewed conversion, for recovery
and when `DCS_AUTO_UPGRADE=0` is set.

1. Stop the old server (`systemctl stop dcs-prod`, or stop the archive
   process).
2. Back up the data directory with operator tooling: the archive's
   `node ops/dcs-backup.mjs`, or in a checkout `scripts/dcs-backup.sh` (from
   the repository), or your own snapshots. `--apply` also creates its own full
   tar backup, but the operator copy is what rollback relies on.
3. Run the conversion from the 0.49 archive (`node ops/data-upgrade.mjs`) or
   from a 0.49 repository checkout (`npm run data:upgrade -- --dry-run` /
   `--apply`; from the repository, where the same standalone file is
   `scripts/data-upgrade.mjs`):
   ```bash
   # archive
   node ops/data-upgrade.mjs --dry-run
   node ops/data-upgrade.mjs --apply
   
   # repository checkout (from the repository)
   npm run data:upgrade -- --dry-run
   npm run data:upgrade -- --apply
   ```
   `--data-dir DIR` (or `DCS_DATA_DIR`) selects the data directory;
   `--backup-dir DIR` puts the tar backup outside the data directory
   (default: its parent directory); `--json` prints the machine report;
   `--help` lists the flags. `--apply` needs `tar` on `PATH` and takes its own
   full tar backup before writing. The script needs the invite key to classify
   invite/display records: `--invite-key`, or `DCS_INVITE_KEY` /
   `DCS_SESSION_SECRET`, or the read-only `<data-dir>/.session-secret`. If
   there are invite/display records and no key is available, the run fails
   before writing; if the key changed, the old records are cleared with a
   warning and the owner reissues them. Changing `DCS_INVITE_KEY` for the
   upgrade is not needed when the environment already carries the key the
   server uses.
4. Check the exit code: `0` — success or nothing to do; `2` — dry-run found
   changes (normal, nothing written); `1` — refusal or error (live
   `.instance.lock`, old/unknown version, backup/write failure, missing invite
   key). A live server lock makes `--apply` refuse; stop the server first.
5. Deploy/start the 0.49 build (`bash scripts/dcs-prod.sh deploy` from the
   repository, or the archive switch/start) and check `/api/version`,
   `/api/health` and the logs. The start wrapper runs `data:upgrade --auto`
   before the server; `--backup` still takes its own backup, but it is not a
   substitute for the operator backup. If automatic mode is disabled, start
   the offline conversion manually before starting the server.
6. The startup preflight runs after the instance lock and before any
   maintenance: if any profile, sheet, scene or party is below the baseline
   (automatic mode was disabled, failed or was skipped), the server exits with
   the list of files and both `data:upgrade` commands. In the archive use
   `node ops/data-upgrade.mjs --dry-run` / `--apply` for those manual steps
   (`npm run data:upgrade` is the checkout form). The preflight never migrates
   or quarantines old data itself.

### Upgrading 0.51/0.52 and later baselines (LOCATIONS, v6–v11)

The 0.52 baseline was scene 4 / party 3 / export 5.1: the upgrade turns every
scene `folder` into a chapter, removes `folder`, adds `chapters`/`locations` to
`party.json` and rewrites the export format. Later baselines raised the target
further: scene 5 / party 4 (location canvas, export 5.3), scene 6 / export 5.4
(Bezier `path`, `groupId`), scene 7 / export 5.5 (`arc` and L/C/A `path`
contours), scene 8 / export 5.6 (affine `matrix`, world bounds), scene 9 /
export 5.7 (surface `texture`), scene 10 / export 5.8 (flat homogeneous token
groups), **scene 11 / party 5 / export 5.10** (R-11 `width` 0.1–2 on every
shape, location `visibleToPlayers`, API 1.17.0) and **scene 12 / party 5 /
export 5.11** (WALLMODE explicit `wallMode`, API 1.20.0). Older builds cannot read the
converted data, so treat this as a one-way baseline change.

1. Stop the 0.51 server and take an operator backup (the same way as in the
   0.48 → 0.49 steps above).
2. Run the upgrade from the 0.52 release:
   ```bash
   node ops/data-upgrade.mjs --dry-run
   node ops/data-upgrade.mjs --apply
   ```
   The script accepts 0.48 (scene 1/2 / party 1), 0.51 (scene 3 / party 2),
   0.52 (scene 4 / party 3), 0.53/0.54 (scene 5/6, party 4), v7 (scene 7,
   party 4), v8 (scene 8, party 4), v9 (scene 9, party 4), v10 (scene 10,
   party 4), v11 (scene 11, party 4), v12 (scene 12, party 5) and party 5 data,
   chains it to the current target **scene 12 / party 5**,
   writes `party.json` before its scenes and creates a
   `.bak`/tar backup. A retry after a partial write matches folders to the
   existing chapters; a missing or ambiguous chapter stops the run. A 0.52
   directory (scene 4) is converted by the 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11
   scene steps with the party untouched: v5 → v6 adds no fields, v6 → v7 turns
   each `path` into one C-contour, v7 → v8 writes `v: 8` without a matrix,
   v8 → v9 adds `texture: 'off'`, v9 → v10 and v10 → v11 are identity steps
   (`v: 11`, `rev+1`, fresh `updatedAt`, `.bak`; a v9 record carrying
   `token.groupId` and a v10 record carrying `width` on a new shape are
   rejected), and v11 → v12 adds `wallMode` to closed walls by the
   line/area heuristic; a v6 scene goes v6 → v7 → … → v11, a v7 scene is validated
   strictly as v7 (any `matrix`, `texture` or `token.groupId` there is an
   error) and written as v12 with no new geometry fields and `texture: 'off'`,
   a v8 scene is validated strictly as v8 — its matrix (6 finite numbers,
   `|det| ≥ 1e-6`, σ 0.01–100, `|e|,|f| ≤ 10000`, rounding 1e-6) and world
   canvas bounds — and written as v12 with `texture: 'off'` and the matrix as
   is, a v9 scene is validated strictly as v9 (`texture`, matrix/world
   bounds, primitive groups; no `token.groupId`) and written as v12 by the
   identity chain, and a v10 scene is validated strictly as v10 (`texture`,
   matrix/world bounds, primitive and token groups; no `width` on
   `rect`/`ellipse`/`polygon`/closed `arc`) and written as v12 by the identity
   step. A v12 scene is a no-op validated as v12, including `texture`, `wallMode`
   (`off | soft | strong`), the matrix, world bounds, portals, homogeneous
   flat groups (`groupId` on primitives or tokens, never both) and `width`
   0.1–2 on any shape; the report gains `strokeWidths`. A v9 record with
   `token.groupId` or `texture` on a primitive/token/portal, a v8 record with
   any `texture`, a v10 record with an invalid or mixed `groupId` or with
   `width` on a new shape, and a v11 record with an invalid `width` are
   rejected, and a v13+ scene is a newer-version error. Portals are checked
   against the table for every input and target. The 0.51 export format 5.0 is
   still importable: `folder` becomes chapters and a file without hierarchy
   yields empty chapters/locations; new exports are **5.11** and carry scene v12
   with explicit `wallMode` and the required `texture`, `width` on every shape, the optional affine
   `matrix`, optional token `groupId` and, on every location, a boolean
   `visibleToPlayers` (since 5.2 a table carries scene portals, since 5.3 the
   location canvas, since 5.6 the matrix, since 5.7 the texture, since 5.8
   token groups, since 5.9 `width` on every shape, since 5.10 location
   visibility and since 5.11 `wallMode`). Import accepts 5.0–5.11; a 5.11/5.10 location without
   `visibleToPlayers`, a 5.7–5.10 scene without `texture`, an invalid `width`
   in 5.9/5.10, a `width` on `rect`/`ellipse`/`polygon`/closed `arc` in a
   5.0–5.8 file and a token `groupId` in a 5.0–5.7 file are `invalid_table`;
   5.9 and older locations import hidden, a 5.6/5.7 scene becomes v12 with
   `texture: 'off'` (5.6), and a 5.8/5.9 scene becomes v12 with its groups,
   matrix and texture.
3. Start the current build and check `/api/version`, `/api/health` and the
   logs. The preflight does not migrate; it refuses to start on anything older
   than scene 12 / party 5 files and prints both upgrade commands.

### Rollback

After the baseline conversion an older binary cannot read the new data
directory: a pre-0.56 build (0.55.1-rc.2 and earlier, baseline scene v6)
refuses scene v7, v8, v9, v10 and v11 files; a build that knows v7 but not v8
refuses v8, v9, v10 and v11 files; a build from the v8 stage (API 1.13.0, no v9
support) refuses v9, v10 and v11 files; a pre-D84 build (scene v9, export 5.7)
refuses v10, v11 and v12 files; a pre-D85 build (scene v10, export 5.8) refuses v11
and v12 files; a pre-D103 build (scene v11, export 5.10) refuses v12 files; a pre-0.53 build refuses scene v6 files, a 0.52 build refuses scene v5
files, and a 0.51 build refuses scene 4/5. The current build
reads scene v12 (strict PATCH), lazily upgrades v11/v10/v9/v8/v7/v6/v5 on read
and refuses v13+; party v5 is the only writable party version (v4 → v5 adds
`visibleToPlayers`). An older importer also cannot restore a 5.11 file: it
rejects the newer minor with `unsupported_version` (or treats it as major 5 and
cannot read party v5/v12), and a pre-D85 build cannot restore a 5.8 file
either, so re-export with the newer build instead of downgrading. To roll back,
stop the new server, restore the data directory
from the operator backup taken in step 2 (or from the script's tar backup),
and start the previous binary. A binary downgrade alone is not enough.

### Archive installations

The archive ships the script as `ops/data-upgrade.mjs`; `start.js` and the
launcher invoke it with `--auto` before starting the server, and the manual
`node ops/data-upgrade.mjs --dry-run` / `--apply` forms remain for review and
recovery. The `npm run data:upgrade` form and `scripts/data-upgrade.mjs` are
the repository checkout (from the repository). See
[Updating an archive installation](#updating-an-archive-installation-no-git).
`--data-dir` or `DCS_DATA_DIR` selects the data directory when it lives
elsewhere; `--apply` needs `tar` on `PATH`, and `DCS_AUTO_UPGRADE=0` disables
the automatic mode.

### Startup maintenance

Startup maintenance runs once per process after the preflight:

1. normalizes current-version profiles and sheets (fills missing fields,
   recomputes derived values and keeps existing values);
2. hashes any remaining plaintext recovery phrases;
3. rebuilds derived indexes (logins, emails, reservations), sweeps stale party
   records and expired trash, prunes mail tokens and runs mail retention;
4. creates a bootstrap admin if there is no active one.

Startup work is best-effort for a broken file once the versions check passed;
check the startup log for warnings. The mail worker starts after this
maintenance, so the first letter never sees an old-version profile.

The Next.js entry `src/instrumentation.ts` only selects the runtime: on the
Edge runtime it returns, and in Node.js it imports `src/instrumentation-node.ts`
and awaits `registerNode()`; that module holds the preflight, startup
maintenance, mail worker, memory watchdog and the daily maintenance sweep.
Why two files: Turbopack compiles `instrumentation.ts` for Edge as well, and
keeping the Node-only imports in it pulled `node:fs`/`node:path`,
`BroadcastChannel` and `process.*` into the Edge graph (Edge Runtime warnings
in `next dev --turbopack`). The split keeps that graph out of Edge; the
production build, `next start` and the data baseline are unchanged, and no
operator action is required.

## Scaling notes

- `/api/health` reports cache sizes and byte usage with caps (read cache 512
  entries / 16 MiB, list cache 64 / 4 MiB, TTL 5 min / 60 s; derived caches are
  listed separately) — watch them after long uptime; they only grow to the
  caps and evict least-recently used entries.
- **One app instance per data directory.** Reads are cached in process memory
  (sessions, profiles, catalog, sheets); write-through invalidation only knows
  this process's writes, and per-sheet locks are in-process (see
  [architecture.md](architecture.md#process-local-read-cache)). Do not run
  `pm2 cluster`, multiple systemd instances or workers on one data dir.
- The global file lock still serializes multi-file writes (registration,
  account deletion, catalog, sessions); single-sheet writes use per-key locks
  and do not wait for each other.
- `DCS_SESSION_SECRET` is only needed if the data dir is ephemeral or you
  migrate it; with one process the generated `.session-secret` is enough.

## Memory and the process ceiling

The application does not enforce a memory limit itself and never tries to
GC or restart on its own. It bounds the caches it owns and logs when RSS
crosses `DCS_MEMORY_WARN_BYTES` (default 640 MiB, checked every 5 minutes,
one warning per 15 minutes):

```text
{"ts":"…","severity":"warn","event":"memory.warning","rssMiB":612,"heapUsedMiB":214,"thresholdMiB":640,"message":"[dcs] memory: rss=612MiB heapUsed=214MiB threshold=640MiB"}
```

The default is calibrated from the 4-vCPU load stand: the steady soak working
set is 550–620 MiB, while a 20-VU baseline peaks around 764 MiB. RSS includes
V8 heap, buffers and native memory, so `heapUsed` is much lower and
`--max-old-space-size` does not bound RSS. A 512 MiB threshold fired on normal
soak runs; 640 MiB sits above the working set and 128 MiB below
`MemoryHigh=768M`, so a warning means the process is in the last stretch before
cgroup throttling, not a routine event. If warnings are regular under your
normal load, raise the threshold together with `MemoryHigh`/`MemoryMax` and
`--max-old-space-size` (for example warn 896 MiB, `MemoryHigh=1G`,
`MemoryMax=1.5G`, heap 1024) or reduce the working set; do not set the warning
above `MemoryHigh`. Alert on repeated `memory.warning` events (their `message`
starts with `[dcs] memory:`) and on RSS approaching the threshold.

The line is a signal, not a brake. The ceiling comes from the supervisor, for
example the systemd template
[`scripts/deploy/dcs-prod.service`](../scripts/deploy/dcs-prod.service) (from
the repository; the archive ships its adapted unit as `ops/dcs-prod.service`):

```ini
Environment=NODE_OPTIONS=--max-old-space-size=640
Environment=DCS_MEMORY_WARN_BYTES=671088640
MemoryHigh=768M
MemoryMax=1G
Restart=always
```

Adjust paths, the service user and the numbers to the instance. Keep
`--max-old-space-size` below `MemoryMax` so V8 collects garbage before the
cgroup kills the process, and keep `DCS_MEMORY_WARN_BYTES` below `MemoryHigh`
so the warning fires before throttling. The unit numbers are a starting budget
for a small instance: the measured baseline peak (764 MiB) already sits at
`MemoryHigh`, so a sustained load at that level is expected to raise the
640 MiB warning and is the signal to tune the three values together. In a
container set `--memory=1g` and the same `NODE_OPTIONS` inside it.

When `MemoryMax` is reached the kernel sends `SIGKILL`; systemd restarts the
service. Sheet writes use a temporary file and a rename, so an in-flight save
may be lost but a sheet file cannot be left half-written. After such a restart
check the journal for `memory.warning` events (`[dcs] memory:` in `message`),
inspect `.quarantine/` and compare
the RSS with the cache counters from `/api/health` (read cache 512, list cache
64): if the caches sit at their maxima the limit is simply too small for the
working set; if RSS keeps rising while the counters stay low, look for a
regression and report it with the log line.

Bounded in process: read cache (512 entries, TTL 5 min), character list cache
(64, TTL 60 s), rate-limit buckets (10 000 keys plus one overflow bucket),
sessions, 2FA challenges and email OTP codes (10 000 each), email tokens
(2 000), share records (10 000) and the write-order guard (8 pages per sheet).
Everything else that grows is on disk and handled by the daily sweep.

## API documentation

`/api/docs` and `/api/openapi.json` are served by the same app. The Scalar UI is
built in the browser from a pinned bundle vendored in
[`public/vendor/scalar/`](../public/vendor/scalar/README.md) and served from our
own origin, so an offline installation needs no extra step. See
[api.md](api.md).

## Performance stand (operator notes)

`test:load`, `bench` and the nightly `@perf` budgets are measured on a
separate 4-vCPU ext4 stand; its numbers are not transferable to production.
Nightly `test:load` is scheduled by cron/systemd **on the stand**
(`scripts/perf/stand-nightly.sh`, run from the app checkout): it builds, runs
one small-sheet pass, three big-sheet `share-page` passes and three 20 s
`party-idle`/`party-active` passes with `--assert` (medians), writes
artifacts under `~/dcs-perf/artifacts/nightly/<stamp>/`, keeps them 30 days
and leaves the manual archive `~/dcs-perf/artifacts/archive/` untouched.
Nightly `@perf` is scheduled only by `.github/workflows/perf.yml`; the PR
subset (`npm run test:perf:pr`) is a fast browser run ≤5–7 min. Budgets,
thresholds, trend and drift policy live in `docs/testing.md` and
`perf/budgets.json`; the stand wrapper is `tools/perf-stand/stand.sh` in the
workspace repository.

## Related

- [lan.md](lan.md) — LAN mode: offline play on a trusted network, backups, upgrades and limits
- [security.md](security.md) — threat model, trust boundaries and residual risks
- [data-storage.md](data-storage.md) — what to back up
- [admin.md](admin.md) — bootstrap admin and access control
- [testing.md](testing.md) — pre-deploy verification
