import type { TranslationKey } from '@/lib/i18n';
import {
  parseSceneValue,
  sceneWithinLimits,
  type SceneRecord,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE SAVE ERRORS ──────────────────────────────────────────
 * Машинные коды отказа PATCH сцены → ключи словаря. `rev_mismatch` остаётся
 * диалогом конфликта, а `layout_conflict` (порталы, авто-фит размера,
 * выход за холст, пересечение, сетка/фон) — обычная ошибка сохранения:
 * показывать «сцену изменили в другом окне» здесь значило бы врать.
 *
 * Ключи раскладки подобраны без `{vars}`: `handleSaveError` показывает только
 * заголовок тоста, поэтому `scene_out_of_canvas` идёт общей формулировкой без
 * имени сцены и размеров холста.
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
 * Коды раскладки из `409 layout_conflict` (и `broken_reference` с тем же
 * нарушением в сохранённых данных): сообщение по коду понятнее общей ошибки.
 * `no_free_space` сервер сцены пока не шлёт, но код уже есть в клиентских
 * операциях раскладки — пусть и здесь читается одинаково.
 */
const LAYOUT_ERROR_KEYS: Record<string, TranslationKey> = {
  resize_no_space: 'scenes.layoutErrorResizeNoSpace',
  scene_out_of_canvas: 'scenes.layoutErrorSceneOutOfCanvasGeneric',
  placement_overlap: 'scenes.layoutErrorOverlap',
  no_free_space: 'scenes.layoutErrorNoSpace',
  grid_mismatch: 'scenes.layoutErrorGrid',
  background_mismatch: 'scenes.layoutErrorBackground',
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
  if (info?.code) {
    const portalKey = PORTAL_ERROR_KEYS[info.code];
    if (portalKey) return portalKey;
    const layoutKey = LAYOUT_ERROR_KEYS[info.code];
    if (layoutKey) return layoutKey;
  }
  if (info?.reason === 'over_limits' || info?.reason === 'quota_exceeded') {
    return 'scenes.overLimits';
  }
  if (info?.reason === 'empty_text') return 'scenes.saveEmptyText';
  if (info?.reason === 'invalid_scene') return 'scenes.saveInvalid';
  return 'scenes.saveError';
}
