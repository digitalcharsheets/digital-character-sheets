import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { openApiDocument } from '@/lib/openapi';

/**
 * ─── LANDMARK: OPENAPI EQUIVALENCE ────────────────────────────────────────
 * Документ OpenAPI разрезан по доменам на несколько файлов, но контракт не
 * меняется: набор путей, операций, схем и их содержимое должны остаться
 * байт-в-байт теми же после канонической сортировки ключей. Хэш снят с
 * монолитного документа до разрезания; любое смысловое изменение спеки
 * (включая случайную потерю домена при сборке) роняет тест.
 */

/** Канонический JSON: ключи объектов отсортированы, порядок массивов важен. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

function documentHash(document: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(document)))
    .digest('hex');
}

describe('openapi: документ не изменился после split по доменам', () => {
  it('канонический хэш совпадает с монолитным эталоном', () => {
    const hash = documentHash(openApiDocument);
    // Хэш обновлён вместе с намеренными изменениями контракта: сцена v5 и
    // порталы (`ScenePortal`, `portals` в SceneView/PATCH), API 1.8.0;
    // 1.9.0 — `view` в DisplayPayload и /display-view; очистка архива и
    // корзины столов владельцем (`/api/parties/archive`, `DELETE
    // /api/parties/trash` и `/api/parties/trash/{id}`); `cardSummary` в
    // списке архива/корзины и поля `PartyTrashEntry` для переиспользования
    // `PartyCard`; 1.10.0 — холст локации `cols`/`rows` в LocationView и
    // create/update, `scene_out_of_canvas`, пресеты сцены и portable 5.3;
    // 1.11.0 — сцена v6 (`path`-примитив, `groupId` у примитивов,
    // опциональный `v: 6` в PATCH) и portable 5.4; 1.12.0 — сцена v7
    // (`arc`, `path`-контуры L/C/A, `fillRule`, `SceneArc`/`ScenePath*`),
    // `v: 7` в SceneView/PATCH и portable 5.5; 1.13.0 — сцена v8
    // (`SceneMatrix`, `matrix` на фигурах/метках, `v: 8` в SceneView/PATCH)
    // и portable 5.6; 1.14.0 — сцена v9 (`texture` off|soft|strong в
    // SceneView/сводках/display/create/patch, `v: 9` в SceneView/PATCH) и
    // portable 5.7; уточнение схемы без смены API 1.14.0 — `manualVitals`
    // (`SceneTokenManualVitals`) у токена, `holes` только у `polygon`,
    // `width` только у `polyline`, `points` полигона от 3 точек; 1.15.0 —
    // сцена v10 (плоские однородные группы: `SceneToken.groupId`,
    // `SceneGroupId` для примитивов и токенов, `v: 10` в SceneView/PATCH) и
    // portable 5.8; 1.16.0 — сцена v11 (`width` 0.1–2 у rect/ellipse/polygon/
    // polyline/arc/path, описания и `v: 11` в SceneView/PATCH) и portable 5.9.
    // 1.17.0 — party v5: `visibleToPlayers` у локации в LocationView и
    // create/update, player-список раздаток без `visibility`, portable 5.10
    // (`visibleToPlayers` локации; 5.9 и старше читаются с false).
    // 1.16.0 без бампа: в HealthResponse описаны операционные `checks.disk`,
    // `disk` и `cache` (наблюдаемость `/api/health`; `cache` уже отдавался,
    // теперь он в схеме). Health — операционный эндпоинт, и его additive-поля
    // диагностики, как и прежний `cache`, API_VERSION не поднимают. Также без
    // бампа: `?view=summary` теперь отдаёт уже объявленный в CharacterSummary
    // `cardSummary` (подпись плагина, локализованная по языку запроса; язык
    // входит в ETag, ответ помечен Vary: Cookie, Accept-Language) — поле
    // аддитивное и уже было в схеме для архива/корзины. D94 (без смены
    // API_VERSION 1.17.0): в описаниях Point/SceneToken/PATCH уточнена сетка
    // токенов 0.25 (legacy 0.5 допустим) и что зазор от стен — правило
    // редактора/GM-RUN, а не ошибка схемы; поля и версии не менялись.
    expect(hash).toBe(
      '45d8757f6b541fde62916a05e28e66f826b2e48770b0084bdd72062053a6b965',
    );
  });
});
