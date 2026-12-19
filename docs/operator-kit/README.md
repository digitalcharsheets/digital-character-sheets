---
title: "Operator kit"
description: "Operator responsibilities, limits and links to the operator guides; not legal advice."
---

# Operator kit

This page is the starting point for a self-hoster who runs Digital Character
Sheets for other people. It states who is responsible for what and points to the
guides that already exist. It is **not legal advice** and does not replace a
lawyer or a data-protection specialist.

## Who is responsible

- The operator of an instance — the person or organisation that runs the
  server, the data directory and backups — is the controller of the personal
  data in that instance. The project authors do not have access to the server
  or to its data.
- The privacy policy and the terms shipped with the code describe an instance
  like the public demo: HTTPS, the trash and backup periods and the operator's
  contact details must match what the code really does. Check them before
  opening the instance to other people.
- LAN mode and the private preset (`dcs.config.private.example.json`:
  `legal.privacy.enabled=false`, `legal.terms.enabled=false`) switch the
  policy pages, the consent checkbox and the consent log off. This is not an
  exemption from 152-FZ or the GDPR: the operator still processes the data in
  the data directory and in backups. See [lan.md](../lan.md) and
  [security.md](../security.md).
- The data directory and every backup are personal data. Treat them as
  credentials: keep backups encrypted, off the host and out of shared folders.

## What is in the kit now

- [lan.md](../lan.md) — LAN mode on a trusted network: start, firewall,
  backups, upgrades and limits.
- [go-live.md](../go-live.md) — the last gate before a public HTTPS launch and
  after each deploy.
- [deployment.md](../deployment.md) — production start, environment variables,
  HTTPS, backups, retention the policy promises and baseline upgrades.
- [security.md](../security.md) — threat model, data-directory privacy, the
  legal text and data map, and residual risks.
- [data-storage.md](../data-storage.md) — the on-disk layout and the
  `consents.jsonl` acceptance log.
- [mail.md](../mail.md) — the optional email channel: when it is off, the
  policy has no mail section; when it is on, the policy describes the mail
  contact.
- **Destruction acts.** When a sheet, account or table is really removed from
  the trash (expiry, a user's “delete forever” or `node scripts/trash.mjs
  purge`), the app writes an act and a journal line under
  `<data-dir>/destruction/`; `node scripts/trash.mjs acts` lists them and
  `node scripts/trash.mjs journal` exports the journal as JSONL. The act and
  the journal are kept for three years (Roskomnadzor order No. 179) and are
  covered by the same backups. See
  [deployment.md](../deployment.md#retention-the-policy-promises) and
  [`src/lib/trash.ts`](../../src/lib/trash.ts).

## What is not in the kit yet

- No ready-to-copy templates (`PRIVACY.template.md`, `DATA-MAP.template.md`,
  `RKN-CHECKLIST.md`, `BREACH-RUNBOOK.md`, `DMCA.template.md`, optional
  `TERMS.template.md`), no breach runbook with the 24/72-hour timeline and no
  harm-assessment document. They are planned for later; for now use the
  policy and terms shipped with the code as a starting point and have your
  lawyer review them.
- No separate `/dmca` page. The takedown procedure and the contact address are
  in [SECURITY.md](../../SECURITY.md) and [CONTENT-POLICY.md](../../CONTENT-POLICY.md).
- The operator's own legal documents: a different jurisdiction or audience may
  need different wording. If you change the policy or terms text, change its
  version (`PRIVACY_VERSION` / `TERMS_VERSION`) in the same step — the data-map
  test rejects an edited text without a new version.

## Operator checklist

1. Configure `dcs.config.json`: `instance.publicName` and `publicUrl`,
   `legal.operator.*`, `legal.privacy.enabled` / `legal.terms.enabled`,
   `mail.enabled`. Keep the file out of git.
2. Choose the deployment: public HTTPS — [go-live.md](../go-live.md) and
   [deployment.md](../deployment.md); trusted local network — [lan.md](../lan.md).
3. Back up the whole data directory, encrypt the archive, keep a copy off the
   host and set the rotation to at most 30 days; test a restore.
4. Check that the instance matches the policy: `/privacy` and `/terms` either
   answer 200 or are deliberately disabled by the private preset; trash is
   emptied after 14 days; web-server logs are rotated within 14 days; backups
   are kept no longer than 30 days; destruction acts and the journal are
   written and pruned after three years.
5. Know your own duties: data-subject requests, incident response, the
   Roskomnadzor notification where it applies, and takedowns
   ([SECURITY.md](../../SECURITY.md)).
6. Read [security.md](../security.md) and the data-directory privacy section of
   [deployment.md](../deployment.md).

## Related

- [Security policy](../../SECURITY.md) — vulnerability reports, scope and secure
  configuration.
- [Content policy](../../CONTENT-POLICY.md) — what ships with the code and what
  does not.
- [Documentation map](../README.md) — every guide in one table.
