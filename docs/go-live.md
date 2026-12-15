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

## Before the first public start

- [ ] DNS points at the reverse proxy; TLS certificate is valid and renews.
- [ ] Proxy passes `Host`, `X-Forwarded-Host`, `X-Forwarded-Proto` and
      `X-Forwarded-For`; the app listens on loopback behind it.
- [ ] HSTS is enabled for the final names; redirect-only legacy names do not
      send HSTS (see [deployment.md](deployment.md#https-and-reverse-proxy)).
- [ ] `limit_req` protects login and recovery endpoints; the app's own
      rate-limit remains the second layer.
- [ ] `DCS_DATA_DIR` points at a persistent, writable directory outside the
      checkout; files are owned by the service user.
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
- [ ] An external probe checks `/api/health` every minute and alerts after
      three consecutive non-200 answers.

## Privacy and terms

- [ ] `/privacy` and `/terms` (when enabled) match the code: no field is
      described that the app does not store, and every log has a retention
      period.
- [ ] The operator's name and contact are current in `dcs.config.json`.
- [ ] The privacy version is bumped only when the text changes.
- [ ] The data-directory backup is treated as personal data, not as an ordinary
      file copy.

## After every deploy

- [ ] `/api/version` reports the expected `version`, `commit`/`commitShort` and
      a **new** `buildId`.
- [ ] `/api/health` returns `200` with `status: "ok"`.
- [ ] A tab opened before the deploy shows the stale-build banner once the new
      build is live; it does not silently keep old client code.
- [ ] `journalctl -u dcs-prod -o cat` contains JSON `http.request` lines with
      `x-request-id`; `/api/health` probes are not flooding the log.
- [ ] A fresh backup archive exists and `sha256sum -c` passes.
- [ ] The rollback path from `_RELEASE_RULES.md` §10.8 is known for this
      release.

## Rollback

Use the previous signed tag from `_RELEASE_RULES.md` §10.8; do not rewrite the
tag or force-push `main`. If the failure is in the data directory, restore the
last verified archive first and only then restart the app.
