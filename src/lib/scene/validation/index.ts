/**
 * ─── LANDMARK: SCENE VALIDATION ───────────────────────────────────────────
 * Публичный вход валидации сцены: строгий разбор и PATCH v11 (`parse.ts`),
 * ленивое чтение старых версий (`upgrade.ts`: v10→v11, v9→v11, v8→v11,
 * v7→v11, v6→v11, v5→v6→v11) и общие поля ошибок. Модуль — только реэкспорт: сами
 * правила живут в `parse.ts`/`upgrade.ts`/`texture.ts`, поэтому апгрейд не
 * образует цикл с разбором, а бюджет строк остаётся с запасом.
 */
export { ScenePayloadError, isRecord, text } from './fields';
export type { SceneParseOptions } from './snap';
export {
  asPayload,
  normalizeBackground,
  normalizeGrid,
  parseScenePatch,
  parseSceneValue,
} from './parse';
export { normalizeTexture } from './texture';
export {
  applyLegacyWallModesToPrimitives,
  normalizeSceneRecord,
  upgradeSceneV5,
  upgradeSceneV6,
  upgradeSceneV7,
  upgradeSceneV8,
  upgradeSceneV9,
  upgradeSceneV10,
  upgradeSceneV11,
} from './upgrade';
