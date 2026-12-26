---
title: "Go-live checklist"
description: "Pre-flight and post-deploy checklist for a public launch"
---

# Go-live checklist

This page is the operator's last gate before a **public HTTPS launch** and
after each deploy. It is not a LAN checklist: a LAN-only instance runs plain
HTTP in a trusted local network and is documented in [lan.md](lan.md). LAN mode
must never be exposed to the internet, and none of the HTTPS, HSTS, loopback or
proxy items below may be skipped on a public instance.

Details for every item live in [deployment.md](deployment.md),
[data-storage.md](data-storage.md), [security.md](security.md) and
[legal](#privacy-and-terms); for LAN mode see [lan.md](lan.md).

The project's security policy — private vulnerability reporting, supported
versions, scope and the copyright/takedown procedure — is
[SECURITY.md](../SECURITY.md). Report vulnerabilities privately, not in a
public issue.

## Before the first public start

- [ ] DNS points at the reverse proxy; TLS certificate is valid and renews.
- [ ] Proxy passes `Host`, `X-Forwarded-Host`, `X-Forwarded-Proto` and
      `X-Forwarded-For`; the app listens on loopback behind it.
- [ ] HSTS is enabled for the canonical production name `dcsheets.space`; the
      dev bench `dev.dcsheets.space` is plain HTTP on a trusted network (see
      [deployment.md](deployment.md#https-and-reverse-proxy)).
- [ ] `limit_req` protects login and recovery endpoints; the app's own
      rate-limit remains the second layer.
- [ ] nginx is adapted from [`deploy/nginx/dcs.conf`](../deploy/nginx/dcs.conf)
      (from the repository), `nginx -t` passes, `X-Forwarded-For` and
      `X-Forwarded-Host` are overwritten rather than appended, and the proxy
      adds only HSTS among browser security headers (CSP and the rest stay with
      the app).
- [ ] If TV screens are used, the proxy has `proxy_buffering off` (the
      reference configs do), and `proxy_read_timeout` is above the 20 s SSE
      heartbeat. Verify `/api/display/<token>/events` streams after deployment;
      LAN mode without a proxy needs no proxy setting (see
      [deployment.md](deployment.md#server-sent-events-sse)).
- [ ] The proxy caps request bodies: the reference nginx config sets
      `client_max_body_size 21m`, just above the 20 MiB backup-import limit, so
      an oversized upload normally gets the app's JSON
      `413 payload_too_large` while anything larger is cut at the proxy. Most
      JSON endpoints accept at most 1 MiB and table imports 8 MiB. For another
      proxy set the equivalent limit and test an oversized upload. See
      [deployment.md](deployment.md#nginx-next-16) and
      [export-format.md](export-format.md).
- [ ] The security contact in [SECURITY.md](../SECURITY.md) is current and the
      copyright/takedown route is known: a rights holder writes to the address
      there with `COPYRIGHT` in the subject; the material is removed or changed
      and repeated infringement is recorded.
- [ ] `DCS_DATA_DIR` points at a persistent, writable directory outside the
      checkout; files are owned by the service user.
- [ ] If `DCS_DATA_DIR` already holds data from an older build, the first start
      converts it automatically: `tar` is on `PATH`, `DCS_BACKUP_DIR` (default:
      the parent of `DCS_DATA_DIR`) is outside the data directory and writable
      by the service user, and the operator backup below exists before the
      switch. See [Data baseline and upgrades](#data-baseline-and-upgrades).
- [ ] `DCS_SESSION_SECRET` and `DCS_TOTP_KEY` are either explicitly set or
      their generated files (`.session-secret`, `.totp-key`) are `0600` and
      included in the data-directory backup decision.
- [ ] `dcs.config.json` contains the operator details, public URL, legal
      switches and dev origins; it is **not** committed.
- [ ] The bootstrap administrator password has been changed and
      `data/.initial-admin.txt` has been removed.
- [ ] Mail is configured or deliberately disabled; the mail page and
      privacy text agree with the setting.
- [ ] A backup exists and was restored into a temporary data directory:

```bash
bash scripts/dcs-backup.sh --data-dir /opt/dcs-prod/data \
  --out-dir /var/backups/dcs --keep 14
bash scripts/dcs-restore-test.sh \
  --backup /var/backups/dcs/dcs-backup-YYYY-MM-DDTHH-MM-SSZ.tar.gz
```

- [ ] The backup has an offsite copy; retention is at most the period promised
      by `/privacy`.
- [ ] The health probe is installed and armed:
      `scripts/deploy/dcs-health-probe.service` and `.timer` (from the
      repository) run `scripts/dcs-health-probe.sh` every minute; a webhook
      (`DCS_ALERT_WEBHOOK` in a `0600` env file) or a journald alert on
      `ALERT consecutive=` reaches the operator after three consecutive
      failures. See [deployment.md](deployment.md#monitoring-and-alerts).
- [ ] Disk space is monitored: `/api/health` reports `checks.disk: "ok"` and
      `disk.freeBytes`; `DCS_MIN_FREE_BYTES` (default 64 MiB) is accepted or
      tuned, and a low disk answers `503` and fails the probe. A
      `checks.disk: "error"` means `statfs` is unavailable and the disk must be
      monitored externally.
- [ ] Alerting on `http.request` 5xx lines, repeated restarts and
      `memory.warning` events (their `message` keeps `[dcs] memory:`) is
      configured in journald or the access log; see
      [deployment.md](deployment.md#5xx-restart-and-memory-alerts).

## Data baseline and upgrades

The runtime reads only the current data baseline and never migrates on read.
The launch points convert old data before the server starts: `scripts/start.mjs`
(`npm start` and the systemd `ExecStart`), the archive `start.js`, the launcher
and `predev` all run the offline `data:upgrade --auto`. If automatic mode is
disabled, skipped or fails, the in-process preflight refuses old data and prints
the manual command instead of serving it. Details:
[deployment.md](deployment.md#upgrades) and
[data-storage.md](data-storage.md#data-baseline-and-the-offline-upgrade).

- **What automatic mode needs.** `tar` on `PATH` and a backup directory outside
  the data directory, writable by the service user: `DCS_BACKUP_DIR`, or the
  parent of `DCS_DATA_DIR` by default (`--backup-dir` on the command line).
  Before writing, it creates a full `<data-dir-name>.upgrade-backup-<UTC>.tar.gz`
  (mode `0600`) and verifies it with `tar -tzf`. Data with invite or display
  records also needs the invite key (`DCS_INVITE_KEY`, `DCS_SESSION_SECRET` or
  the read-only `<data-dir>/.session-secret`).
- **When it refuses.** If the data needs conversion, a live `.instance.lock`,
  missing `tar`, an unwritable backup directory, an unknown or newer file, or
  an invite-key problem stops the start (exit `1`) without touching the data.
  Current data is a quiet no-op. Keep the operator backup from the checklist
  above as the rollback point: the automatic tar backup only covers the
  conversion.
- **Review read-only first.** Exit `0` means nothing to convert, `2` means
  changes were found, `1` means a refusal or error:

```bash
# checkout (repository scripts)
npm run data:upgrade -- --data-dir /var/lib/dcs --dry-run
# archive (operator set)
node ops/data-upgrade.mjs --data-dir /var/lib/dcs --dry-run
```

- **Disable and convert manually.** Set `DCS_AUTO_UPGRADE=0` in the service
  environment (`Environment=`/`EnvironmentFile=` in the unit, or exported in
  the shell for a manual start) when you want a reviewed conversion; the launch
  wrapper reads it before Next loads `.env.local`. The preflight then refuses
  old data, and `--dry-run`/`--apply` still work. Stop the server and apply:

```bash
npm run data:upgrade -- --data-dir /var/lib/dcs --apply   # checkout
node ops/data-upgrade.mjs --data-dir /var/lib/dcs --apply  # archive
```

  `--apply` takes the same full tar backup outside the data directory before
  writing, and a live `.instance.lock` makes it refuse. For a checkout,
  `bash scripts/dcs-prod.sh deploy --backup` takes an operator backup, pulls and
  builds while the old server runs, and restarts the service; the automatic
  conversion then runs on start.

## Updating from a release archive

The archive is self-contained (`node start.js`, `ops/`, no `npm install` and no
repository `scripts/`); its `RUNNING.md` is the single entry point for the
operator. To move a public instance to a new release:

1. Back up the data directory with the archive's `node ops/dcs-backup.mjs`
   (for example `DCS_DATA_DIR=/var/lib/dcs node ops/dcs-backup.mjs --out
   /var/backups/dcs --keep 14`), and keep the current archive folder for
   rollback.
2. Verify the downloaded files before unpacking: `sha256sum -c SHA256SUMS` (or
   the OS equivalent) and, when `SHA256SUMS.sig` is shipped, the SSH signature
   check from [lan.md](lan.md#updating-and-rolling-back). Keep `SHA256SUMS`
   with the release.
3. Unpack the new `.tar.gz`/`.zip` beside the current version, for example
   `/opt/dcs/releases/dcs-X.Y.Z/`; `DCS_DATA_DIR`, `dcs.config.json` and
   `.env.local` stay outside and are not touched.
4. Stop the service, switch `/opt/dcs/current` (or the systemd
   `WorkingDirectory`) to the new folder and start it. The new `start.js` runs
   `ops/data-upgrade.mjs --auto` before the server, with the tar backup and
   requirements above; with `DCS_AUTO_UPGRADE=0` convert manually first.
5. Check `/api/version` (new version, commit, `buildId`), `/api/health`, the
   startup log and a real sign-in. If the release changed the data baseline,
   the pre-upgrade backup from step 1 is the rollback point.
6. Roll back by stopping the new server, starting the previous archive folder
   **and** restoring the data backup from step 1: after a baseline change an
   older binary cannot read the new data. Full procedure:
   [deployment.md](deployment.md#updating-an-archive-installation-no-git) and
   [lan.md](lan.md#updating-and-rolling-back).

## Privacy and terms

- [ ] `/privacy` and `/terms` (when enabled) match the code: no field is
      described that the app does not store, and every log has a retention
      period.
- [ ] The operator's name and contact are current in `dcs.config.json`.
- [ ] The privacy version is bumped only when the text changes.
- [ ] The data-directory backup is treated as personal data, not as an ordinary
      file copy.
- [ ] A test account can register, export its data and delete itself from
      Settings: deletion needs the current password and, when two-factor is
      enabled, a second-factor code (it deliberately does not accept the sudo
      window). The account moves to `.trash` for 14 days, the daily sweep then
      destroys it and writes a destruction act, and backups keep a 30-day cap,
      so deletion reaches copies within the period promised by `/privacy`. The
      operator can run `node scripts/trash.mjs purge`, `acts` and `journal`.
      See [system/identity.md](system/identity.md) and
      [deployment.md](deployment.md#retention-the-policy-promises).

## After every deploy

- [ ] `/api/version` reports the expected `version`, `commit`/`commitShort` and
      a **new** `buildId`.
- [ ] `/api/health` returns `200` with `status: "ok"`, `checks.dataDir: "ok"`
      and `checks.disk: "ok"` (a `checks.disk: "error"` is acceptable only on a
      platform without `statfs`, with the disk monitored externally); a `low`
      disk answers `503`.
- [ ] The health probe is green: `systemctl list-timers 'dcs-health-probe*'`
      shows the next run and `journalctl -u dcs-health-probe -n 5` shows
      `OK ...`; no `ALERT` lines appeared since the deploy.
- [ ] A tab opened before the deploy shows the stale-build banner once the new
      build is live; it does not silently keep old client code.
- [ ] The startup log shows no data-upgrade or preflight refusal; if the release
      changed the data baseline, the automatic tar backup exists in
      `DCS_BACKUP_DIR` (or `--backup-dir`) and the operator backup was taken
      first.
- [ ] `journalctl -u dcs-prod -o cat` contains JSON `http.request` lines with
      `x-request-id` and the **actual** response status: a bad login shows `401`
      on `/api/auth`, rate limiting `429`, an oversized body `413`. `/api/health`
      probes are not logged.
- [ ] The log has no repeated `memory.warning` events (`[dcs] memory:` in
      `message`) under normal load, or they are explained by the budget in
      [deployment.md](deployment.md#memory-and-the-process-ceiling).
- [ ] A fresh backup archive exists and `sha256sum -c` passes.
- [ ] The rollback path from `_RELEASE_RULES.md` §10.8 is known for this
      release.

## Rollback

Use the previous signed tag from `_RELEASE_RULES.md` §10.8; do not rewrite the
tag or force-push `main`. If the failure is in the data directory, restore the
last verified archive first and only then restart the app.

After a data-baseline change the automatic `data:upgrade --auto` backup in
`DCS_BACKUP_DIR` is a second line of defence, not a replacement for the operator
backup: an older binary cannot read the converted data, so stop the service,
restore the data directory from the backup taken before the upgrade, and only
then start the previous release (see [deployment.md](deployment.md#upgrades) and
[Updating from a release archive](#updating-from-a-release-archive)).
