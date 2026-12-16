import type { TranslationKey } from '@/lib/i18n';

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

/** Ключ тоста для отказа сохранения; по умолчанию — общая ошибка сцены. */
export function sceneSaveErrorKey(info?: SceneSaveErrorInfo): TranslationKey {
  if (info?.code && info.code in PORTAL_ERROR_KEYS) {
    return PORTAL_ERROR_KEYS[info.code];
  }
  return 'scenes.saveError';
}
