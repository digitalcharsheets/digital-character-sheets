## What changed

<!-- A short description, with the affected paths. -->

## Why

<!-- The problem it solves; link the issue with "Closes #…" when applicable. -->

## Systems

<!-- See docs/systems.md: one system per PR; contract change = separate PR. -->

- Affected systems: …
- [ ] A public entry (`index.ts`) or an API contract changed — the contract PR
      lands first, implementation after
- [ ] No new deep imports across systems; file budgets did not grow (a larger
      budget needs a decision and the owner's approval)

## Checks

- [ ] `npm run verify` — exit 0 (paste the result)
- [ ] Tests added or updated (unit / smoke / visual)
- [ ] Visual: the affected specs and `test:visual:fast -- --skip-build` are
      green; PNG baselines changed only deliberately, in a separate commit
- [ ] `CHANGELOG.md` updated for core/API/SDK, or the plugin changelog for a game
- [ ] No `data/`, secrets, `.env` or `dcs.config.json` in the diff
- [ ] Docs / OpenAPI / plugin SDK updated if the contract changed
- [ ] UI: before/after screenshots attached

## Notes for reviewers

<!-- Risks, migration notes, follow-ups, anything deliberately out of scope. -->
