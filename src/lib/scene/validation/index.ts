/**
 * ─── LANDMARK: SCENE VALIDATION ───────────────────────────────────────────
 * Публичный вход валидации сцены: строгий разбор и PATCH v10 (`parse.ts`),
 * ленивое чтение старых версий (`upgrade.ts`: v9→v10, v8→v10, v7→v10,
 * v6→v10, v5→v6→v10) и общие поля ошибок. Модуль — только реэкспорт: сами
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
  normalizeSceneRecord,
  upgradeSceneV5,
  upgradeSceneV6,
  upgradeSceneV7,
  upgradeSceneV8,
  upgradeSceneV9,
} from './upgrade';
