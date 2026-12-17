import type { TranslationKey } from '@/lib/i18n';
import {
  parseSceneValue,
  sceneWithinLimits,
  type SceneRecord,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE SAVE ERRORS ──────────────────────────────────────────
 * Машинные коды отказа PATCH сцены → ключи словаря. `rev_mismatch` остаётся
 * диалогом конфликта, а `layout_conflict` с кодом портала (цель исчезла,
 * чужая локация, сама сцена, сцена без локации) — обычная ошибка сохранения:
 * показывать «сцену изменили в другом окне» здесь значило бы врать.
 */
export interface SceneSaveErrorInfo {
  reason?: string;
  code?: string;
}

const PORTAL_ERROR_KEYS: Record<string, TranslationKey> = {
  portal_target_unknown: 'scenes.portalTargetMissing',
  portal_target_mismatch: 'scenes.portalTargetMismatch',
  portal_target_self: 'scenes.portalTargetSelf',
  portal_on_non_location: 'scenes.portalOnNonLocation',
};

/**
 * Почему сохранение нельзя отправлять, не дожидаясь ответа сервера:
 * `over_limits` — сцена не проходит лимиты; `empty_text` — пустые
 * обязательные тексты; `invalid_scene` — остальные структурные ошибки.
 */
export type SceneSaveBlockReason =
  'over_limits' | 'empty_text' | 'invalid_scene';

function hasEmptyRequiredText(scene: SceneRecord): boolean {
  return (
    scene.name.trim() === '' ||
    scene.tokens.some((token) => token.label.trim() === '') ||
    scene.primitives.some(
      (primitive) => primitive.kind === 'label' && primitive.text.trim() === '',
    )
  );
}

/**
 * Причина, по которой PATCH заведомо отвергнут сервером (или не пройдёт
 * лимиты), либо `null`. `fullValidation: false` — для ведения, которое шлёт
 * только живое состояние (токены и инициативу): там проверяются лишь лимиты
 * сцены, а не геометрия, авторство которой остаётся в редакторе.
 */
export function sceneSaveBlockReason(
  scene: SceneRecord | null | undefined,
  { fullValidation = true }: { fullValidation?: boolean } = {},
): SceneSaveBlockReason | null {
  if (!scene) return null;
  if (!sceneWithinLimits(scene)) return 'over_limits';
  if (!fullValidation) return null;
  if (hasEmptyRequiredText(scene)) return 'empty_text';
  try {
    // Тот же разбор, что и на сервере при записи, но без сверки состава
    // стола и с мягкой геометрией: legacy-координаты существующих сцен сервер
    // допускает через `legacy`, а клиент не должен быть строже него. Признак
    // записи (`strictMembership`) включает правила, которых нет при чтении
    // старой сцены с диска, например уникальность связанного PC-листа.
    parseSceneValue(scene, null, true, { lenientGeometry: true });
  } catch {
    return 'invalid_scene';
  }
  return null;
}

/** Ключ тоста для отказа сохранения; по умолчанию — общая ошибка сцены. */
export function sceneSaveErrorKey(info?: SceneSaveErrorInfo): TranslationKey {
  if (info?.code && info.code in PORTAL_ERROR_KEYS) {
    return PORTAL_ERROR_KEYS[info.code];
  }
  if (info?.reason === 'over_limits' || info?.reason === 'quota_exceeded') {
    return 'scenes.overLimits';
  }
  if (info?.reason === 'empty_text') return 'scenes.saveEmptyText';
  if (info?.reason === 'invalid_scene') return 'scenes.saveInvalid';
  return 'scenes.saveError';
}
