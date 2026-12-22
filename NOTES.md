# 06-UI-15 — кольцо хода и HP-кольцо не пересекаются

## Что
- HP-кольцо не двигали (регрессия закреплена): flat r 20.8 / sw 5.6
  (полоса [18; 23.6]); diorama rx 29.39 / ry 16.97 / sw 4.8.
- Кольцо хода перенесено внутрь базы, к ободу: flat r 12.8 / sw 2.4
  (полоса [11.6; 14]); diorama rx 21.56 / ry 12.45 / sw 2.4.
  Зазор до HP: flat 4 по X/Y; diorama 4.23 по X, 0.9 по Y (тёмный обод базы +
  трек HP между кольцами).
- Призрак (`TokenGhost`/`TokenStandee variant="ghost"`) повторяет геометрию.
- Цвета: ход `turnRing #f2c94c`, HP-дуга — `hpLow/Mid/High`; при HP mid
  (Ash scout 7/12) жёлтый внутри базы vs янтарный снаружи + тёмный трек.
- `diorama-svg.tsx`: общие `data-label-*`/`aria-label` вынесены в
  `labelDataAttrs` (dedupe-клон :461↔:494); разметка не изменилась.

## Тесты
- `tests/support/scene-token-rings.ts` — эталонные полосы и
  `ringSeparationIssues`.
- `tests/unit/scene/scene-token-rings.test.ts` (13 тестов): flat/diorama,
  HP low/mid/high, призраки, скрытый+активный, ловит старую пересекающуюся
  геометрию.
- `tests/visual/token-rings-helpers.ts` — `expectTurnRingSeparated`
  (полосы из DOM, цвета, зазор); вызовы в `display.spec.ts` (diorama/flat/skew,
  Bridge Mira Voss HP high) и `scene-occlusion.spec.ts` (diorama/flat,
  Ash scout HP mid).
- `tests/unit/scene/__snapshots__/diorama-svg.test.ts.snap` — изменились
  только атрибуты turn-ring (rx 26.94→21.56, ry 15.56→12.45, sw 3.2→2.4);
  подписи/стены/HP идентичны.

## Эталоны к пересъёмке (кадры с turn-кольцом; UI-14-сдвиги отмечены *)
- `display.spec.ts`: все 8 (TV 6 + tablet + mobile; *West gate в диораме).
- `scene-occlusion.spec.ts`: все 4 (tactical/cinematic/flat/gm-run; *Crates в
  tactical/cinematic).
- `scene-texture.spec.ts`: все 14 (*Gallery wall flat/skew/editor/tablet/mobile
  + *diorama Boulder/Gallery wall/Central gallery).
- `scene-arena.spec.ts`: `scene-arena-tv-{diorama,flat,skew}-dark-en` (3);
  *Cursed ground в diorama; gallery/editor не затронуты (edit-режим без turn).
- `scene-transform.spec.ts`: `scene-transform-tv-{flat,skew,diorama}-en` +
  `scene-transform-tv-mobile-en` (4); редакторные/tablet-кадры не затронуты.
- `gm-run.spec.ts` (+tablet): `gm-run-desktop-en`, `gm-run-token-desktop-en`,
  `gm-run-add-player-desktop-en`, `gm-run-mobile-en`, `gm-run-tablet-en`,
  `gm-run-tablet-token-en` (6; Hall, turn-кольцо; плоские подписи не менялись);
  `scene-editor-portals-desktop-en` и `gm-run-forbidden-desktop-en` не затронуты.
- `player-scenes.spec.ts`: `player-scenes-viewer-desktop-en` (Bridge viewer,
  run-режим → turn-кольцо); `player-scenes-desktop-en` не затронут.

## Проверки
- `npx vitest run tests/unit/scene/scene-token-rings.test.ts` (13),
  `scene-label-token-obstacles` (14), `diorama-svg` (7, снапшот),
  `scene-label-contrast`, `diorama-curved-wall-joins` — зелёные.
- `node scripts/systems/check.mjs` ✓, `check-duplicates.mjs` ✓ (114/2095 при
  пороге 118/2259), `check-test-layout.mjs` ✓, `tsc --noEmit` ✓, eslint ✓,
  prettier ✓.
