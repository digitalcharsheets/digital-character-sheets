/**
 * ─── LANDMARK: SCENE VALIDATION ───────────────────────────────────────────
 * Публичный вход валидации сцены: строгий разбор и PATCH v9 (`parse.ts`),
 * ленивое чтение старых версий (`upgrade.ts`: v8→v9, v7→v9, v6→v9, v5→v6→v9)
 * и общие поля ошибок. Модуль — только реэкспорт: сами правила живут в
 * `parse.ts`/`upgrade.ts`/`texture.ts`, поэтому апгрейд не образует цикл с
 * разбором, а бюджет строк остаётся с запасом.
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
} from './upgrade';
