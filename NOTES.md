# 05-UI-14 — подписи зон/меток обходят токены

## Что
- Раскладка `label-layout` принимает `obstacles` (габариты токенов) и не ставит
  подписи зон/меток/стен на них; подписи токенов (kind `token`, приоритет 0/1)
  препятствия игнорируют.
- Если якорь зоны/метки попал на токен — минимальный сдвиг в первую свободную
  сторону (вверх → вниз → вправо → влево) с зазором 4, затем прежняя разводка.
- Допуск наложения 1 ед. viewBox: касание < 1 ед. не двигает подпись и не
  рисует выноску (иначе «THE GLASS CANYON» на Bridge сдвигалась на 0.25 ед.).
- Габарит токена: flat — квадрат клетки ∪ HP-кольцо (0.19) ∪ кольцо скрытости
  (0.32), `tokenObstacleBox` в `scene-token-layer.tsx`; диорама — карточка ∪
  база ∪ HP-кольцо, `dioramaTokenObstacle` в `diorama.ts`.
- Геометрия/сдвиг вынесены в `src/lib/scene/token-obstacles.ts`, чтобы
  `label-layout.ts` остался в бюджете (789 ≤ 800 строк).

## Затронутые подписи (probe, old → new, +7)
- texture flat: `Gallery wall` (400,360) → (400,330) moved.
- texture diorama: `Boulder` 317→266 moved; `Gallery wall` 363→312 moved;
  `Central gallery` 260→246 moved (каскад от Boulder).
- occlusion diorama: `Crates` 355→342 moved (над карточкой Ember hound).
- arena diorama: `Cursed ground` 335→312 moved.
- bridge diorama: `West gate` 225→192 moved.
Flat/skew остальных сцен (arena, occlusion, bridge, camp, hall, corridor, east,
stroke, walls, transform, G5/TG/export) не изменились; G5 diorama `Hall`
240→228 (в visual-кадрах G5-диорама не рендерится).

## Проверки
- `npx vitest run tests/unit/scene/scene-label-token-obstacles.test.ts`
  (14 тестов), плюс label-layout/scene-label-fixtures/scene-label-dense/
  scene-svg*/diorama-labels/occlusion-* — зелёные.
- `node scripts/systems/check.mjs` — 0 проблем; check-test-layout — ок.
- `tests/visual/texture-helpers.ts`: `expectPaperLabelsReadable` проверяет, что
  подписи зон/меток не пересекают bbox токенов и подписи токенов.
